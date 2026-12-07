// Reine Darstellungslogik der Token-Seite (Formate, Kennzahlen, Rangliste) – keine Abhängigkeit zu Host oder UI.
import {
  addDays,
  dayStart,
  weekStart,
  cacheShare,
  isoWeek,
  delta,
  directTokens,
  pointsDelta,
  topN,
  type AgentUsage,
  type DayStats,
  type Delta,
  type ModelUsage,
  type RootUsage,
  type StatsLite,
  type Tokens,
  type WeekBucket,
  type WeekState,
} from "./usage.ts"

export interface Format {
  cost(value: number): string
  /** Kompakt (1,2 Mrd.), für Achsen und Kennzahlen. */
  tokens(value: number): string
  /** Ausgeschrieben mit Tausendertrennung, für Tabellen. */
  int(value: number): string
  /** Anteil 0…1 als Prozent. */
  percent(value: number): string
  /** Kosten ohne Währungszeichen (die Einheit „USD“ steht daneben). */
  costPlain(value: number): string
  /** Mit Vorzeichen (+/−), eine Nachkommastelle. */
  signed(value: number): string
}

export function makeFormat(locale: string): Format {
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const moneyBig = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", maximumFractionDigits: 0 })
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 })
  const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 })
  const plain = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const plainBig = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
  const signed = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, signDisplay: "exceptZero" })
  return {
    costPlain: (value) => (Math.abs(value) >= 1000 ? plainBig : plain).format(value),
    signed: (value) => signed.format(value),
    cost: (value) => (Math.abs(value) >= 1000 ? moneyBig : money).format(value),
    tokens: (value) => compact.format(value),
    int: (value) => integer.format(value),
    percent: (value) => percent.format(value),
  }
}

// ── Kennzahlen ─────────────────────────────────────────────────────

export type KpiId = "cost" | "tokens" | "output" | "cache" | "steps" | "sessions"
export interface Kpi {
  id: KpiId
  value: number
  previous: number
  delta: Delta
  /** Anteile (0…1) statt Mengen. */
  share?: boolean
}

export function kpis(current: StatsLite, previous: StatsLite): Kpi[] {
  const total = (s: StatsLite) => s.tokens.input + s.tokens.output + s.tokens.reasoning + s.tokens.cache.read + s.tokens.cache.write
  const make = (id: KpiId, value: number, before: number): Kpi => ({ id, value, previous: before, delta: delta(value, before) })
  return [
    make("cost", current.cost, previous.cost),
    make("tokens", total(current), total(previous)),
    make("output", current.tokens.output, previous.tokens.output),
    {
      id: "cache",
      value: cacheShare(current.tokens),
      previous: cacheShare(previous.tokens),
      delta: pointsDelta(cacheShare(current.tokens), cacheShare(previous.tokens)),
      share: true,
    },
    make("steps", current.steps, previous.steps),
    make("sessions", current.sessions, previous.sessions),
  ]
}

// ── Rangliste ──────────────────────────────────────────────────────

export type Dim = "model" | "project" | "session" | "agent"
export type Metric = "cost" | "tokens"

export interface TopRow {
  key: string
  label: string
  cost: number
  /** Direkte Tokens (ohne Cache-Lesen). */
  tokens: number
  cacheRead: number
  /** Nur bei Sitzungen: Id zum Öffnen. */
  sessionId?: string
  /** Unterzeilen (Kinder eines Hauptprojekts); die Summen der Zeile enthalten sie bereits. */
  children?: TopRow[]
  /** Sammelzeile „Sonstige“. */
  other?: boolean
  /** Anzahl zusammengefasster Einträge (nur Sammelzeile). */
  count?: number
}

export const modelLabel = (model: ModelUsage["model"]) => (model.variant ? `${model.id} (${model.variant})` : model.id)

const row = (key: string, label: string, cost: number, tokens: Tokens, extra: Partial<TopRow> = {}): TopRow => ({
  key,
  label,
  cost,
  tokens: directTokens(tokens),
  cacheRead: tokens.cache.read,
  ...extra,
})

export const modelRows = (models: readonly ModelUsage[]): TopRow[] =>
  models.map((item) => row(`${item.model.providerID}/${item.model.id}#${item.model.variant ?? ""}`, modelLabel(item.model), item.cost, item.tokens))
export const projectRows = (projects: readonly { id: string; name: string; stats: StatsLite }[]): TopRow[] =>
  projects.filter((project) => project.stats.steps > 0 || project.stats.cost > 0).map((project) => row(project.id, project.name, project.stats.cost, project.stats.tokens))

/** Minimal benötigte Form des Projektbaums (kompatibel mit `Tree` aus project-tree.ts). */
export interface TreeShape {
  mainOf(projectID: string): string
  isHelper(projectID: string): boolean
}
export const HELPERS_ID = "__helpers"

/**
 * Projektzeilen mit Unterzeilen: Kinder (und Hilfsläufe) werden in ihr Hauptprojekt gerechnet und erscheinen als `children`.
 * Hilfsläufe bilden die Sammelzeile `HELPERS_ID` (mit `helperName`). Reihenfolge und Anteile richten sich nach den Hauptzeilen.
 */
export function groupedProjectRows(
  projects: readonly { id: string; name: string; stats: StatsLite }[],
  tree: TreeShape | undefined,
  helperName: string,
): TopRow[] {
  const flat = projectRows(projects)
  if (!tree) return flat
  const byKey = new Map<string, TopRow>()
  const order: string[] = []
  for (const item of flat) {
    const key = tree.isHelper(item.key) ? HELPERS_ID : tree.mainOf(item.key)
    const own = key === item.key
    let main = byKey.get(key)
    if (!main) {
      const base = flat.find((x) => x.key === key)
      main = { ...(base ?? { key, label: key === HELPERS_ID ? helperName : item.label, cost: 0, tokens: 0, cacheRead: 0 }), children: [] }
      if (key === HELPERS_ID) main.label = helperName
      // Hauptzeile enthält schon ihre eigenen Werte (aus `flat`); Kinder kommen oben drauf.
      byKey.set(key, main)
      order.push(key)
    }
    if (!own) {
      main.cost += item.cost
      main.tokens += item.tokens
      main.cacheRead += item.cacheRead
      main.children!.push({ ...item })
    }
  }
  for (const key of order) {
    const main = byKey.get(key)!
    if (main.children!.length === 0) delete main.children // ohne Kinder keine Unterzeilen
    else main.children!.sort((a, b) => b.cost - a.cost)
  }
  return order.map((key) => byKey.get(key)!)
}
export const sessionRows = (roots: readonly RootUsage[], untitled: string): TopRow[] =>
  roots.map((root) => row(root.id, root.title || untitled, root.cost, root.tokens, { sessionId: root.id }))
export const agentRows = (agents: readonly AgentUsage[]): TopRow[] => agents.map((agent) => row(agent.agent, agent.agent, agent.cost, agent.tokens))

export interface Ranked {
  rows: TopRow[]
  /** Summe des Maßes über alle Zeilen (Bezug für Anteile). */
  total: number
}

const value = (metric: Metric) => (item: TopRow) => (metric === "cost" ? item.cost : item.tokens)

/** Sortiert nach Maß, behält `n` Zeilen und fasst den Rest zu „Sonstige“ zusammen. Zeilen ohne Wert (0) entfallen. */
export function rank(rows: readonly TopRow[], metric: Metric, n: number, otherLabel: string): Ranked {
  const get = value(metric)
  const nonEmpty = rows.filter((item) => get(item) > 0)
  const total = nonEmpty.reduce((sum, item) => sum + get(item), 0)
  const ranked = topN(nonEmpty, n, get, (rest) => ({
    key: "__other",
    label: otherLabel,
    cost: rest.reduce((sum, item) => sum + item.cost, 0),
    tokens: rest.reduce((sum, item) => sum + item.tokens, 0),
    cacheRead: rest.reduce((sum, item) => sum + item.cacheRead, 0),
    other: true,
    count: rest.length,
  }))
  return { rows: ranked, total }
}

export const shareOf = (item: TopRow, metric: Metric, total: number) => (total > 0 ? value(metric)(item) / total : 0)
export const metricValue = (item: TopRow, metric: Metric) => value(metric)(item)

// ── Zeitreihen ─────────────────────────────────────────────────────

export interface DailySeries {
  labels: string[]
  input: number[]
  output: number[]
  reasoning: number[]
  cacheWrite: number[]
  /** Cache-Lesen steht getrennt, es ist etwa 100× größer als alles andere. */
  cacheRead: number[]
  cost: number[]
  /** Direkte Tokens (ohne Cache-Lesen) je Tag. */
  direct: number[]
  /** Index des Tages mit den meisten direkten Tokens; -1, wenn es keinen Verbrauch gibt. */
  peak: number
}

export function dailySeries(days: readonly DayStats[], label: (date: Date) => string): DailySeries {
  const direct = days.map((day) => directTokens(day.stats.tokens))
  const max = Math.max(0, ...direct)
  return {
    labels: days.map((day) => label(day.date)),
    input: days.map((day) => day.stats.tokens.input),
    output: days.map((day) => day.stats.tokens.output),
    reasoning: days.map((day) => day.stats.tokens.reasoning),
    cacheWrite: days.map((day) => day.stats.tokens.cache.write),
    cacheRead: days.map((day) => day.stats.tokens.cache.read),
    cost: days.map((day) => day.stats.cost),
    direct,
    peak: max > 0 ? direct.indexOf(max) : -1,
  }
}

export interface WeeklySeries {
  /** „KW 49“ (bei Jahreswechsel im Zeitraum „KW 1 ’27“). */
  labels: string[]
  cost: number[]
  direct: number[]
  /** Weniger als 7 Tage im Zeitraum (Anfang, Ende oder laufende Woche). */
  partial: boolean[]
  peakCost: number
  peakDirect: number
}

export function weeklySeries(weeks: readonly WeekBucket[], prefix: string): WeeklySeries {
  const years = new Set(weeks.map((week) => week.year))
  const cost = weeks.map((week) => week.stats.cost)
  const direct = weeks.map((week) => directTokens(week.stats.tokens))
  const top = (values: number[]) => (Math.max(0, ...values) > 0 ? values.indexOf(Math.max(...values)) : -1)
  return {
    labels: weeks.map((week) => `${prefix} ${week.week}${years.size > 1 ? ` ’${String(week.year).slice(2)}` : ""}`),
    cost,
    direct,
    partial: weeks.map((week) => week.days < 7),
    peakCost: top(cost),
    peakDirect: top(direct),
  }
}

export { isoWeek }

// ── Wochenverbrauch (Leiste in der Seitenleiste) ───────────────────

export interface WeekTexts {
  /** Links in Zeile 1, z. B. „Woche · 42,10 $ von 60 $“. */
  line: string
  /** Rechts in Zeile 1, z. B. „70 %“ (ungekappt) – bei Warnstufen mit Wort. */
  percent: string
  /** Wort zum Zustand (nie nur Farbe); leer, wenn alles im Soll ist. */
  word: string
  /** Für `aria-valuetext`. */
  valuetext: string
  /** Mehrzeiliger Tooltip. */
  tooltip: string
}

type Translate = (key: string, params?: Record<string, string | number>) => string

export function weekTexts(
  input: {
    spent: number
    budget?: number
    source: "manual" | "auto" | "none"
    state: WeekState
    last?: number
    now: Date
    weeks?: number
    /** Herkunft der Kosten: echt aus LiteLLM, gemischt (ab `since` echt, davor geschätzt) oder nur geschätzt. */
    cost?: "litellm" | "mixed" | "estimate"
    since?: number
  },
  f: Format,
  t: Translate,
  locale: string,
): WeekTexts {
  const { spent, budget, source, state } = input
  const date = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "numeric" })
  const monday = weekStart(dayStart(input.now))
  const sunday = addDays(monday, 6)
  const spentText = f.cost(spent)
  const origin = input.cost ?? "estimate"
  const sinceText = input.since === undefined ? "" : new Intl.DateTimeFormat(locale, { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(input.since))
  const originLine =
    origin === "litellm" ? t("week.src.litellm") : origin === "mixed" ? t("week.src.mixed", { since: sinceText }) : t("week.src.estimate")
  const budgetSource = source === "manual" ? t("week.src.budget.manual") : source === "auto" ? t("week.src.budget.auto") : t("week.src.budget.none")
  const budgetText = budget === undefined ? "" : f.cost(budget)
  const word = state.status === "over" ? t("week.over") : state.status === "near" ? t("week.near") : state.status === "ahead" ? t("week.ahead") : ""
  const tooltip = [
    t("week.title"),
    t("week.tip.range", { from: date.format(monday), to: date.format(sunday) }),
    t("week.tip.spent", { spent: spentText }),
    `${originLine} · ${budgetSource}`,
    t("week.tip.pace", { percent: f.percent(state.pace) }),
    source === "none"
      ? t("week.tip.budget.none")
      : t(source === "manual" ? "week.tip.budget.manual" : "week.tip.budget.auto", { budget: budgetText, weeks: input.weeks ?? 4 }),
    ...(input.last === undefined ? [] : [t("week.tip.last", { spent: f.cost(input.last) })]),
    t("week.tip.open"),
  ].join("\n")
  if (budget === undefined) {
    return {
      line: t("week.line.nobudget", { spent: spentText }) + (origin === "litellm" ? "" : ` · ${t("kpi.estimated")}`),
      percent: t("week.set"),
      word: "",
      valuetext: t("week.valuetext.nobudget", { spent: spentText }),
      tooltip,
    }
  }
  // Bei Warnstufen steht das Wort rechts; links entfällt dafür das Präfix „Woche ·“, damit beides in die schmale Leiste passt.
  const full = t("week.line", { spent: spentText, budget: budgetText }) + (origin === "litellm" ? "" : ` · ${t("kpi.estimated")}`)
  const line = word && state.status !== "ahead" ? full.replace(/^[^·]*·\s*/, "") : full
  const percent = `${state.percent} %`
  return {
    line,
    percent: word && state.status !== "ahead" ? `${percent} · ${word}` : percent,
    word,
    valuetext: t("week.valuetext", { spent: spentText, budget: budgetText, percent: state.percent, state: word || t("week.ok") }),
    tooltip,
  }
}
