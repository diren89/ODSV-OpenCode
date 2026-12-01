// Reine Aggregationslogik für die Token-Seite – keine Abhängigkeit zu Host oder UI.
// Tage und Wochen werden in lokaler Zeit gebildet (nicht UTC): `activity.date` der Statistik ist ebenfalls lokal.

export interface Tokens {
  input: number
  output: number
  reasoning: number
  cache: { read: number; write: number }
}

export interface ModelUsage {
  model: { id: string; providerID: string; variant?: string }
  steps: number
  tokens: Tokens
  cost: number
}

export interface StatsLite {
  sessions: number
  subagents: number
  prompts: number
  steps: number
  tokens: Tokens
  cost: number
  models: ModelUsage[]
}

export type PeriodKind = "week" | "7" | "30" | "90" | "month"
export interface Range {
  from: number
  to: number
}

// ── Zeit ───────────────────────────────────────────────────────────

/** Lokaler Tagesbeginn. */
export const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
/** Lokaler Tagesbeginn `n` Tage später (sommerzeitfest, da über das Datum gerechnet wird). */
export const addDays = (date: Date, n: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n)
/** `from` = Mitternacht, `to` = eine Millisekunde vor der nächsten Mitternacht (lokal). */
export const dayRange = (date: Date): Range => ({ from: dayStart(date).getTime(), to: addDays(date, 1).getTime() - 1 })
export const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

/**
 * Tage (lokale Mitternächte, aufsteigend) des Zeitraums.
 * „week“ = laufende Woche Montag bis Sonntag (Tage nach heute sind leer); „month“ = vom Ersten des Monats bis heute;
 * sonst die letzten n Tage bis heute.
 */
export function periodDays(kind: PeriodKind, now: Date): Date[] {
  const today = dayStart(now)
  if (kind === "week") {
    const monday = weekStart(today)
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  }
  const count = kind === "month" ? today.getDate() : Number(kind)
  return Array.from({ length: count }, (_, i) => addDays(today, i - count + 1))
}
/**
 * Vergleichstage für den Vorzeitraum. Laufende Woche: dieselben bisher vergangenen Wochentage der Vorwoche
 * (Mo–heute gegen Mo–gleicher Wochentag), damit eine halbe Woche nicht gegen eine ganze steht. Sonst: gleich viele
 * Tage unmittelbar davor.
 */
export function comparisonDays(kind: PeriodKind, days: readonly Date[], now: Date): Date[] {
  if (kind !== "week") return previousDays(days)
  const today = dayStart(now).getTime()
  return days.filter((day) => day.getTime() <= today).map((day) => addDays(day, -7))
}
/** Tage, die noch nicht begonnen haben (für die laufende Woche). */
export const isFuture = (date: Date, now: Date) => dayStart(date).getTime() > dayStart(now).getTime()
/** Gleich viele Tage unmittelbar vor dem Zeitraum. */
export const previousDays = (days: readonly Date[]): Date[] =>
  days.length === 0 ? [] : days.map((_, i) => addDays(days[0]!, i - days.length))
/** Ganzer Bereich von der ersten Mitternacht bis zum Ende des letzten Tages. */
export function rangeOf(days: readonly Date[]): Range {
  if (days.length === 0) return { from: 0, to: 0 }
  return { from: dayStart(days[0]!).getTime(), to: dayRange(days[days.length - 1]!).to }
}

/** ISO-8601-Kalenderwoche (Woche beginnt Montag, KW 1 enthält den ersten Donnerstag). */
export function isoWeek(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const year = d.getUTCFullYear()
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7)
  return { year, week }
}
export const weekKey = (w: { year: number; week: number }) => `${w.year}-KW${String(w.week).padStart(2, "0")}`
/** Montag der Woche (lokal). */
export const weekStart = (date: Date) => addDays(date, -((date.getDay() + 6) % 7))

// ── Summen ─────────────────────────────────────────────────────────

export const emptyTokens = (): Tokens => ({ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } })
export const addTokens = (a: Tokens, b: Tokens): Tokens => ({
  input: a.input + b.input,
  output: a.output + b.output,
  reasoning: a.reasoning + b.reasoning,
  cache: { read: a.cache.read + b.cache.read, write: a.cache.write + b.cache.write },
})
/** Alle fünf Arten. */
export const totalTokens = (t: Tokens) => t.input + t.output + t.reasoning + t.cache.read + t.cache.write
/** Ohne Cache-Lesen: Cache-Lesen ist etwa 100× größer als der Rest und würde alles überdecken. */
export const directTokens = (t: Tokens) => t.input + t.output + t.reasoning + t.cache.write
/** Anteil von Cache-Lesen an allen Tokens (0…1). */
export const cacheShare = (t: Tokens) => {
  const total = totalTokens(t)
  return total > 0 ? t.cache.read / total : 0
}

export const emptyStats = (): StatsLite => ({ sessions: 0, subagents: 0, prompts: 0, steps: 0, tokens: emptyTokens(), cost: 0, models: [] })

const modelKey = (m: ModelUsage["model"]) => `${m.providerID}/${m.id}#${m.variant ?? ""}`
/** Fasst Modelllisten zusammen (gleiches Modell inkl. Variante addiert), sortiert nach Kosten. */
export function mergeModels(lists: readonly (readonly ModelUsage[])[]): ModelUsage[] {
  const map = new Map<string, ModelUsage>()
  for (const list of lists)
    for (const item of list) {
      const key = modelKey(item.model)
      const known = map.get(key)
      map.set(
        key,
        known
          ? { ...known, steps: known.steps + item.steps, tokens: addTokens(known.tokens, item.tokens), cost: known.cost + item.cost }
          : { ...item, tokens: addTokens(emptyTokens(), item.tokens) },
      )
    }
  return [...map.values()].sort((a, b) => b.cost - a.cost)
}

export function sumStats(list: readonly StatsLite[]): StatsLite {
  const result = emptyStats()
  for (const stats of list) {
    result.sessions += stats.sessions
    result.subagents += stats.subagents
    result.prompts += stats.prompts
    result.steps += stats.steps
    result.cost += stats.cost
    result.tokens = addTokens(result.tokens, stats.tokens)
  }
  result.models = mergeModels(list.map((stats) => stats.models))
  return result
}

// ── Vergleich ──────────────────────────────────────────────────────

export type Direction = "up" | "down" | "flat"
export interface Delta {
  /** Veränderung in Prozent; `null`, wenn der Vorzeitraum 0 war. */
  pct: number | null
  dir: Direction
}
/** Veränderung zum Vorzeitraum. Unter ±0,5 % gilt als unverändert. */
/** Unter diesem Anteil am aktuellen Wert gilt der Vorzeitraum als „fast leer“; statt Prozent heißt es „neu“. */
export const NEW_THRESHOLD = 0.05
export function delta(current: number, previous: number): Delta {
  if (previous === 0) return { pct: null, dir: current === 0 ? "flat" : "up" }
  // Riesige Prozentwerte (+17.000 %) sagen nichts; ab hier als „neu“ zeigen, der Vorwert steht daneben.
  if (current > 0 && previous < current * NEW_THRESHOLD) return { pct: null, dir: "up" }
  const pct = ((current - previous) / previous) * 100
  return { pct, dir: Math.abs(pct) < 0.5 ? "flat" : pct > 0 ? "up" : "down" }
}
/** Differenz in Prozentpunkten (für Anteile 0…1). */
export function pointsDelta(current: number, previous: number): Delta {
  const pct = (current - previous) * 100
  return { pct, dir: Math.abs(pct) < 0.5 ? "flat" : pct > 0 ? "up" : "down" }
}

// ── Top-N ──────────────────────────────────────────────────────────

/** Die `n` größten Einträge nach `value`; der Rest wird zu einem Eintrag „Sonstige“ (`other`), falls es einen Rest gibt. */
export function topN<T>(items: readonly T[], n: number, value: (item: T) => number, other: (rest: T[]) => T): T[] {
  const sorted = [...items].sort((a, b) => value(b) - value(a))
  if (sorted.length <= n) return sorted
  const rest = sorted.slice(n)
  return [...sorted.slice(0, n), other(rest)]
}

// ── Wochen ─────────────────────────────────────────────────────────

export interface DayStats {
  date: Date
  stats: StatsLite
}
export interface WeekBucket {
  key: string
  year: number
  week: number
  /** Tage dieser Woche, für die Werte vorliegen (weniger als 7 = unvollständige Woche). */
  days: number
  stats: StatsLite
}
/** Gruppiert Tageswerte nach ISO-Woche (aufsteigend). */
/** `now`: Tage danach (Rest der laufenden Woche) zählen nicht als erfasst, die Woche gilt damit als unvollständig. */
export function groupWeeks(days: readonly DayStats[], now?: Date): WeekBucket[] {
  const map = new Map<string, { year: number; week: number; items: DayStats[] }>()
  for (const day of [...days].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    const w = isoWeek(day.date)
    const key = weekKey(w)
    const bucket = map.get(key) ?? { ...w, items: [] }
    bucket.items.push(day)
    map.set(key, bucket)
  }
  return [...map].map(([key, { year, week, items }]) => ({
    key,
    year,
    week,
    days: now ? items.filter((item) => !isFuture(item.date, now)).length : items.length,
    stats: sumStats(items.map((item) => item.stats)),
  }))
}

// ── Sitzungen ──────────────────────────────────────────────────────

export interface SessionUsage {
  id: string
  parentID?: string
  projectID: string
  agent?: string
  title?: string
  cost: number
  tokens: Tokens
  time: { created: number; updated: number }
}
export interface RootUsage {
  id: string
  projectID: string
  agent?: string
  title?: string
  /** Eigene Kosten plus die aller Subagenten darunter. Die Kosten einer Wurzelsitzung enthalten Subagenten nicht. */
  cost: number
  tokens: Tokens
  /** Anzahl Subagenten-Sitzungen darunter. */
  subagents: number
  updated: number
}

/** Oberste bekannte Sitzung der Kette; bricht die Kette ab oder kreist sie, zählt die letzte bekannte. */
function rootId(id: string, byID: Map<string, SessionUsage>): string {
  const seen = new Set<string>()
  let current = id
  while (!seen.has(current)) {
    seen.add(current)
    const parent = byID.get(current)?.parentID
    if (!parent || !byID.has(parent)) return current
    current = parent
  }
  return current
}

const inRange = (time: number, range: Range) => time >= range.from && time <= range.to

/**
 * Wurzelsitzungen mit Subagenten-Anteil, die im Zeitraum aktiv waren (`updated` der Wurzel oder eines Subagenten).
 * ACHTUNG: Kosten und Tokens einer Sitzung gelten für ihre ganze Lebensdauer, nicht nur für den Zeitraum;
 * die Statistik-Schnittstelle kann nicht auf eine Sitzung eingrenzen.
 */
export function rootUsage(sessions: readonly SessionUsage[], range: Range, project?: string): RootUsage[] {
  const byID = new Map(sessions.map((session) => [session.id, session]))
  const roots = new Map<string, RootUsage>()
  for (const session of sessions) {
    if (project && session.projectID !== project) continue
    const id = rootId(session.id, byID)
    const root = byID.get(id)!
    const entry =
      roots.get(id) ??
      ({ id, projectID: root.projectID, agent: root.agent, title: root.title, cost: 0, tokens: emptyTokens(), subagents: 0, updated: 0 } satisfies RootUsage)
    entry.cost += session.cost
    entry.tokens = addTokens(entry.tokens, session.tokens)
    if (session.id !== id) entry.subagents++
    entry.updated = Math.max(entry.updated, session.time.updated)
    roots.set(id, entry)
  }
  return [...roots.values()].filter((root) => inRange(root.updated, range))
}

export interface AgentUsage {
  agent: string
  sessions: number
  cost: number
  tokens: Tokens
}
/** Je Agent: eigene Kosten der im Zeitraum aktiven Sitzungen (inkl. Subagenten, Lebensdauerwerte, siehe `rootUsage`). */
export function byAgent(sessions: readonly SessionUsage[], range: Range, project?: string, unknown = "–"): AgentUsage[] {
  const map = new Map<string, AgentUsage>()
  for (const session of sessions) {
    if (project && session.projectID !== project) continue
    if (!inRange(session.time.updated, range)) continue
    const key = session.agent ?? unknown
    const entry = map.get(key) ?? { agent: key, sessions: 0, cost: 0, tokens: emptyTokens() }
    entry.sessions++
    entry.cost += session.cost
    entry.tokens = addTokens(entry.tokens, session.tokens)
    map.set(key, entry)
  }
  return [...map.values()].sort((a, b) => b.cost - a.cost)
}

// ── Wochenbudget (Fortschrittsleiste in der Seitenleiste) ──────────

export type WeekStatus = "none" | "ok" | "ahead" | "near" | "over"
export const WEEK_BUDGET_WEEKS = 4
/** Ab diesem Anteil des Budgets gilt es als „fast erreicht“ (Warnfarbe). */
export const NEAR_BUDGET = 0.9

/** Mo–So-Bereiche der `count` vollen Wochen vor der laufenden (die jüngste zuerst). */
export function lastFullWeeks(now: Date, count = WEEK_BUDGET_WEEKS): Range[] {
  const monday = weekStart(dayStart(now))
  return Array.from({ length: count }, (_, i) => {
    const start = addDays(monday, -7 * (i + 1))
    return { from: start.getTime(), to: dayRange(addDays(start, 6)).to }
  })
}

/** Standardbudget: Durchschnitt der Wochen mit Verbrauch > 0; ohne solche Wochen kein Budget. */
export function averageBudget(costs: readonly number[]): number | undefined {
  const used = costs.filter((cost) => Number.isFinite(cost) && cost > 0)
  return used.length ? used.reduce((a, b) => a + b, 0) / used.length : undefined
}

/** Gespeichertes Budget: positive endliche Zahl, sonst 0 = automatisch. */
export const normalizeBudget = (raw: unknown): number => (typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0)

/** Wirksames Budget und seine Quelle. */
export function resolveBudget(manual: unknown, automatic: number | undefined): { value: number | undefined; source: "manual" | "auto" | "none" } {
  const set = normalizeBudget(manual)
  if (set > 0) return { value: set, source: "manual" }
  return automatic !== undefined && automatic > 0 ? { value: automatic, source: "auto" } : { value: undefined, source: "none" }
}

/** Soll-Stand bei gleichmäßigem Verbrauch (0…1): vergangene Tage seit Montag plus der heutige anteilig nach Uhrzeit, durch 7. */
export function weekPace(now: Date): number {
  const start = dayStart(now)
  const end = addDays(start, 1)
  const index = (now.getDay() + 6) % 7
  const part = Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / (end.getTime() - start.getTime())))
  return (index + part) / 7
}

export interface WeekState {
  status: WeekStatus
  /** Anteil am Budget (kann über 1 liegen); 0 ohne Budget. */
  ratio: number
  /** Prozentwert für die Anzeige (ungekappt). */
  percent: number
  /** Füllung 0…1 (bei 100 % gekappt). */
  fill: number
  /** Soll-Strich 0…1. */
  pace: number
}

/** Status: kein Budget → none; über 100 % → over; ab 90 % → near; über dem Soll → ahead; sonst ok. */
export function weekState(spent: number, budget: number | undefined, now: Date): WeekState {
  const pace = weekPace(now)
  if (budget === undefined || !(budget > 0)) return { status: "none", ratio: 0, percent: 0, fill: 0, pace }
  const ratio = Math.max(0, spent) / budget
  const status: WeekStatus = ratio > 1 ? "over" : ratio >= NEAR_BUDGET ? "near" : ratio > pace ? "ahead" : "ok"
  return { status, ratio, percent: Math.round(ratio * 100), fill: Math.min(1, ratio), pace }
}

/** Vorwoche bis zum gleichen Wochentag und zur gleichen Uhrzeit (auf 15 Minuten abgerundet, damit der Cache-Schlüssel stabil bleibt). */
export function sameTimeLastWeek(now: Date): Range {
  const monday = weekStart(dayStart(now))
  const quarter = 15 * 60_000
  // Wanduhrzeit exakt sieben Tage früher (addDays würde die Uhrzeit abschneiden; über die Zeitumstellung zählt die Uhr, nicht 168 h).
  const shifted = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7, now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds()).getTime()
  return { from: addDays(monday, -7).getTime(), to: Math.floor(shifted / quarter) * quarter - 1 }
}

// ── Eingabe des Wochenbudgets ──────────────────────────────────────

export type BudgetInput = { kind: "value"; value: number } | { kind: "auto" } | { kind: "invalid" }
export const MAX_BUDGET = 1_000_000

/**
 * Liest ein Budget tolerant: „150“, „150,50“, „150 $“, „$150“, „150 USD“, „1.200,00“, „1,200.50“, „1.200“.
 * Leer = automatisch. Null, negativ, Text und absurd große Werte sind ungültig.
 * Mehrdeutig sind einzelne Trenner: „1.200“ und „1,200“ (genau drei Ziffern danach, vorn 1–3 Ziffern ohne führende 0)
 * gelten als Tausendertrenner, sonst als Dezimaltrenner („150,5“, „0,500“).
 */
export function parseBudgetInput(text: string): BudgetInput {
  const cleaned = text.replace(/US\s*\$|USD|\$|€|EUR/gi, "").replace(/[\s\u00a0\u202f']/g, "")
  if (cleaned === "") return /\S/.test(text) ? { kind: "invalid" } : { kind: "auto" }
  if (!/^\d[\d.,]*$/.test(cleaned)) return { kind: "invalid" }
  const dot = cleaned.lastIndexOf(".")
  const comma = cleaned.lastIndexOf(",")
  let normalized: string
  if (dot >= 0 && comma >= 0) {
    // Der jeweils letzte Trenner ist das Komma bzw. der Punkt der Dezimalstelle, der andere trennt Tausender.
    const decimal = dot > comma ? "." : ","
    const thousands = decimal === "." ? "," : "."
    normalized = cleaned.split(thousands).join("").replace(decimal, ".")
  } else if (dot >= 0 || comma >= 0) {
    const sep = dot >= 0 ? "." : ","
    const parts = cleaned.split(sep)
    const last = parts[parts.length - 1]!
    const grouped = parts.length > 2 ? parts.slice(1).every((p) => p.length === 3) && /^[1-9]\d{0,2}$/.test(parts[0]!) : last.length === 3 && /^[1-9]\d{0,2}$/.test(parts[0]!)
    if (parts.length > 2 && !grouped) return { kind: "invalid" }
    normalized = grouped ? parts.join("") : `${parts[0]}.${last}`
  } else normalized = cleaned
  const value = Number(normalized)
  if (!Number.isFinite(value) || value <= 0 || value > MAX_BUDGET) return { kind: "invalid" }
  return { kind: "value", value: Math.round(value * 100) / 100 }
}
