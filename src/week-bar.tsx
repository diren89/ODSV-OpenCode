// Fortschrittsleiste „Wochenverbrauch“ ganz unten in der Seitenleiste (Kosten Mo–heute gegen ein Wochenbudget).
// Mechanik: ein eigener DOM-Knoten in `[data-slot=vertical-tabs-footer]`, mit Solid `render()` gezeichnet. Ein TitlebarItem
// kann nur Label und Icon; eine Leiste mit Füllung, Soll-Strich und Tooltip geht damit nicht. Ein MutationObserver hängt den
// Knoten wieder ein, falls die App den Footer neu aufbaut (wie inbox-current.ts). Die App behält ihre Struktur; wir fügen
// nur ein Kind hinzu und räumen es beim Plugin-Ende wieder weg.
import { createEffect, createMemo, createSignal, onCleanup, Show } from "solid-js"
import { render } from "solid-js/web"
import type { Plugin } from "@opencode/plugin/gui"
import type { definition } from "./gui/definition.ts"
import { createUsageLoader } from "./usage-data.ts"
import { averageBudget, lastFullWeeks, rangeOf, periodDays, resolveBudget, sameTimeLastWeek, weekState, WEEK_BUDGET_WEEKS } from "./usage.ts"
import { makeFormat, weekTexts } from "./usage-view.ts"
import { throttle } from "./orchestra.ts"
import { LitellmSpend, type SpendReading } from "./litellm-contract.ts"
import { combineWeek, type WeekCost } from "./litellm.ts"

type Ctx = Parameters<Plugin.Setup<typeof definition>>[0]
export const WEEK_NODE_ATTR = "data-ueb-week"
const SERVER = "sidecar"
const FOOTER = "[data-slot=vertical-tabs-footer]"
const EVENT_MS = 30_000
const REFRESH_MS = 5 * 60_000

export interface WeekBar {
  /** Wochenkosten aus LiteLLM (echt oder gemischt), sonst `undefined`. */
  litellm(): WeekCost | undefined
  /** Wochenkosten insgesamt (LiteLLM, gemischt oder geschätzt); `undefined`, solange nichts geladen ist. */
  cost(): WeekCost | undefined
  stop(): void
}

/** `onOpen` öffnet die Token-Seite (mit Zeitraum „Laufende Woche“). */
export function createWeekBar(ctx: Ctx, deps: { onOpen: () => void }): WeekBar {
  if (typeof document === "undefined") return { litellm: () => undefined, cost: () => undefined, stop() {} }
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const loader = createUsageLoader(ctx.client, timezone)

  // Schätzung (OpenCode-Statistik) und Messung (LiteLLM, vom Hauptprozess).
  const [estimate, setEstimate] = createSignal<number | undefined>()
  const [gap, setGap] = createSignal<number | undefined>()
  const [reading, setReading] = createSignal<SpendReading | undefined>()
  const cost = createMemo<WeekCost | undefined>(() => {
    const est = estimate()
    if (est === undefined) return undefined
    const r = reading()
    if (!r?.ok) return combineWeek(undefined, est)
    return combineWeek({ measured: r.measured, since: r.since, partial: r.partial, gap: r.partial ? { from: r.gapFrom, to: r.gapTo } : undefined }, est, gap())
  })
  const spent = () => cost()?.value
  const [last, setLast] = createSignal<number | undefined>()
  const [auto, setAuto] = createSignal<number | undefined>()
  const [now, setNow] = createSignal(new Date())
  const budget = createMemo(() => resolveBudget(ctx.stores.usage.value.weeklyBudget, auto()))
  const state = createMemo(() => weekState(spent() ?? 0, budget().value, now()))

  const spend = () => ctx.main(LitellmSpend)
  let disposed = false
  // Vorwochen sind unveränderlich: der Durchschnitt wird je Wochenbeginn einmal geladen (Cache der Datenschicht).
  const loadAuto = async () => {
    const weeks = lastFullWeeks(new Date())
    const costs = await Promise.all(weeks.map((range) => loader.stats(range, undefined).then((s) => s.cost)))
    if (!disposed) setAuto(averageBudget(costs))
  }
  const load = async (fresh = false) => {
    if (disposed || document.hidden) return
    const current = new Date()
    setNow(current)
    try {
      const week = rangeOf(periodDays("week", current))
      const [total, before] = await Promise.all([loader.stats(week, undefined, fresh), loader.stats(sameTimeLastWeek(current), undefined)])
      if (disposed) return
      setEstimate(total.cost)
      setLast(before.cost)
      // Echte Kosten: der Hauptprozess ruft LiteLLM höchstens alle 10 min ab und gibt sonst den letzten Stand. Fehlt das Gateway
      // oder schlägt der Abruf fehl, bleibt es still bei der Schätzung.
      const measured = await spend().spend().catch(() => undefined)
      if (disposed) return
      setReading(measured)
      // Lücke (Mo 00:00 bis erster Messpunkt) aus der Schätzung füllen.
      if (measured?.ok && measured.partial) {
        const missing = await loader.stats({ from: measured.gapFrom, to: measured.gapTo }, undefined).catch(() => undefined)
        if (!disposed) setGap(missing?.cost)
      } else setGap(undefined)
      void loadAuto().catch((error) => console.warn("[uebersicht] week budget", error))
    } catch (error) {
      console.warn("[uebersicht] week usage", error)
    }
  }
  const throttled = throttle(() => void load(true), EVENT_MS)

  // Ereignisse der App: nach jedem Schritt oder Lauf hat sich der Verbrauch geändert.
  const data = () => ctx.servers.get(SERVER)?.data
  const subscribe = () => {
    const d = data()
    if (!d) return () => undefined
    const offs = (["session.step.ended", "session.execution.succeeded"] as const).map((type) => d.on(type, () => !document.hidden && throttled()))
    return () => offs.forEach((off) => off())
  }
  let unsubscribe = subscribe()
  let subscribedTo = data()
  const timer = setInterval(() => {
    if (document.hidden) return
    // Neu verbundener Server: Abonnement erneuern.
    if (data() !== subscribedTo) {
      unsubscribe()
      subscribedTo = data()
      unsubscribe = subscribe()
    }
    void load(true)
  }, REFRESH_MS)
  const onVisible = () => !document.hidden && void load()
  document.addEventListener("visibilitychange", onVisible)
  void load()

  // ── DOM ──
  const host = document.createElement("div")
  host.setAttribute(WEEK_NODE_ATTR, "")
  const f = createMemo(() => makeFormat(ctx.locale.locale()))
  const texts = createMemo(() =>
    weekTexts(
      { spent: spent() ?? 0, budget: budget().value, source: budget().source, state: state(), last: last(), now: now(), weeks: WEEK_BUDGET_WEEKS, cost: cost()?.source, since: cost()?.since },
      f(),
      (key, params) => ctx.t(key, params),
      ctx.locale.locale(),
    ),
  )
  const dispose = render(() => {
    createEffect(() => host.setAttribute("data-status", state().status))
    onCleanup(() => host.removeAttribute("data-status"))
    return (
      <Show when={spent() !== undefined}>
        <button
          type="button"
          class="uebersicht-week"
          data-status={state().status}
          role="progressbar"
          aria-label={ctx.t("week.label")}
          aria-valuemin={0}
          aria-valuemax={budget().value ?? 0}
          aria-valuenow={budget().value === undefined ? undefined : Math.round((spent() ?? 0) * 100) / 100}
          aria-valuetext={texts().valuetext}
          title={texts().tooltip}
          onClick={deps.onOpen}
        >
          <span class="uebersicht-week-row">
            <span class="uebersicht-week-line">{texts().line}</span>
            <span class="uebersicht-week-pct" data-warn={state().status === "over" || state().status === "near" ? state().status : undefined}>{texts().percent}</span>
          </span>
          <span class="uebersicht-week-track" aria-hidden="true">
            <span class="uebersicht-week-fill" style={{ width: `${(state().fill * 100).toFixed(2)}%` }} />
            <Show when={budget().value !== undefined}>
              <span class="uebersicht-week-pace" style={{ left: `${(state().pace * 100).toFixed(2)}%` }} />
            </Show>
          </span>
        </button>
      </Show>
    )
  }, host)

  // ── Einhängen: letztes Kind des Footers; bei Umbau durch die App erneut ──
  const attach = () => {
    const footer = document.querySelector(FOOTER)
    if (!footer) return
    if (host.parentElement !== footer || footer.lastElementChild !== host) footer.appendChild(host)
  }
  let queued = false
  const observer = new MutationObserver(() => {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      attach()
    })
  })
  observer.observe(document.body, { childList: true, subtree: true })
  attach()

  /** Für die Token-Seite: aktueller LiteLLM-Stand dieser Woche (nur wenn gemessen). */
  return {
    litellm: () => (reading()?.ok ? cost() : undefined),
    cost,
    stop() {
      disposed = true
      observer.disconnect()
      clearInterval(timer)
      throttled.cancel()
      unsubscribe()
      document.removeEventListener("visibilitychange", onVisible)
      dispose()
      host.remove()
      loader.clear()
    },
  }
}
