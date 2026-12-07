// Seite „Token-Verbrauch“: Dialog mit Kennzahlen, Verlauf und größten Verbrauchern.
// Diagramme zeichnet ODSV (src/vendor/odsv, imperativ); der Rest ist Solid. Reaktive Werte werden nur in
// Funktionen/JSX gelesen, nie vorab.
import { createEffect, createMemo, createSignal, For, Index, Match, onCleanup, Show, Switch } from "solid-js"
import type { Plugin } from "@opencode/plugin/gui"
import type { definition } from "./gui/definition.ts"
import { installODSVCharts } from "./vendor/odsv/odsv-charts.js"
import { createUsageLoader, dayLabel, type UsageData } from "./usage-data.ts"
import { buildTree, inferHome, type Tree } from "./project-tree.ts"
import { averageBudget, byAgent, cacheShare, comparisonDays, groupWeeks, lastFullWeeks, normalizeBudget, parseBudgetInput, periodDays, resolveBudget, rootUsage, weekState, type PeriodKind } from "./usage.ts"
import {
  agentRows,
  dailySeries,
  groupedProjectRows,
  HELPERS_ID,
  kpis,
  makeFormat,
  metricValue,
  modelRows,
  projectRows,
  rank,
  sessionRows,
  shareOf,
  weeklySeries,
  type Dim,
  type Format,
  type Kpi,
  type Metric,
} from "./usage-view.ts"

type Ctx = Parameters<Plugin.Setup<typeof definition>>[0]
type Charts = Record<"columns" | "line" | "bars" | "hbars", (el: HTMLElement, options: Record<string, unknown>) => void>
const charts = () => (window as unknown as { ODSVCharts?: Charts }).ODSVCharts

const PERIODS: PeriodKind[] = ["week", "7", "30", "90", "month"]
const ALL = "__all"
const ellipsis = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

// ── Bausteine ──────────────────────────────────────────────────────

function Segmented<T extends string>(props: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = props.options[(index + step + props.options.length) % props.options.length]!
    props.onChange(next.value)
    queueMicrotask(() => (event.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
  }
  return (
    <div class="odsv-segmented odsv-segmented--sm" role="radiogroup" aria-label={props.label}>
      <Index each={props.options}>
        {(option, index) => (
          <button
            type="button"
            class="odsv-segmented__item"
            role="radio"
            aria-checked={props.value === option().value}
            tabIndex={props.value === option().value ? 0 : -1}
            onClick={() => props.onChange(option().value)}
            onKeyDown={(event) => move(event, index)}
          >
            {option().label}
          </button>
        )}
      </Index>
    </div>
  )
}

type LegendItem = { name: string; cls: string; line?: boolean }

/** Rahmen eines Diagramms (ODSV `.odsv-chart`): Eyebrow, Aussage-Titel, Legende, Zeichenfläche, Quelle. */
function ChartFigure(props: {
  eyebrow: string
  title: string
  subtitle: string
  footer: string
  legend?: LegendItem[]
  table?: { open: string; closed: string }
  /** Zeichnet in die Fläche; liest reaktive Werte (wird bei Änderung erneut aufgerufen). */
  draw: (el: HTMLElement) => void
}) {
  let plot: HTMLDivElement | undefined
  createEffect(() => {
    if (!plot) return
    try {
      props.draw(plot)
    } catch (error) {
      console.warn("[uebersicht] chart failed", error)
    }
  })
  onCleanup(() => {
    const observer = (plot as unknown as { _odsvRO?: ResizeObserver | true } | undefined)?._odsvRO
    if (observer && observer !== true) observer.disconnect()
  })
  return (
    <figure class="odsv-chart">
      <div class="odsv-chart__header">
        <div>
          <p class="odsv-eyebrow">{props.eyebrow}</p>
          <figcaption class="odsv-chart__title">{props.title}</figcaption>
          <p class="odsv-chart__subtitle">{props.subtitle}</p>
        </div>
        <Show when={props.table}>
          {(table) => (
            <div class="odsv-chart__tools">
              <button
                class="odsv-btn odsv-btn--ghost odsv-btn--sm"
                type="button"
                data-odsv-chart-table
                aria-expanded="false"
                data-odsv-label-open={table().open}
                data-odsv-label-closed={table().closed}
              >
                <span data-odsv-label>{table().closed}</span>
              </button>
            </div>
          )}
        </Show>
      </div>
      <Show when={props.legend?.length}>
        <ul class="odsv-legend">
          <For each={props.legend}>
            {(item) => (
              <li>
                <button class="odsv-legend__item" type="button" aria-pressed="true" data-odsv-series={item.name}>
                  <span class={`odsv-swatch${item.line ? " odsv-swatch--line" : ""} ${item.cls}`} />
                  {item.name}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="odsv-chart__plot" ref={plot} />
      <p class="odsv-chart__footer">{props.footer}</p>
    </figure>
  )
}

// ── Seite ──────────────────────────────────────────────────────────

export function createUsagePage(ctx: Ctx, deps: { openSession: (id: string) => void; litellm?: () => { value: number; source: string; since?: number } | undefined; weekCost?: () => { value: number; source: string } | undefined }) {
  /** `open({ period })` wählt den Zeitraum vor (z. B. „week“ aus der Wochenleiste); sonst 30 Tage. */
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const loader = createUsageLoader(ctx.client, timezone)
  onCleanup(() => loader.clear())

  const open = (options: { period?: PeriodKind; focusBudget?: boolean } = {}) => {
    installODSVCharts()
    ctx.dialogs.open((dialog) => {
      const ui = ctx.ui
      const [period, setPeriod] = createSignal<PeriodKind>(options.period && PERIODS.includes(options.period) ? options.period : "30")
      const [project, setProject] = createSignal(ALL)
      const [tab, setTab] = createSignal<"trend" | "top">("trend")
      const [dim, setDim] = createSignal<Dim>("model")
      const [metric, setMetric] = createSignal<Metric>("cost")
      const [expandedRows, setExpandedRows] = createSignal<ReadonlySet<string>>(new Set())
      const [state, setState] = createSignal<{ phase: "loading" | "error" | "ready"; data?: UsageData }>({ phase: "loading" })
      const [projects, setProjects] = createSignal<{ value: string; label: string }[]>([])

      // ── Wochenbudget (USD; 0 = automatisch: Durchschnitt der letzten 4 vollen Wochen mit Verbrauch) ──
      const [autoBudget, setAutoBudget] = createSignal<number | undefined | "loading">("loading")
      void Promise.all(lastFullWeeks(new Date()).map((range) => loader.stats(range, undefined).then((item) => item.cost)))
        .then((costs) => setAutoBudget(averageBudget(costs)))
        .catch(() => setAutoBudget(undefined))
      const manualBudget = () => normalizeBudget(ctx.stores.usage.value.weeklyBudget)
      const [budgetText, setBudgetText] = createSignal(manualBudget() > 0 ? String(manualBudget()).replace(".", ",") : "")
      const [budgetInvalid, setBudgetInvalid] = createSignal(false)
      const budgetNow = () => {
        const auto = autoBudget()
        return resolveBudget(manualBudget(), auto === "loading" ? undefined : auto)
      }
      const toast = (title: string) => ctx.toast.show({ title, variant: "success" })
      const applyBudget = () => {
        const parsed = parseBudgetInput(budgetText())
        if (parsed.kind === "invalid") return setBudgetInvalid(true)
        if (parsed.kind === "auto") return clearBudget()
        setBudgetInvalid(false)
        setBudgetText(String(parsed.value).replace(".", ","))
        ctx.stores.usage.update((draft) => {
          draft.weeklyBudget = parsed.value
        })
        toast(ctx.t("week.budget.saved", { value: makeFormat(ctx.locale.locale()).cost(parsed.value) }))
      }
      const clearBudget = () => {
        setBudgetInvalid(false)
        setBudgetText("")
        ctx.stores.usage.update((draft) => {
          draft.weeklyBudget = 0
        })
        toast(ctx.t("week.budget.cleared"))
      }
      let budgetCard: HTMLElement | undefined
      if (options.focusBudget) {
        // Nach dem ersten Zeichnen: Fokus in das Eingabefeld der Karte.
        setTimeout(() => (budgetCard?.querySelector("input") as HTMLInputElement | null)?.focus(), 120)
      }

      const f = createMemo<Format>(() => makeFormat(ctx.locale.locale()))
      const when = (date: Date) => new Intl.DateTimeFormat(ctx.locale.locale(), { dateStyle: "medium", timeStyle: "short" }).format(date)

      let generation = 0
      const load = () => {
        const mine = ++generation
        setState((current) => ({ phase: "loading", data: current.data }))
        loader
          .load(
            periodDays(period(), new Date()),
            selectedIds(),
            comparisonDays(period(), periodDays(period(), new Date()), new Date()),
          )
          .then((data) => mine === generation && setState({ phase: "ready", data }))
          .catch((error) => {
            console.warn("[uebersicht] usage failed", error)
            if (mine === generation) setState((current) => ({ phase: "error", data: current.data }))
          })
      }
      // Zeitraum oder Projekt ändern → neu laden (die Datenschicht cached, vergangene Tage nur einmal).
      createEffect(() => {
        period()
        project()
        load()
      })
      // Projektbaum: Der Filter listet nur Hauptprojekte (plus „Hilfsläufe“); ein gewähltes Hauptprojekt zählt seine Unterprojekte mit.
      const [tree, setTree] = createSignal<Tree | undefined>()
      void Promise.all([loader.projects(), ctx.client.server.info().then((info) => info.paths.tmp, () => undefined)]).then(([list, tmp]) => {
        // Sitzungen für Regel 2 (Elternsitzung) fehlen hier bewusst: Der Filter braucht nur Ordner und Temp-Pfade.
        const built = buildTree(list, [], { home: inferHome(list), tmp })
        setTree(built)
        const mains = list.filter((item) => !built.parentOf(item.id) && !built.isHelper(item.id))
        const hasHelpers = built.helpers().length > 0
        setProjects([
          { value: ALL, label: ctx.t("tokens.project.all") },
          ...mains.map((item) => ({ value: item.id, label: built.childrenOf(item.id).length ? `${item.name} (+${built.childrenOf(item.id).length})` : item.name })),
          ...(hasHelpers ? [{ value: HELPERS_ID, label: ctx.t("tree.helpers") }] : []),
        ])
      })
      /** Projekt-Ids hinter der Auswahl: das Hauptprojekt und alle seine Unterprojekte; „Hilfsläufe“ = alle Hilfsläufe. */
      const selectedIds = (): string[] | undefined => {
        const id = project()
        if (id === ALL) return undefined
        const t = tree()
        if (id === HELPERS_ID) return t?.helpers() ?? []
        return t ? [id, ...t.childrenOf(id)] : [id]
      }
      onCleanup(() => generation++)

      const data = () => state().data
      const hasUsage = () => (data()?.whole.steps ?? 0) > 0 || (data()?.whole.cost ?? 0) > 0
      const footer = (cost = false) => ctx.t(cost ? "chart.footer.cost" : "chart.footer", { when: when(data()?.asOf ?? new Date()) })
      const dayText = (date: Date) => dayLabel(date, ctx.locale.locale())

      const daily = createMemo(() => dailySeries(data()?.days ?? [], dayText))
      const weekly = createMemo(() => weeklySeries(groupWeeks(data()?.days ?? [], data()?.asOf), "KW"))
      const cards = createMemo(() => (data() ? kpis(data()!.whole, data()!.previous) : []))
      const dims = createMemo<{ value: Dim; label: string }[]>(() => {
        const list: { value: Dim; label: string }[] = [
          { value: "model", label: ctx.t("dim.model") },
          { value: "session", label: ctx.t("dim.session") },
          { value: "agent", label: ctx.t("dim.agent") },
        ]
        if (project() === ALL) list.splice(1, 0, { value: "project", label: ctx.t("dim.project") })
        return list
      })
      const activeDim = () => (dims().some((item) => item.value === dim()) ? dim() : "model")
      const ranked = createMemo(() => {
        const d = data()
        if (!d) return { rows: [], total: 0 }
        const kind = activeDim()
        const rows =
          kind === "model"
            ? modelRows(d.whole.models)
            : kind === "project"
              ? groupedProjectRows(d.projects, tree(), ctx.t("tree.helpers"))
              : kind === "session"
                ? sessionRows(rootUsage(d.sessions, d.range), ctx.t("untitled"))
                : agentRows(byAgent(d.sessions, d.range, undefined, ctx.t("top.none")))
        return rank(rows, metric(), kind === "session" ? 10 : 8, ctx.t("top.other"))
      })

      // ── Kennzahlen ──
      const valueOf = (kpi: Kpi) => {
        const format = f()
        switch (kpi.id) {
          case "cost":
            return { text: format.costPlain(kpi.value), unit: "USD" }
          case "tokens":
          case "output":
            return { text: format.tokens(kpi.value), unit: "Tokens" }
          case "cache":
            return { text: format.percent(kpi.value), unit: "" }
          default:
            return { text: format.int(kpi.value), unit: "" }
        }
      }
      const previousText = (kpi: Kpi) => {
        const format = f()
        return kpi.id === "cost"
          ? format.cost(kpi.previous)
          : kpi.id === "cache"
            ? format.percent(kpi.previous)
            : kpi.id === "tokens" || kpi.id === "output"
              ? format.tokens(kpi.previous)
              : format.int(kpi.previous)
      }
      const noteOf = (kpi: Kpi) =>
        kpi.id === "steps"
          ? ctx.t("kpi.steps.note", { prompts: f().int(data()?.whole.prompts ?? 0) })
          : kpi.id === "sessions"
            ? ctx.t("kpi.sessions.note", { subagents: f().int(data()?.whole.subagents ?? 0) })
            : ctx.t(`kpi.${kpi.id}.note`)
      const trendText = (kpi: Kpi) => {
        const { pct, dir } = kpi.delta
        if (pct === null) return dir === "up" ? ctx.t("trend.new.before", { value: previousText(kpi) }) : ctx.t("trend.flat")
        const number = `${f().signed(pct)} ${kpi.share ? ctx.t("trend.points") : "%"}`
        return dir === "flat" ? `${ctx.t("trend.flat")} (${number})` : `${ctx.t(`trend.${dir}`)} ${number}`
      }
      const KpiCard = (props: { kpi: Kpi }) => (
        <dl class="odsv-kpi">
          <dt class="odsv-kpi__label">
            {ctx.t(`kpi.${props.kpi.id}`)}
          </dt>
          <dd class="odsv-kpi__value" title={props.kpi.id === "tokens" ? f().int(props.kpi.value) : undefined}>
            {valueOf(props.kpi).text}
            <Show when={valueOf(props.kpi).unit}>
              <span class="odsv-kpi__unit"> {valueOf(props.kpi).unit}</span>
            </Show>
            {/* Hinweis „geschätzt“ als leiser Zusatz hinter der Einheit statt als Chip im Titel. */}
            <Show when={props.kpi.id === "cost"}>
              <span class="uebersicht-usage-estimate" title={ctx.t("kpi.estimated.hint")}>
                {ctx.t("kpi.estimated")}
              </span>
            </Show>
          </dd>
          <dd class="odsv-kpi__row" title={`${noteOf(props.kpi)} · ${ctx.t("kpi.previous", { value: previousText(props.kpi) })}`}>
            <span class="odsv-trend odsv-trend--neutral">
              <span class="uebersicht-usage-arrow" data-dir={props.kpi.delta.dir}>
                <ui.Icon name={props.kpi.delta.dir === "flat" ? "minus" : "arrow-up"} size="small" />
              </span>
              {trendText(props.kpi)}
            </span>
          </dd>
        </dl>
      )

      // ── Karte „Wochenbudget“ (eigene, deutliche Karte in der Kennzahlenreihe) ──
      const weekSpent = () => deps.weekCost?.()
      const BudgetCard = () => {
        const manual = () => manualBudget() > 0
        const real = () => weekSpent()
        const st = () => weekState(real()?.value ?? 0, budgetNow().value, new Date())
        return (
          <dl class="odsv-kpi uebersicht-budget-card" ref={(el) => (budgetCard = el)} data-source={budgetNow().source}>
            <dt class="odsv-kpi__label">{ctx.t("week.budget.title")}</dt>
            <dd class="uebersicht-budget-field">
              <ui.TextInput
                label={ctx.t("week.budget.label")}
                placeholder={ctx.t("week.budget.placeholder")}
                value={budgetText()}
                invalid={budgetInvalid()}
                onInput={(value) => (setBudgetText(value), setBudgetInvalid(false))}
                onSubmit={() => applyBudget()}
              />
              <ui.Button size="small" variant="contrast" onClick={() => applyBudget()}>
                {ctx.t("week.budget.apply")}
              </ui.Button>
            </dd>
            <dd class="odsv-kpi__note" role={budgetInvalid() ? "alert" : undefined}>
              <Show
                when={!budgetInvalid()}
                fallback={ctx.t("week.budget.invalid")}
              >
                <Show when={budgetNow().value !== undefined} fallback={ctx.t("week.tip.budget.none")}>
                  {manual()
                    ? ctx.t("week.budget.current.manual", { value: f().cost(budgetNow().value!) })
                    : ctx.t("week.budget.current.auto", { value: f().cost(budgetNow().value!) })}
                </Show>
                {" · "}
                <button type="button" class="uebersicht-usage-link" disabled={!manual()} onClick={clearBudget}>
                  {ctx.t("week.budget.auto")}
                </button>
                <Show when={!manual()}>
                  <span> ({autoBudget() === "loading" ? "…" : autoBudget() === undefined ? ctx.t("week.budget.auto.none") : f().cost(autoBudget() as number)})</span>
                </Show>
              </Show>
            </dd>
            <dd class="uebersicht-budget-mini">
              <Show when={real() !== undefined} fallback={<span class="odsv-kpi__note">…</span>}>
                <span class="odsv-kpi__note">
                  {ctx.t("week.budget.thisweek", { spent: f().cost(real()!.value), percent: budgetNow().value === undefined ? "–" : `${st().percent} %` })}
                  {real()!.source === "estimate" ? ` · ${ctx.t("kpi.estimated")}` : ""}
                </span>
                <Show when={budgetNow().value !== undefined}>
                  <span
                    class="uebersicht-week-track"
                    role="progressbar"
                    aria-label={ctx.t("week.budget.title")}
                    aria-valuemin={0}
                    aria-valuemax={budgetNow().value}
                    aria-valuenow={Math.round(real()!.value * 100) / 100}
                    aria-valuetext={`${f().cost(real()!.value)} / ${f().cost(budgetNow().value!)} (${st().percent} %)`}
                    data-status={st().status}
                  >
                    <span class="uebersicht-week-fill" style={{ width: `${(st().fill * 100).toFixed(2)}%` }} />
                    <span class="uebersicht-week-pace" style={{ left: `${(st().pace * 100).toFixed(2)}%` }} />
                  </span>
                </Show>
              </Show>
            </dd>
          </dl>
        )
      }

      // ── Verlauf ──
      const drawDailyTokens = (el: HTMLElement) => {
        const s = daily()
        const format = f()
        charts()?.columns(el, {
          labels: s.labels,
          series: [
            { name: ctx.t("series.input"), values: s.input, cls: "odsv-dv-2" },
            { name: ctx.t("series.output"), values: s.output, cls: "odsv-dv-1" },
            { name: ctx.t("series.reasoning"), values: s.reasoning, cls: "odsv-dv-3" },
            { name: ctx.t("series.cachewrite"), values: s.cacheWrite, cls: "odsv-dv-4" },
          ],
          mode: "stacked",
          height: 170,
          unit: "Tokens",
          xTitle: ctx.t("chart.eyebrow.day"),
          yFormat: format.tokens,
          valueFormat: format.int,
          label: dailyTokensTitle(),
        })
      }
      const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
      const dailyTokensTitle = () =>
        ctx.t("chart.day.tokens.title", { tokens: f().tokens(sum(daily().direct)), days: daily().labels.length, peak: daily().labels[daily().peak] ?? "–" })
      const dailyCostTitle = () =>
        ctx.t("chart.day.cost.title", {
          cost: f().cost(sum(daily().cost)),
          days: daily().labels.length,
          avg: f().cost(daily().labels.length ? sum(daily().cost) / daily().labels.length : 0),
        })
      const dailyCacheTitle = () =>
        ctx.t("chart.day.cache.title", { tokens: f().tokens(sum(daily().cacheRead)), share: f().percent(data() ? cacheShare(data()!.whole.tokens) : 0) })
      const weeklyCostTitle = () =>
        ctx.t("chart.week.cost.title", { cost: f().cost(sum(weekly().cost)), weeks: weekly().labels.length, peak: weekly().labels[weekly().peakCost] ?? "–" })
      const weeklyTokensTitle = () =>
        ctx.t("chart.week.tokens.title", { tokens: f().tokens(sum(weekly().direct)), weeks: weekly().labels.length, peak: weekly().labels[weekly().peakDirect] ?? "–" })
      const tableLabels = () => ({ open: ctx.t("tokens.table.hide"), closed: ctx.t("tokens.table.show") })

      const TrendTab = () => (
        <div class="uebersicht-usage-stack">
          {/* Kompakt: Wochen zuerst und nebeneinander, darunter die Tage im 2er-Raster. */}
          <div class="uebersicht-usage-grid">
            <ChartFigure
              eyebrow={ctx.t("chart.eyebrow.week")}
              title={weeklyCostTitle()}
              subtitle={ctx.t("chart.week.cost.sub")}
              footer={footer(true)}
              table={tableLabels()}
              draw={(el) =>
                charts()?.bars(el, {
                  labels: weekly().labels,
                  values: weekly().cost,
                  colors: weekly().partial.map((partial) => (partial ? "odsv-dv-neutral" : "odsv-dv-1")),
                  unit: "USD",
                  height: 150,
                  xTitle: "KW",
                  name: `${ctx.t("series.cost")} (USD)`,
                  yFormat: f().costPlain,
                  label: weeklyCostTitle(),
                })
              }
            />
            <ChartFigure
              eyebrow={ctx.t("chart.eyebrow.week")}
              title={weeklyTokensTitle()}
              subtitle={ctx.t("chart.week.tokens.sub")}
              footer={footer()}
              table={tableLabels()}
              draw={(el) =>
                charts()?.bars(el, {
                  labels: weekly().labels,
                  values: weekly().direct,
                  colors: weekly().partial.map((partial) => (partial ? "odsv-dv-neutral" : "odsv-dv-2")),
                  unit: "Tokens",
                  height: 150,
                  xTitle: "KW",
                  name: "Tokens",
                  yFormat: f().tokens,
                  label: weeklyTokensTitle(),
                })
              }
            />
          </div>
          <div class="uebersicht-usage-grid">
            <ChartFigure
              eyebrow={ctx.t("chart.eyebrow.day")}
              title={dailyTokensTitle()}
              subtitle={ctx.t("chart.day.tokens.sub")}
              footer={footer()}
              legend={[
                { name: ctx.t("series.input"), cls: "odsv-dv-2" },
                { name: ctx.t("series.output"), cls: "odsv-dv-1" },
                { name: ctx.t("series.reasoning"), cls: "odsv-dv-3" },
                { name: ctx.t("series.cachewrite"), cls: "odsv-dv-4" },
              ]}
              table={tableLabels()}
              draw={drawDailyTokens}
            />
            <ChartFigure
              eyebrow={ctx.t("chart.eyebrow.day")}
              title={dailyCostTitle()}
              subtitle={ctx.t("chart.day.cost.sub")}
              footer={footer(true)}
              table={tableLabels()}
              draw={(el) =>
                charts()?.line(el, {
                  labels: daily().labels,
                  series: [{ name: ctx.t("series.cost"), values: daily().cost, cls: "odsv-dv-1", area: true }],
                  unit: "USD",
                  height: 150,
                  xTitle: ctx.t("chart.eyebrow.day"),
                  yFormat: f().costPlain,
                  label: dailyCostTitle(),
                })
              }
            />
            <ChartFigure
              eyebrow={ctx.t("series.cacheread")}
              title={dailyCacheTitle()}
              subtitle={ctx.t("chart.day.cache.sub")}
              footer={footer()}
              table={tableLabels()}
              draw={(el) =>
                charts()?.columns(el, {
                  labels: daily().labels,
                  series: [{ name: ctx.t("series.cacheread"), values: daily().cacheRead, cls: "odsv-dv-neutral" }],
                  mode: "stacked",
                  height: 150,
                  unit: "Tokens",
                  xTitle: ctx.t("chart.eyebrow.day"),
                  yFormat: f().tokens,
                  valueFormat: f().int,
                  label: dailyCacheTitle(),
                })
              }
            />
          </div>
        </div>
      )

      // ── Größte Verbraucher ──
      const topTitle = () => {
        const first = ranked().rows.find((row) => !row.other)
        if (!first) return ctx.t("tokens.empty")
        return ctx.t("chart.top.title", {
          name: first.label,
          share: f().percent(shareOf(first, metric(), ranked().total)),
          what: ctx.t(`chart.top.what.${metric()}`),
        })
      }
      const topFormat = (value: number) => (metric() === "cost" ? f().cost(value) : f().tokens(value))
      const TopTab = () => (
        <div class="uebersicht-usage-stack">
          <div class="uebersicht-usage-controls">
            <Segmented label={ctx.t("dim.label")} value={activeDim()} options={dims()} onChange={setDim} />
            <Segmented
              label={ctx.t("metric.label")}
              value={metric()}
              options={[
                { value: "cost", label: ctx.t("metric.cost") },
                { value: "tokens", label: ctx.t("metric.tokens") },
              ]}
              onChange={setMetric}
            />
            <Show when={metric() === "tokens"}>
              <span class="odsv-kpi__note">{ctx.t("metric.tokens.hint")}</span>
            </Show>
          </div>
          <Show when={ranked().rows.length > 0} fallback={<div class="uebersicht-note">{ctx.t("tokens.empty")}</div>}>
            <ChartFigure
              eyebrow={ctx.t("chart.eyebrow.top")}
              title={topTitle()}
              subtitle={`${ctx.t(`chart.top.sub.${metric()}`, { n: ranked().rows.length })}`}
              footer={footer(metric() === "cost")}
              draw={(el) =>
                charts()?.hbars(el, {
                  labels: ranked().rows.map((row) => ellipsis(row.label, 38)),
                  values: ranked().rows.map((row) => metricValue(row, metric())),
                  colors: ranked().rows.map((row, index) => (row.other ? "odsv-dv-neutral" : index === 0 ? "odsv-dv-highlight" : "odsv-dv-context")),
                  sort: false,
                  format: topFormat,
                  axisFormat: topFormat,
                  categoryTitle: ctx.t(`dim.${activeDim()}`),
                  name: metric() === "cost" ? `${ctx.t("series.cost")} (USD)` : "Tokens",
                  label: topTitle(),
                })
              }
            />
            <div class="odsv-table-wrap">
              <table class="odsv-table odsv-table--compact">
                <caption>{ctx.t("table.caption.top", { dim: ctx.t(`dim.${activeDim()}`) })}</caption>
                <thead>
                  <tr>
                    <th scope="col">{ctx.t(`dim.${activeDim()}`)}</th>
                    <th scope="col" class="odsv-table__num">{ctx.t("table.cost")}</th>
                    <th scope="col" class="odsv-table__num">{ctx.t("table.tokens")}</th>
                    <th scope="col" class="odsv-table__num">{ctx.t("table.cache")}</th>
                    <th scope="col" class="odsv-table__num">{ctx.t("table.share")}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={ranked().rows}>
                    {(row) => (
                      <>
                        <tr>
                          <th scope="row" title={row.label}>
                            <Show when={row.children?.length}>
                              <button
                                type="button"
                                class="uebersicht-usage-expand"
                                aria-expanded={expandedRows().has(row.key)}
                                aria-label={`${row.label}: ${ctx.plural("tree.children", row.children!.length)}`}
                                onClick={() => setExpandedRows((current) => (current.has(row.key) ? new Set([...current].filter((k) => k !== row.key)) : new Set([...current, row.key])))}
                              >
                                <ui.Icon name={expandedRows().has(row.key) ? "chevron-down" : "chevron-right"} size="small" />
                              </button>
                            </Show>
                            <Show when={row.sessionId} fallback={<>{row.label}<Show when={row.other}> ({row.count})</Show><Show when={row.children?.length}> <span class="odsv-kpi__note">(+{row.children!.length})</span></Show></>}>
                              {(id) => (
                                <button type="button" class="uebersicht-usage-link" title={ctx.t("table.open")} onClick={() => (deps.openSession(id()), dialog.close())}>
                                  {ellipsis(row.label, 70)}
                                </button>
                              )}
                            </Show>
                          </th>
                          <td class="odsv-table__num">{f().cost(row.cost)}</td>
                          <td class="odsv-table__num">{f().int(row.tokens)}</td>
                          <td class="odsv-table__num">{f().int(row.cacheRead)}</td>
                          <td class="odsv-table__num">{f().percent(shareOf(row, metric(), ranked().total))}</td>
                        </tr>
                        <Show when={expandedRows().has(row.key)}>
                          <For each={row.children ?? []}>
                            {(child) => (
                              <tr class="uebersicht-usage-subrow">
                                <th scope="row" title={child.label}>
                                  <span class="uebersicht-usage-sub">{ellipsis(child.label, 60)}</span>
                                </th>
                                <td class="odsv-table__num">{f().cost(child.cost)}</td>
                                <td class="odsv-table__num">{f().int(child.tokens)}</td>
                                <td class="odsv-table__num">{f().int(child.cacheRead)}</td>
                                <td class="odsv-table__num">{f().percent(shareOf(child, metric(), ranked().total))}</td>
                              </tr>
                            )}
                          </For>
                        </Show>
                      </>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
          <Show when={activeDim() === "session" || activeDim() === "agent"}>
            <p class="odsv-kpi__note">{ctx.t("chart.top.lifetime")}</p>
          </Show>
        </div>
      )

      const TABS = ["trend", "top"] as const
      const onTabKey = (event: KeyboardEvent) => {
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
        if (!step) return
        event.preventDefault()
        setTab(TABS[(TABS.indexOf(tab()) + step + TABS.length) % TABS.length]!)
        queueMicrotask(() => (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
      }

      return (
        <ui.Dialog
          title={ctx.t("tokens.title")}
          description={ctx.t("tokens.description")}
          size="x-large"
          footer={
            <ui.Button variant="neutral" onClick={dialog.close}>
              {ctx.t("close")}
            </ui.Button>
          }
        >
          <div class="uebersicht-frame">
            <div class="uebersicht uebersicht-usage odsv-scope" aria-busy={state().phase === "loading"}>
              <div class="uebersicht-usage-head">
                <Segmented
                  label={ctx.t("tokens.period")}
                  value={period()}
                  options={PERIODS.map((value) => ({ value, label: ctx.t(`tokens.period.${value}`) }))}
                  onChange={setPeriod}
                />
                <Show when={projects().length > 1}>
                  <div class="uebersicht-usage-select">
                    <ui.Select label={ctx.t("tokens.project")} options={projects()} value={project()} onChange={setProject} />
                  </div>
                </Show>
                <span class="uebersicht-usage-spacer" />
                <Show when={state().phase === "loading"}>
                  <ui.Loader size="small" />
                </Show>
                <ui.IconButton
                  icon="refresh"
                  label={ctx.t("tokens.refresh")}
                  onClick={() => {
                    loader.clear()
                    load()
                  }}
                />
              </div>
              <Switch>
                <Match when={state().phase === "error" && !data()}>
                  <div class="uebersicht-note">
                    <span>{ctx.t("tokens.error")}</span>
                    <ui.Button size="small" onClick={load}>
                      {ctx.t("retry")}
                    </ui.Button>
                  </div>
                </Match>
                <Match when={!data()}>
                  <div class="uebersicht-note">
                    <ui.Loader />
                  </div>
                </Match>
                <Match when={data()}>
                  <Show when={state().phase === "error"}>
                    <div class="uebersicht-note">
                      <span>{ctx.t("tokens.error")}</span>
                      <ui.Button size="small" onClick={load}>
                        {ctx.t("retry")}
                      </ui.Button>
                    </div>
                  </Show>
                  <div class="uebersicht-usage-kpis">
                    <Show when={period() === "week"}>
                      <BudgetCard />
                    </Show>
                    <For each={cards()}>{(kpi) => <KpiCard kpi={kpi} />}</For>
                    <Show when={period() !== "week"}>
                      <BudgetCard />
                    </Show>
                  </div>
                  <Show when={hasUsage()} fallback={<div class="uebersicht-note">{ctx.t("tokens.empty")}</div>}>
                    <div class="odsv-tabs" role="tablist" aria-label={ctx.t("tokens.tabs")} onKeyDown={onTabKey}>
                      <For each={[...TABS]}>
                        {(id) => (
                          <button
                            type="button"
                            class="odsv-tab"
                            role="tab"
                            id={`uebersicht-usage-tab-${id}`}
                            aria-selected={tab() === id}
                            aria-controls={`uebersicht-usage-panel-${id}`}
                            tabIndex={tab() === id ? 0 : -1}
                            onClick={() => setTab(id)}
                          >
                            {ctx.t(`tokens.tab.${id}`)}
                          </button>
                        )}
                      </For>
                    </div>
                    <div role="tabpanel" id={`uebersicht-usage-panel-${tab()}`} aria-labelledby={`uebersicht-usage-tab-${tab()}`}>
                      <Show when={tab() === "trend"} fallback={<TopTab />}>
                        <TrendTab />
                      </Show>
                    </div>
                  </Show>
                </Match>
              </Switch>
            </div>
          </div>
        </ui.Dialog>
      )
    })
  }

  return { open }
}

