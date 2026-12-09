// Seitenleiste (Inbox): Subagenten unter ihrer Haupt-Sitzung ein- und ausklappbar.
//
// DOM-Variante: Je Haupt-Zeile ein EIGENER Knoten (`div[data-ueb-sub]`) auf Abschnittsebene, als Geschwister des
// Zeilencontainers (nicht darin). Der Zeilencontainer der App wird per CSS aufgelöst (`display: contents`), damit Zeilen und
// unsere Knoten im Flex-Fluss des Abschnitts liegen; die Reihenfolge kommt aus `order` (Zeile k: Vielfaches von 10, unser
// Knoten: Zeile + 1; siehe sidebar-groups.ts). Warum so: Die App ersetzt beim Neu-Rendern die Kinder des Zeilencontainers (belegt im
// Chromium-Nachbau: eingefügte Knoten dort verschwinden), den Abschnitt selbst aber nur, wenn er ganz neu entsteht. Dann hängt
// der Beobachter die Knoten wieder ein (wie week-bar.tsx); der aufgeklappte Zustand liegt im Store, nicht im Knoten.
// Hängt an App-Interna (2.4.4): ohne passende Zeilen tut der Beobachter nichts.
import { createMemo, createRoot, createSignal, For, Show } from "solid-js"
import { render } from "solid-js/web"
import type { Plugin } from "@opencode/plugin/gui"
import type { definition } from "./definition.ts"
import { duration, runStart, throttle } from "../orchestra.ts"
import { sessionIdOf } from "../sidebar-groups.ts"
import { createSubagentLoader, splitVisible, summarize, summaryStatus, summaryText, toggleOpen, type SubNode, type SubSession, type SubStatus } from "../sidebar-subagents.ts"

type Ctx = Parameters<Plugin.Setup<typeof definition>>[0]
export const SUB_ATTR = "data-ueb-sub"
const SERVER = "sidecar"
const ROW = "[data-slot=sidebar-inbox-item]"
const SECTION = "[data-slot=sidebar-inbox] [role=group]"
/** Echter Neuabruf (neue/gelöschte Sitzungen): höchstens alle 5 s. Neuberechnung aus dem Cache (Status aus dem App-Speicher): schnell. */
const REFETCH_MS = 5_000
const RECOMPUTE_MS = 300
const ICON: Record<SubStatus, string> = { running: "status-active", waiting: "circle-exclamation", done: "circle-check", failed: "circle-x", idle: "dash" }

export interface SubagentsView {
  /** Nach jedem Ordnen der Zeilen: Knoten anlegen, verschieben, entfernen; sichtbare Wurzeln melden. */
  sync(): void
  /** Ereignis der App (Lauf, Anlage, Freigabe, Rückfrage …): gedrosselt neu berechnen. */
  notify(type: string): void
  /** Schalter aus: Knoten entfernen und nichts mehr laden. */
  stop(): void
}

export function createSubagentsView(ctx: Ctx, deps: { open: (id: string) => void }): SubagentsView {
  if (typeof document === "undefined") return { sync() {}, notify() {}, stop() {} }
  const store = ctx.stores.tree
  const enabled = () => store.value.sidebarSubagents !== false

  const [trees, setTrees] = createSignal<ReadonlyMap<string, SubNode[]>>(new Map(), { equals: false })
  const [now, setNow] = createSignal(Date.now())
  const server = () => ctx.servers.get(SERVER)

  const loader = createSubagentLoader({
    fetchPage: async (cursor) => {
      const page = await ctx.client.session.list({ limit: 200, archived: false, cursor })
      const data: SubSession[] = page.data.map((info) => ({ id: info.id, parentID: info.parentID, agent: info.agent, title: info.title, outcome: info.outcome, time: { created: info.time.created, updated: info.time.updated, busy: info.time.busy, idle: info.time.idle, viewed: info.time.viewed } }))
      return { data, cursor: { next: typeof page.cursor.next === "string" ? page.cursor.next : null } }
    },
    active: () => ctx.client.session.active().then((result) => Object.keys(result)),
    storeRunning: () => server()?.data.session.active() ?? [],
    waitingKnown: () => {
      const data = server()?.data
      return data ? [...new Set([...data.session.permission.sessions(), ...data.session.form.sessions()])] : []
    },
    checkWaiting: async (ids) => {
      const found: string[] = []
      await Promise.all(
        ids.map(async (sessionID) => {
          const [permissions, forms] = await Promise.all([ctx.client.permission.list({ sessionID }).catch(() => []), ctx.client.session.form.list({ sessionID }).catch(() => [])])
          if (permissions.length > 0 || forms.length > 0) found.push(sessionID)
        }),
      )
      return found
    },
    rootCreated: (id) => server()?.data.session.get(id)?.time.created,
    now: () => Date.now(),
  })

  let stopped = false
  const run = (force: boolean) =>
    void loader
      .refresh(force)
      .then((result) => {
        if (stopped) return
        setTrees(result)
        sync()
      })
      .catch((error) => console.warn("[uebersicht] subagents", error))
  const refetch = throttle(() => run(true), REFETCH_MS)
  const recompute = throttle(() => run(false), RECOMPUTE_MS)

  // ── Knoten ──
  interface Entry {
    host: HTMLElement
    dispose: () => void
  }
  const entries = new Map<string, Entry>()
  const timer = setInterval(() => setNow(Date.now()), 1000)

  const label = (key: string, params?: Record<string, string | number>) => ctx.t(key, params)
  const relative = (time: number) => {
    const seconds = Math.round((time - Date.now()) / 1000)
    const abs = Math.abs(seconds)
    const format = new Intl.RelativeTimeFormat(ctx.locale.locale(), { numeric: "auto", style: "short" })
    if (abs < 45) return label("time.now")
    if (abs < 3600) return format.format(Math.round(seconds / 60), "minute")
    if (abs < 86400) return format.format(Math.round(seconds / 3600), "hour")
    return format.format(Math.round(seconds / 86400), "day")
  }
  const timeOf = (node: SubNode) => (node.status === "running" ? duration(now() - runStart({ created: node.created, busy: node.busy })) : relative(node.updated))

  const Block = (props: { id: string }) => {
    const all = createMemo(() => trees().get(props.id) ?? [])
    // Fertige ausblenden: laufend/wartend immer, Fehler bis angesehen, fertige bis angesehen bzw. höchstens 10 Min.
    // „+ N fertig“ blendet sie für diese Sitzung wieder ein (nur bis zum nächsten Neustart, nicht gespeichert).
    const [showAll, setShowAll] = createSignal(false)
    const rootViewed = () => server()?.data.session.get(props.id)?.time.viewed
    const split = createMemo(() => splitVisible(all(), now(), rootViewed(), showAll()))
    const nodes = () => split().shown
    const summary = createMemo(() => summarize(nodes()))
    const opened = () => store.value.subOpen.includes(props.id)
    const listId = `ueb-sub-${props.id}`
    const status = () => summaryStatus(summary())
    const text = () => summaryText(summary(), (key, count) => ctx.plural(key, count))
    return (
      <Show when={all().length > 0}>
        <button
          type="button"
          class="uebersicht-sub-toggle"
          aria-expanded={opened()}
          aria-controls={listId}
          onClick={() =>
            store.update((draft) => {
              draft.subOpen = toggleOpen(draft.subOpen, props.id)
            })
          }
        >
          <ctx.ui.Icon name={opened() ? "chevron-down" : "chevron-right"} size="small" />
          <span class="uebersicht-ring" data-status={status()} role="img" aria-label={label(`orch.status.${status()}`)} />
          <span class="uebersicht-sub-text">{text()}</span>
        </button>
        <Show when={split().hidden > 0}>
          <button type="button" class="uebersicht-sub-more" onClick={() => setShowAll(true)}>
            {ctx.plural("sub.hidden", split().hidden)}
          </button>
        </Show>
        <Show when={opened()}>
          <ul class="uebersicht-sub-list" id={listId} role="list">
            <For each={nodes()}>
              {(node) => (
                <li role="listitem" style={{ "--ueb-depth": String(node.depth - 1) }}>
                  <button type="button" class="uebersicht-sub-item" title={node.title || node.agent} onClick={() => deps.open(node.id)}>
                    <span class="uebersicht-ring" data-status={node.status} role="img" aria-label={label(`orch.status.${node.status}`)} />
                    <span class="uebersicht-sub-agent">{node.agent ?? label("orch.sub")}</span>
                    <span class="uebersicht-sub-title">{node.title || label("untitled")}</span>
                    <span class="uebersicht-sub-time">{timeOf(node)}</span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
    )
  }

  const place = (id: string, row: HTMLElement) => {
    const section = row.closest(SECTION)
    if (!section) return
    let entry = entries.get(id)
    if (!entry) {
      const host = document.createElement("div")
      host.setAttribute(SUB_ATTR, id)
      const dispose = createRoot((disposeRoot) => {
        const stopRender = render(() => <Block id={id} />, host)
        return () => (stopRender(), disposeRoot())
      })
      entry = { host, dispose }
      entries.set(id, entry)
    }
    // Direkt unter der Zeile: order = order der Zeile + 1. Ohne Inline-order der Zeile (Gruppierung aus) steht sie bei 0.
    const order = String(Number(row.style.order || 0) + 1)
    if (entry.host.style.order !== order) entry.host.style.order = order
    // Läufe: Der Knoten folgt der Einrückung und dem Ein-/Ausklappen seiner Zeile (CSS in inbox-style.ts, Abschnitt 10).
    const isRun = row.hasAttribute("data-ueb-run-row")
    const isHidden = row.hasAttribute("data-ueb-run-hidden")
    if (isRun !== entry.host.hasAttribute("data-ueb-run-sub")) isRun ? entry.host.setAttribute("data-ueb-run-sub", "") : entry.host.removeAttribute("data-ueb-run-sub")
    if (isHidden !== entry.host.hasAttribute("data-ueb-run-sub-hidden")) isHidden ? entry.host.setAttribute("data-ueb-run-sub-hidden", "") : entry.host.removeAttribute("data-ueb-run-sub-hidden")
    // Der Knoten gehört an die Abschnittsebene (Geschwister des Zeilencontainers), nicht in den Container.
    if (entry.host.parentElement !== section) section.appendChild(entry.host)
  }

  const drop = (id: string) => {
    const entry = entries.get(id)
    if (!entry) return
    entry.dispose()
    entry.host.remove()
    entries.delete(id)
  }

  function sync() {
    if (stopped) return
    if (!enabled()) return clear()
    const rows = [...document.querySelectorAll(ROW)] as HTMLElement[]
    const ids = new Map<string, HTMLElement>()
    for (const row of rows) {
      const id = sessionIdOf(row.getAttribute("data-focus-key"))
      if (id && row.closest(SECTION)) ids.set(id, row)
    }
    // Sichtbare Wurzeln dem Dienst melden; hat sich die Menge geändert (neue Zeile), neu berechnen (aus dem Cache, wenn möglich).
    if (loader.setVisible([...ids.keys()])) recompute()
    const current = trees()
    for (const [id, row] of ids) {
      const nodes = current.get(id) ?? []
      // Nur, wenn mindestens ein Subagent sichtbar ist; sonst kein Aufklapper (fertige sind dann ausgeblendet).
      const rootViewed = server()?.data.session.get(id)?.time.viewed
      if (nodes.length > 0 && splitVisible(nodes, Date.now(), rootViewed).shown.length > 0) place(id, row)
      else drop(id)
    }
    for (const id of [...entries.keys()]) if (!ids.has(id)) drop(id)
  }

  function clear() {
    for (const id of [...entries.keys()]) drop(id)
  }

  // Der Beobachter in sidebar-groups.ts ruft sync() nach jedem Ordnen; zusätzlich hier: Hängt die App einen Abschnitt neu ein,
  // fehlen unsere Knoten – die Zeilen sind dann neu und lösen den Beobachter dort ohnehin aus.
  return {
    sync,
    notify(type) {
      if (!enabled()) return
      // Neue/entfernte Sitzungen brauchen einen frischen Abruf; Lauf-, Freigabe- und Rückfrage-Ereignisse nur eine Neuberechnung
      // (der App-Speicher kennt den Status schon).
      if (type === "session.created" || type === "session.deleted" || type === "session.archived") refetch()
      else recompute()
    },
    stop() {
      stopped = true
      refetch.cancel()
      recompute.cancel()
      clearInterval(timer)
      clear()
    },
  }
}
