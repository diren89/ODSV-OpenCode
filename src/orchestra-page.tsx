// Orchestrierungsansicht: Kacheln mit laufenden Sitzungen live. Daten kommen aus dem reaktiven Datenspeicher der App
// (`ctx.servers.get("sidecar").data`): Er reduziert Live-Ereignisse selbst (Text-/Werkzeug-Deltas) und hält Freigaben
// und Rückfragen. Hier wird nur gelesen, gruppiert und dargestellt; Rendern wird je Kachel gedrosselt.
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, Show } from "solid-js"
import type { Plugin } from "@opencode/plugin/gui"
import type { definition } from "./gui/definition.ts"
import { buildTree, inferHome, tileLabel, type ProjectRef, type SessionRef, type Tree } from "./project-tree.ts"
import {
  applyDrag,
  buildGroups,
  computeLayout,
  duration,
  filterByProject,
  LAYOUTS,
  MAX_TILES,
  normalizeState,
  pinCandidates,
  projectsOf,
  runStart,
  throttle,
  tileItems,
  tileStatus,
  togglePin,
  unionRunning,
  withFinished,
  type Divider,
  type Group,
  type LayoutKind,
  type OrchestraState,
  type SessionNode,
  type TileItem,
  type TileStatus,
} from "./orchestra.ts"

type Ctx = Parameters<Plugin.Setup<typeof definition>>[0]
const SERVER = "sidecar"
const RENDER_MS = 100
const POLL_MS = 5000
const ellipsis = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
const ICON: Record<TileStatus, string> = { running: "status-active", waiting: "circle-exclamation", done: "circle-check", failed: "circle-x", idle: "dash" }

type Data = NonNullable<ReturnType<Ctx["servers"]["get"]>>["data"]
type SessionInfo = ReturnType<Data["session"]["get"]>

const node = (info: SessionInfo): SessionNode => ({
  id: info.id,
  parentID: info.parentID,
  title: info.title,
  agent: info.agent,
  projectID: info.projectID,
  outcome: info.outcome,
  time: { created: info.time.created, updated: info.time.updated, viewed: info.time.viewed, idle: info.time.idle },
})

// ── Kachel ─────────────────────────────────────────────────────────

function Tile(props: {
  ctx: Ctx
  data: () => Data | undefined
  id: string
  index: number
  dim: boolean
  sub: boolean
  focused: boolean
  collapsed: boolean
  pinned: boolean
  childRunning: boolean
  /** Projektname (Anzeige in der Meta-Zeile). */
  project?: string
  /** Läuft laut globaler API (auch wenn der App-Speicher die Sitzung nicht als laufend kennt). */
  runningGlobal: boolean
  onFocus: () => void
  onPin: () => void
  onToggleCollapsed: () => void
  onOpen: () => void
  onLayoutFocus: () => void
  registerEl: (el: HTMLElement | undefined) => void
}) {
  const ctx = props.ctx
  const ui = ctx.ui
  const [failed, setFailed] = createSignal<unknown>()
  const [now, setNow] = createSignal(Date.now())
  const [text, setText] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>({})
  const [follow, setFollow] = createSignal(true)
  let scroller: HTMLDivElement | undefined

  const info = () => props.data()?.session.get(props.id)
  const running = () => props.runningGlobal || props.data()?.session.status(props.id) === "running"
  const permissions = () => props.data()?.session.permission.list(props.id) ?? []
  const forms = () => props.data()?.session.form.list(props.id) ?? []
  const waiting = () => permissions().length > 0 || forms().length > 0
  const status = () => tileStatus({ running: running(), waiting: waiting(), childRunning: props.childRunning, session: info() ? node(info()!) : undefined })
  const title = () => info()?.title || ctx.t("untitled")

  // Nachrichten: nur sichtbare (nicht eingeklappte) Kacheln werden synchronisiert; der App-Speicher hängt Deltas selbst an.
  createEffect(
    on(
      () => [props.collapsed, props.data(), props.id] as const,
      ([collapsed, data, id]) => {
        if (!data) return
        void data.session.sync(id).catch((error) => setFailed(error))
        if (collapsed) return
        void data.session.message.sync(id).catch((error) => setFailed(error))
        void data.session.permission.sync(id).catch(() => undefined)
        void data.session.form.sync(id).catch(() => undefined)
      },
    ),
  )
  // Laufzeit tickt; alle 5 s wird nachgeladen, falls die App den Nachrichtenspeicher dieser Sitzung inzwischen geräumt hat.
  const tick = setInterval(() => setNow(Date.now()), 1000)
  const reload = setInterval(() => {
    const data = props.data()
    if (props.collapsed || !data) return
    // Läuft die Sitzung, aber Ereignisse kommen nicht an (z. B. anderes Verzeichnis), hält ein Nachladen alle 5 s die Kachel aktuell.
    // Nur sichtbare Kacheln; Ruhende laden nur bei leerem Verlauf.
    if (props.runningGlobal || data.session.message.list(props.id).length === 0) void data.session.message.sync(props.id).catch(() => undefined)
  }, POLL_MS)
  onCleanup(() => (clearInterval(tick), clearInterval(reload)))

  // Gedrosselte Sicht: Der Speicher ändert sich pro Delta; gerendert wird höchstens alle RENDER_MS.
  const [items, setItems] = createSignal<TileItem[]>([])
  const refresh = throttle(() => {
    try {
      const messages = props.data()?.session.message.list(props.id) ?? []
      // Nur die letzten Nachrichten anfassen: Zeilen sind auf 30 begrenzt.
      setItems(tileItems(messages.slice(-40) as never, 30))
      setFailed(undefined)
    } catch (error) {
      setFailed(error)
    }
  }, RENDER_MS)
  onCleanup(() => refresh.cancel())
  createEffect(() => {
    if (props.collapsed) return
    // Liest den reaktiven Speicher tief genug, damit Deltas die Kachel anstoßen (letzte Nachricht, Anzahl Teile, Textlänge).
    const messages = props.data()?.session.message.list(props.id) ?? []
    const last = messages[messages.length - 1] as { content?: { text?: string; state?: { status?: string } }[] } | undefined
    void messages.length
    void last?.content?.length
    last?.content?.forEach((part) => (void part.text?.length, void part.state?.status))
    refresh()
  })
  // Automatisch nach unten, solange nicht hochgescrollt wurde.
  createEffect(() => {
    items()
    if (!follow() || !scroller) return
    queueMicrotask(() => scroller && (scroller.scrollTop = scroller.scrollHeight))
  })
  const onScroll = () => {
    if (!scroller) return
    setFollow(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 24)
  }

  // ── Eingriffe (wirken auf ECHTE Sitzungen) ──
  const fail = (key: string, error: unknown) => {
    console.warn("[uebersicht] orchestra", key, error)
    ctx.toast.show({ title: ctx.t(key), variant: "error" })
  }
  const stop = async () => {
    try {
      await ctx.servers.get(SERVER)!.client.session.interrupt({ sessionID: props.id })
    } catch (error) {
      fail("orch.stop.failed", error)
    }
  }
  const send = async () => {
    const value = text().trim()
    if (!value || busy()) return
    setBusy(true)
    try {
      await props.data()!.session.prompt({ sessionID: props.id, text: value })
      setText("")
    } catch (error) {
      fail("orch.send.failed", error)
    } finally {
      setBusy(false)
    }
  }
  const decide = async (requestID: string, decision: "once" | "always" | "reject") => {
    try {
      await props.data()!.session.permission.reply({ sessionID: props.id, requestID, decision })
    } catch (error) {
      fail("orch.reply.failed", error)
    }
  }

  const runtime = () => {
    const created = info()?.time
    return created && running() ? duration(now() - runStart(created)) : undefined
  }
  const model = () => {
    const messages = props.data()?.session.message.list(props.id) ?? []
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i] as { type: string; model?: { id: string; variant?: string } }
      if (message.type === "assistant" && message.model) return message.model.variant && message.model.variant !== "default" ? `${message.model.id} (${message.model.variant})` : message.model.id
    }
    return info()?.model ? info()!.model!.id : undefined
  }
  const cost = () => {
    const value = info()?.cost
    return value === undefined ? undefined : new Intl.NumberFormat(ctx.locale.locale(), { style: "currency", currency: "USD" }).format(value)
  }

  return (
    <section
      class="uebersicht-tile"
      ref={props.registerEl}
      tabIndex={0}
      data-status={status()}
      data-dim={props.dim ? "" : undefined}
      data-focused={props.focused ? "" : undefined}
      data-collapsed={props.collapsed ? "" : undefined}
      aria-label={`${props.index + 1}: ${title()} – ${ctx.t(`orch.status.${status()}`)}`}
      onFocusIn={props.onFocus}
    >
      <header class="uebersicht-tile-head">
        <span class="uebersicht-ring" data-status={status()} aria-hidden="true" />
        <span class="uebersicht-tile-status">
          <ui.Icon name={ICON[status()] as never} size="small" />
          {ctx.t(`orch.status.${status()}`)}
        </span>
        <span class="uebersicht-tile-title" title={title()}>{title()}</span>
        <Show when={props.sub}>
          <span class="uebersicht-tile-tag">{ctx.t("orch.sub")}</span>
        </Show>
        <Show when={props.dim}>
          <span class="uebersicht-tile-tag">{ctx.t("orch.finished")}</span>
        </Show>
        <span class="uebersicht-tile-keys" aria-hidden="true">{props.index < 9 ? `⌘${props.index + 1}` : ""}</span>
        <ui.Tooltip value={ctx.t(props.collapsed ? "orch.expand" : "orch.minimize")}>
          <ui.IconButton icon={props.collapsed ? "chevron-right" : "chevron-down"} label={ctx.t(props.collapsed ? "orch.expand" : "orch.minimize")} size="small" onClick={props.onToggleCollapsed} />
        </ui.Tooltip>
      </header>
      <div class="uebersicht-tile-meta">
        <Show when={props.project}>{(name) => <span class="uebersicht-tile-project" title={ctx.t("orch.project")}>{ellipsis(name(), 28)}</span>}</Show>
        <Show when={info()?.agent}>{(agent) => <span title={ctx.t("dim.agent")}>{agent()}</span>}</Show>
        <Show when={model()}>{(value) => <span title={ctx.t("dim.model")}>{ellipsis(value(), 26)}</span>}</Show>
        <Show when={runtime()}>{(value) => <span class="uebersicht-tile-num">{ctx.t("orch.runtime", { time: value() })}</span>}</Show>
        <Show when={cost()}>{(value) => <span class="uebersicht-tile-num" title={ctx.t("orch.cost")}>{value()}</span>}</Show>
      </div>

      <Show when={!props.collapsed}>
        <Show
          when={!failed()}
          fallback={
            <div class="uebersicht-note">
              <span>{ctx.t("orch.tile.error")}</span>
              <ui.Button size="small" onClick={() => (setFailed(undefined), refresh())}>
                {ctx.t("orch.tile.retry")}
              </ui.Button>
            </div>
          }
        >
          <div class="uebersicht-tile-body" ref={scroller} onScroll={onScroll} role="log" aria-live="off" aria-label={title()}>
            <Show when={items().length > 0} fallback={<p class="uebersicht-tile-empty">{ctx.t("orch.tile.empty")}</p>}>
              <Index each={items()}>
                {(item) => (
                  <Show
                    when={item().kind === "tool" ? (item() as Extract<TileItem, { kind: "tool" }>) : undefined}
                    fallback={
                      <div class="uebersicht-msg" data-kind={item().kind}>
                        <Show when={item().kind === "user"}>
                          <span class="uebersicht-msg-who">{ctx.t("orch.tile.user")}</span>
                        </Show>
                        <Show when={item().kind === "reasoning"}>
                          <span class="uebersicht-msg-who">{ctx.t("orch.tile.thinking")}</span>
                        </Show>
                        <Show when={item().kind === "text"} fallback={<p class="uebersicht-msg-plain">{(item() as { text: string }).text}</p>}>
                          <ui.Markdown text={(item() as { text: string }).text} />
                        </Show>
                      </div>
                    }
                  >
                    {(tool) => (
                      <div class="uebersicht-tool" data-status={tool().status}>
                        <span class="uebersicht-tool-line">
                          <ui.Icon name={tool().status === "error" ? "circle-x" : tool().status === "completed" ? "check-small" : "status-active"} size="small" />
                          <span class="uebersicht-tool-name">{tool().name}</span>
                          <span class="uebersicht-tool-info" title={tool().info}>{tool().info}</span>
                          <span class="uebersicht-tool-state">{tool().status === "streaming" || tool().status === "running" ? "…" : tool().status === "error" ? "!" : ""}</span>
                          <Show when={tool().output}>
                            <button
                              type="button"
                              class="uebersicht-tool-more"
                              aria-expanded={!!expanded()[tool().key]}
                              onClick={() => setExpanded((current) => ({ ...current, [tool().key]: !current[tool().key] }))}
                            >
                              {ctx.t(expanded()[tool().key] ? "orch.tile.less" : "orch.tile.more")}
                            </button>
                          </Show>
                        </span>
                        <Show when={expanded()[tool().key] && tool().output}>
                          <pre class="uebersicht-tool-out">{tool().output}</pre>
                        </Show>
                      </div>
                    )}
                  </Show>
                )}
              </Index>
            </Show>
          </div>
          <Show when={!follow()}>
            <button type="button" class="uebersicht-tile-follow" onClick={() => (setFollow(true), scroller && (scroller.scrollTop = scroller.scrollHeight))}>
              <ui.Icon name="arrow-down-to-line" size="small" /> {ctx.t("orch.tile.follow")}
            </button>
          </Show>
        </Show>

        {/* Freigaben und Rückfragen: direkt in der Kachel beantworten */}
        <For each={permissions()}>
          {(request) => (
            <div class="uebersicht-ask" role="group" aria-label={ctx.t("orch.perm.title")}>
              <p class="uebersicht-ask-title">
                <ui.Icon name="shield" size="small" /> {ctx.t("orch.perm.title")}: <strong>{request.action}</strong>
              </p>
              <Show when={request.resources.length > 0}>
                <p class="uebersicht-ask-detail" title={request.resources.join("\n")}>{ellipsis(request.resources.join(", "), 140)}</p>
              </Show>
              <div class="uebersicht-ask-buttons">
                <ui.Button size="small" variant="neutral" onClick={() => void decide(request.id, "once")}>{ctx.t("orch.perm.once")}</ui.Button>
                <ui.Button size="small" variant="neutral" onClick={() => void decide(request.id, "always")}>{ctx.t("orch.perm.always")}</ui.Button>
                <ui.Button size="small" variant="danger" onClick={() => void decide(request.id, "reject")}>{ctx.t("orch.perm.reject")}</ui.Button>
              </div>
            </div>
          )}
        </For>
        <For each={forms()}>{(form) => <FormAsk ctx={ctx} data={props.data} form={form as never} onFail={fail} />}</For>

        <footer class="uebersicht-tile-foot">
          <form
            class="uebersicht-send"
            onSubmit={(event) => {
              event.preventDefault()
              void send()
            }}
          >
            <ui.TextInput label={ctx.t("orch.send.label", { title: ellipsis(title(), 40) })} placeholder={ctx.t("orch.send.placeholder")} value={text()} onInput={setText} onSubmit={() => void send()} disabled={busy()} />
            <ui.Button size="small" type="submit" disabled={busy() || !text().trim()}>
              {ctx.t("orch.send")}
            </ui.Button>
          </form>
          <ui.Tooltip value={ctx.t("orch.stop")}>
            <ui.IconButton icon="stop" label={ctx.t("orch.stop")} size="small" disabled={!running()} onClick={() => void stop()} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t(props.pinned ? "orch.unpin" : "orch.pin")}>
            <ui.IconButton icon="plus-small" label={ctx.t(props.pinned ? "orch.unpin" : "orch.pin")} size="small" pressed={props.pinned} onClick={props.onPin} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("orch.focus")}>
            <ui.IconButton icon="expand" label={ctx.t("orch.focus")} size="small" onClick={props.onLayoutFocus} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("orch.open")}>
            <ui.IconButton icon="square-arrow-top-right" label={ctx.t("orch.open")} size="small" onClick={props.onOpen} />
          </ui.Tooltip>
        </footer>
      </Show>
    </section>
  )
}

/** Rückfrage (Formular): Auswahlfelder als Knöpfe, Textfelder als Eingabe; Antwort → session.form.reply. */
function FormAsk(props: {
  ctx: Ctx
  data: () => Data | undefined
  form: { id: string; sessionID: string; title: string; fields: readonly Record<string, any>[] }
  onFail: (key: string, error: unknown) => void
}) {
  const ctx = props.ctx
  const ui = ctx.ui
  const [answer, setAnswer] = createSignal<Record<string, string | number | boolean | string[]>>({})
  const [sent, setSent] = createSignal(false)
  const fields = () => props.form.fields.filter((field) => field.type !== "external" && !field.hidden)
  const missing = () => fields().some((field) => field.required && (answer()[field.key] === undefined || answer()[field.key] === ""))
  const set = (key: string, value: string | number | boolean | string[]) => setAnswer((current) => ({ ...current, [key]: value }))
  const submit = async (override?: Record<string, string | number | boolean | string[]>) => {
    if (sent()) return
    setSent(true)
    try {
      await props.data()!.session.form.reply({ sessionID: props.form.sessionID, formID: props.form.id, answer: override ?? answer() })
    } catch (error) {
      setSent(false)
      props.onFail("orch.reply.failed", error)
    }
  }
  // Eine einzige Auswahl, nichts sonst nötig: Ein Klick beantwortet sofort.
  const single = () => (fields().length === 1 && fields()[0]!.type === "string" && fields()[0]!.options?.length ? fields()[0]! : undefined)
  return (
    <div class="uebersicht-ask" role="group" aria-label={ctx.t("orch.form.title")}>
      <p class="uebersicht-ask-title">
        <ui.Icon name="help" size="small" /> {ctx.t("orch.form.title")}: <strong>{props.form.title}</strong>
      </p>
      <For each={fields()}>
        {(field) => (
          <div class="uebersicht-ask-field">
            <Show when={field.title || field.description}>
              <p class="uebersicht-ask-detail">{field.title ?? field.description}</p>
            </Show>
            <Show when={field.options?.length} fallback={
              <Show
                when={field.type === "boolean"}
                fallback={
                  <ui.TextInput label={field.title ?? field.key} placeholder={field.placeholder} value={String(answer()[field.key] ?? field.default ?? "")} onInput={(value) => set(field.key, field.type === "number" || field.type === "integer" ? Number(value) : value)} onSubmit={() => !missing() && void submit()} />
                }
              >
                <ui.Switch label={field.title ?? field.key} checked={Boolean(answer()[field.key] ?? field.default)} onChange={(value) => set(field.key, value)} />
              </Show>
            }>
              <div class="uebersicht-ask-buttons">
                <For each={field.options as { value: string; label: string; description?: string }[]}>
                  {(option) => {
                    const multi = field.type === "multiselect"
                    const picked = () => (multi ? ((answer()[field.key] as string[] | undefined) ?? []).includes(option.value) : answer()[field.key] === option.value)
                    return (
                      <ui.Button
                        size="small"
                        variant={picked() ? "contrast" : "neutral"}
                        onClick={() => {
                          if (multi) set(field.key, picked() ? ((answer()[field.key] as string[]) ?? []).filter((v) => v !== option.value) : [...((answer()[field.key] as string[] | undefined) ?? []), option.value])
                          else if (single()) void submit({ [field.key]: option.value })
                          else set(field.key, option.value)
                        }}
                      >
                        {option.label}
                      </ui.Button>
                    )
                  }}
                </For>
              </div>
              <Show when={field.custom}>
                <ui.TextInput label={ctx.t("orch.form.other")} placeholder={ctx.t("orch.form.other")} value={typeof answer()[field.key] === "string" && !(field.options as { value: string }[]).some((o) => o.value === answer()[field.key]) ? String(answer()[field.key]) : ""} onInput={(value) => set(field.key, value)} onSubmit={() => !missing() && void submit()} />
              </Show>
            </Show>
          </div>
        )}
      </For>
      <Show when={!single()}>
        <div class="uebersicht-ask-buttons">
          <ui.Button size="small" variant="contrast" disabled={missing() || sent()} onClick={() => void submit()}>
            {ctx.t("orch.form.submit")}
          </ui.Button>
          <ui.Button size="small" variant="neutral" onClick={() => void props.data()?.session.form.cancel({ sessionID: props.form.sessionID, formID: props.form.id }).catch((error) => props.onFail("orch.reply.failed", error))}>
            {ctx.t("orch.form.cancel")}
          </ui.Button>
        </div>
      </Show>
    </div>
  )
}

// ── Seite ──────────────────────────────────────────────────────────

export function createOrchestraPage(ctx: Ctx, deps: { openSession: (id: string) => void }) {
  const store = ctx.stores.orchestra
  const state = (): OrchestraState => normalizeState(store.value)
  const edit = (mutate: (draft: OrchestraState) => void) =>
    store.update((draft) => {
      mutate(draft as unknown as OrchestraState)
    })

  const open = () => {
    ctx.dialogs.open((dialog) => {
      const ui = ctx.ui
      const data = () => ctx.servers.get(SERVER)?.data
      const [infos, setInfos] = createSignal<SessionNode[]>([])
      const [remembered, setRemembered] = createSignal<ReadonlySet<string>>(new Set())
      const [unpinned, setUnpinned] = createSignal<ReadonlySet<string>>(new Set())
      const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set())
      const [focusId, setFocusId] = createSignal<string>()
      const [dragging, setDragging] = createSignal<string>()
      const tiles = new Map<string, HTMLElement>()
      let area: HTMLDivElement | undefined

      // ── Sitzungen sammeln: projektübergreifend. Der App-Speicher kennt nur, was die App geladen hat; die laufenden Sitzungen
      //    aller Projekte liefert `client.session.active()` global. Beides wird vereinigt; fehlende Infos kommen per `session.get`
      //    und werden mit `data.session.remember` eingepflegt (damit `message.sync` und Live-Ereignisse greifen). Alle 5 s und bei Änderungen. ──
      const [globalRunning, setGlobalRunning] = createSignal<string[]>([])
      const [projectNames, setProjectNames] = createSignal<ReadonlyMap<string, string>>(new Map())
      const [projectMeta, setProjectMeta] = createSignal<ReadonlyMap<string, { letter: string; color?: string }>>(new Map())
      const [projectRefs, setProjectRefs] = createSignal<ProjectRef[]>([])
      let tmp: string | undefined
      const running = () => unionRunning(data()?.session.active() ?? [], globalRunning())
      const loadProjects = async () => {
        const server = ctx.servers.get(SERVER)
        if (!server) return
        const list = await server.client.project.list().catch(() => undefined)
        if (!list) return
        const names = new Map<string, string>()
        const meta = new Map<string, { letter: string; color?: string }>()
        for (const project of list) {
          const name = project.name || project.canonical.split(/[\\/]/).filter(Boolean).pop() || project.id
          names.set(project.id, name)
          meta.set(project.id, { letter: (project.icon?.override || name).slice(0, 1).toUpperCase(), color: project.icon?.color })
        }
        setProjectNames(names)
        setProjectMeta(meta)
        setProjectRefs(list.map((project) => ({ id: project.id, canonical: project.canonical, name: project.name })))
        tmp ??= await server.client.server.info().then((info) => info.paths.tmp, () => undefined)
      }
      const collect = async () => {
        const server = ctx.servers.get(SERVER)
        if (!server) return
        try {
          const active = await server.client.session.active().then((result) => Object.keys(result)).catch(() => undefined)
          if (active) setGlobalRunning(active)
          const wanted = new Set<string>([...server.data.session.active(), ...(active ?? globalRunning()), ...state().pins])
          const known = new Map<string, SessionNode>()
          const add = (info: SessionNode) => known.set(info.id, info)
          /** Info aus dem App-Speicher, sonst per API holen und im Speicher ablegen. */
          const info = async (id: string) => {
            const cached = server.data.session.get(id)
            if (cached) return cached
            const fetched = await server.client.session.get({ sessionID: id }).catch(() => undefined)
            if (fetched) server.data.session.remember(fetched)
            return fetched
          }
          for (const id of wanted) {
            const current = await info(id)
            if (!current) continue
            add(node(current))
            // Eltern-Kette bis zur Wurzel
            let parent = current.parentID
            for (let depth = 0; parent && depth < 6; depth++) {
              const found = await info(parent)
              if (!found) break
              add(node(found))
              parent = found.parentID
            }
          }
          // Subagenten je Wurzel
          for (const root of [...known.values()].filter((item) => !item.parentID)) {
            const page = await server.client.session.list({ parentID: root.id, limit: 50 }).catch(() => undefined)
            for (const child of page?.data ?? []) {
              if (!server.data.session.get(child.id)) server.data.session.remember(child)
              add(node(server.data.session.get(child.id) ?? child))
            }
          }
          setInfos([...known.values()])
        } catch (error) {
          console.warn("[uebersicht] orchestra collect", error)
        }
      }
      const scheduleCollect = throttle(() => void collect(), 400)
      void collect()
      void loadProjects()
      const poll = setInterval(() => void collect(), POLL_MS)
      onCleanup(() => (clearInterval(poll), scheduleCollect.cancel()))
      // Neue laufende Sitzungen → neu einsammeln (reaktiv über den App-Speicher)
      createEffect(on(() => [...(data()?.session.active() ?? [])].sort().join(","), () => scheduleCollect(), { defer: true }))
      // Subagenten und fertige Subagenten merken, solange die Ansicht offen ist
      createEffect(() => {
        const live = running()
        setRemembered((current) => {
          const next = new Set(current)
          for (const id of live) next.add(id)
          return next.size === current.size ? current : next
        })
      })

      // ── Gruppen ──
      const baseGroups = createMemo(() => buildGroups({ sessions: infos(), running: running(), pinned: state().pins }))
      const groups = createMemo<Group[]>(() => baseGroups().map((group) => withFinished(group, infos(), remembered(), unpinned())))
      // Projektfilter wirkt zuerst, dann die Wahl einer einzelnen Gruppe.
      // Filter und Optionen arbeiten mit dem Hauptprojekt: die Sitzungen werden vorher auf ihr Hauptprojekt umgeschrieben.
      const mainInfos = createMemo(() => infos().map((item) => ({ ...item, projectID: item.projectID ? (tree().isHelper(item.projectID) ? "__helpers" : tree().mainOf(item.projectID)) : item.projectID })))
      const projectGroups = createMemo(() => filterByProject(groups(), mainInfos(), state().project))
      const projectOptions = createMemo(() => [
        { value: "all", label: ctx.t("orch.project.all") },
        ...projectsOf(groups(), mainInfos(), new Map([...projectNames(), ["__helpers", ctx.t("tree.helpers")]])).map((item) => ({ value: item.id, label: `${item.name} (${item.groups})` })),
      ])
      const selected = createMemo(() => {
        const wanted = state().group
        if (wanted === "all") return projectGroups()
        const one = projectGroups().find((group) => group.root === wanted)
        return one ? [one] : projectGroups()
      })
      // Projektbaum: Läufe und Hilfsläufe gehören zu ihrem Hauptprojekt (Ordner und Elternsitzung; siehe project-tree.ts).
      const tree = createMemo<Tree>(() => {
        const refs: SessionRef[] = infos().map((item) => ({ id: item.id, projectID: item.projectID ?? "", parentID: item.parentID }))
        return buildTree(projectRefs(), refs, { home: inferHome(projectRefs()), tmp })
      })
      const rawProjectOf = (id: string) => infos().find((item) => item.id === id)?.projectID
      /** Hauptprojekt der Sitzung (bei Hilfsläufen die Sammelgruppe „Hilfsläufe“). */
      const projectOf = (id: string) => {
        const raw = rawProjectOf(id)
        if (!raw) return undefined
        return tree().isHelper(raw) ? "__helpers" : tree().mainOf(raw)
      }
      /** Name für Chips und Filter: das Hauptprojekt. */
      const projectName = (id: string) => {
        const projectID = projectOf(id)
        return projectID === "__helpers" ? ctx.t("tree.helpers") : projectID ? projectNames().get(projectID) : undefined
      }
      /** Name für Kacheln: „Hauptprojekt › Unterprojekt“ bei Kindern, sonst das Projekt. */
      const tileProject = (id: string) => {
        const raw = rawProjectOf(id)
        return tileLabel(projectName(id), raw ? projectNames().get(raw) : undefined)
      }
      // Reihenfolge der Kacheln: je Gruppe Wurzel zuerst, dann Subagenten; höchstens MAX_TILES.
      const allIds = createMemo(() => selected().flatMap((group) => group.members))
      const ids = createMemo(() => allIds().slice(0, MAX_TILES))
      const hidden = createMemo(() => Math.max(0, allIds().length - MAX_TILES))
      const finishedSet = createMemo(() => new Set(groups().flatMap((group) => group.finished)))
      const subSet = createMemo(() => new Set(groups().flatMap((group) => group.members.slice(1))))
      const childRunning = (id: string) => infos().some((item) => item.parentID === id && running().includes(item.id))
      const sessionTitle = (id: string) => infos().find((item) => item.id === id)?.title || ctx.t("untitled")

      // ── Layout ──
      const layout = createMemo(() =>
        computeLayout(state().layout, ids(), state().splits, {
          focus: focusId(),
          cols: state().cols.length ? state().cols : undefined,
          stack: state().stack.length ? state().stack : undefined,
        }),
      )
      const rectOf = (id: string) => layout().rects.find((rect) => rect.id === id)
      const pct = (value: number) => `${(value * 100).toFixed(3)}%`

      // ── Teiler ziehen (Pointer-Events mit Capture, keine Textauswahl währenddessen) ──
      const startDrag = (event: PointerEvent, divider: Divider) => {
        if (!area) return
        event.preventDefault()
        const target = event.currentTarget as HTMLElement
        target.setPointerCapture(event.pointerId)
        const rect = area.getBoundingClientRect()
        const key = String(divider.key)
        setDragging(key)
        document.body.style.userSelect = "none"
        const move = (ev: PointerEvent) => {
          const position = divider.axis === "v" ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height
          // Teiler innerhalb eines Streifens (Stapel rechts / Leiste unten) liegen in lokalen Koordinaten.
          const local = divider.axis === "h" && key.startsWith("stack:") ? (position * rect.height) / rect.height : position
          edit((draft) => {
            const next = applyDrag({ splits: draft.splits, cols: draft.cols, stack: draft.stack }, divider, local, { columns: Math.max(1, ids().length - (state().layout === "focus" ? 1 : 0)), stack: Math.max(1, ids().length - 1) })
            draft.splits = next.splits
            draft.cols = next.cols ?? draft.cols
            draft.stack = next.stack ?? draft.stack
          })
        }
        const up = () => {
          target.releasePointerCapture?.(event.pointerId)
          target.removeEventListener("pointermove", move)
          target.removeEventListener("pointerup", up)
          target.removeEventListener("pointercancel", up)
          document.body.style.userSelect = ""
          setDragging(undefined)
        }
        target.addEventListener("pointermove", move)
        target.addEventListener("pointerup", up)
        target.addEventListener("pointercancel", up)
      }
      onCleanup(() => (document.body.style.userSelect = ""))
      const nudge = (event: KeyboardEvent, divider: Divider) => {
        const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -0.02 : event.key === "ArrowRight" || event.key === "ArrowDown" ? 0.02 : 0
        if (!step) return
        event.preventDefault()
        const current = divider.axis === "v" ? divider.x : divider.y
        edit((draft) => {
          const next = applyDrag({ splits: draft.splits, cols: draft.cols, stack: draft.stack }, divider, current + step, { columns: Math.max(1, ids().length - (state().layout === "focus" ? 1 : 0)), stack: Math.max(1, ids().length - 1) })
          draft.splits = next.splits
          draft.cols = next.cols ?? draft.cols
          draft.stack = next.stack ?? draft.stack
        })
      }

      // ── Tastatur: ⌘1–9, Pfeile, Esc (Esc schließt der Dialog selbst) ──
      const focusTile = (index: number) => {
        const id = ids()[index]
        if (!id) return
        setFocusId(id)
        tiles.get(id)?.focus()
      }
      const onKey = (event: KeyboardEvent) => {
        const digit = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1
        if ((event.metaKey || event.ctrlKey) && digit >= 0) {
          event.preventDefault()
          focusTile(digit)
          return
        }
        const target = event.target as HTMLElement
        // Pfeile nur, wenn der Fokus auf einer Kachel selbst liegt (nicht in einem Eingabefeld).
        if (!target.classList?.contains("uebersicht-tile")) return
        const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0
        if (!step) return
        event.preventDefault()
        const current = ids().findIndex((id) => tiles.get(id) === target)
        focusTile((current + step + ids().length) % ids().length)
      }
      document.addEventListener("keydown", onKey, true)
      onCleanup(() => document.removeEventListener("keydown", onKey, true))

      const pick = async () => {
        const server = ctx.servers.get(SERVER)
        // Wurzelsitzungen ALLER Projekte (nicht nur, was der App-Speicher geladen hat), jüngste zuerst.
        const page = await server?.client.session.list({ limit: 200, parentID: "null" }).catch(() => undefined)
        const known = (page?.data ?? []).map(node)
        const list = pinCandidates(known.length ? known : (data()?.session.list() ?? []).map(node), state().pins, projectNames(), 200)
        const id = await ctx.dialogs.select({
          title: ctx.t("orch.pick.title"),
          placeholder: ctx.t("orch.pick.placeholder"),
          options: list.map((item) => ({ title: item.title || ctx.t("untitled"), value: item.id, description: [item.project, item.agent].filter(Boolean).join(" · "), group: item.project || undefined })),
        })
        if (id) edit((draft) => void (draft.pins = togglePin(draft.pins, id)))
      }
      const pin = (id: string) => {
        const was = state().pins.includes(id)
        edit((draft) => void (draft.pins = togglePin(draft.pins, id)))
        // Lösen: auch fertige Subagenten verschwinden aus der Ansicht.
        if (was || finishedSet().has(id)) setUnpinned((current) => new Set([...current, id]))
        else setUnpinned((current) => (current.has(id) ? new Set([...current].filter((x) => x !== id)) : current))
        if (was || finishedSet().has(id)) void collect()
      }

      return (
        <ui.Dialog
          title={ctx.t("orch.title")}
          description={ctx.t("orch.description")}
          size="x-large"
          footer={
            <>
              <span class="uebersicht-orch-keys">{ctx.t("orch.keys")}</span>
              <ui.Button variant="neutral" icon="plus" onClick={() => void pick()}>
                {ctx.t("orch.empty.pin")}
              </ui.Button>
              <ui.Button variant="neutral" onClick={dialog.close}>
                {ctx.t("close")}
              </ui.Button>
            </>
          }
        >
          <div class="uebersicht-frame uebersicht-orch-frame">
            <div class="uebersicht-orch">
              <div class="uebersicht-orch-bar">
                <Show when={projectOptions().length > 2 || state().project !== "all"}>
                  <div class="uebersicht-orch-project">
                    <ui.Select label={ctx.t("orch.project")} options={projectOptions()} value={state().project} onChange={(value) => edit((draft) => void (draft.project = value))} />
                  </div>
                </Show>
                <div class="uebersicht-orch-groups" role="tablist" aria-label={ctx.t("orch.groups")}>
                  <button type="button" role="tab" class="uebersicht-orch-chip" aria-selected={state().group === "all"} onClick={() => edit((draft) => void (draft.group = "all"))}>
                    {ctx.t("orch.group.all")} <span class="uebersicht-orch-count">{projectGroups().length}</span>
                  </button>
                  <For each={projectGroups()}>
                    {(group) => {
                      const meta = () => projectMeta().get(projectOf(group.root) ?? "")
                      return (
                        <button type="button" role="tab" class="uebersicht-orch-chip" aria-selected={state().group === group.root} title={[projectName(group.root), sessionTitle(group.root)].filter(Boolean).join(" · ")} onClick={() => edit((draft) => void (draft.group = group.root))}>
                          <span class="uebersicht-ring" data-status={group.live ? "running" : "idle"} aria-hidden="true" />
                          <Show when={meta()}>
                            {(m) => (
                              <span class="uebersicht-avatar uebersicht-orch-avatar" aria-hidden="true" style={m().color ? { background: `var(--avatar-background-${m().color}, var(--surface-raised-base))`, color: `var(--avatar-text-${m().color}, var(--text-base))` } : undefined}>
                                {m().letter}
                              </span>
                            )}
                          </Show>
                          <Show when={projectName(group.root)}>{(name) => <span class="uebersicht-orch-chip-project">{name()}</span>}</Show>
                          <span class="uebersicht-orch-chip-title">{sessionTitle(group.root)}</span>
                          <span class="uebersicht-orch-count">{group.members.length}</span>
                        </button>
                      )
                    }}
                  </For>
                </div>
                <div class="odsv-segmented-lite" role="radiogroup" aria-label={ctx.t("orch.layout")}>
                  <For each={[...LAYOUTS]}>
                    {(kind) => (
                      <button type="button" role="radio" class="uebersicht-orch-seg" aria-checked={state().layout === kind} tabIndex={state().layout === kind ? 0 : -1} onClick={() => edit((draft) => void (draft.layout = kind as LayoutKind))}>
                        {ctx.t(`orch.layout.${kind}`)}
                      </button>
                    )}
                  </For>
                </div>
              </div>
              <Show when={hidden() > 0}>
                <p class="uebersicht-orch-hint">{ctx.t("orch.more", { count: hidden() })}</p>
              </Show>
              <Show
                when={ids().length > 0}
                fallback={
                  <div class="uebersicht-note uebersicht-orch-empty">
                    <span>{state().project !== "all" ? ctx.t("orch.project.none") : ctx.t("orch.empty")}</span>
                    <ui.Button size="small" onClick={() => void pick()}>{ctx.t("orch.empty.pin")}</ui.Button>
                  </div>
                }
              >
                <div
                  class="uebersicht-orch-area"
                  data-dragging={dragging() ? "" : undefined}
                  ref={(el) => (area = el)}
                >
                  <For each={ids()}>
                    {(id, index) => {
                      const r = () => rectOf(id)
                      return (
                        <div
                          class="uebersicht-orch-cell"
                          style={{
                            left: pct(r()?.x ?? 0),
                            top: pct(r()?.y ?? 0),
                            width: pct(r()?.w ?? 1),
                            height: pct(r()?.h ?? 1),
                          }}
                        >
                          <Tile
                            ctx={ctx}
                            data={data}
                            id={id}
                            index={index()}
                            dim={finishedSet().has(id)}
                            sub={subSet().has(id)}
                            focused={focusId() === id}
                            collapsed={collapsed().has(id)}
                            pinned={state().pins.includes(id)}
                            childRunning={childRunning(id)}
                            project={tileProject(id)}
                            runningGlobal={globalRunning().includes(id)}
                            onFocus={() => setFocusId(id)}
                            onPin={() => pin(id)}
                            onToggleCollapsed={() => setCollapsed((current) => (current.has(id) ? new Set([...current].filter((x) => x !== id)) : new Set([...current, id])))}
                            onOpen={() => (deps.openSession(id), dialog.close())}
                            onLayoutFocus={() => (setFocusId(id), edit((draft) => void (draft.layout = "focus")))}
                            registerEl={(el) => (el ? tiles.set(id, el) : tiles.delete(id))}
                          />
                        </div>
                      )
                    }}
                  </For>
                  <For each={layout().dividers}>
                    {(divider) => (
                      <div
                        class="uebersicht-orch-divider"
                        data-axis={divider.axis}
                        data-active={dragging() === String(divider.key) ? "" : undefined}
                        role="separator"
                        aria-orientation={divider.axis === "v" ? "vertical" : "horizontal"}
                        aria-label={ctx.t("orch.divider.label")}
                        title={ctx.t("orch.divider")}
                        tabIndex={0}
                        style={{
                          left: pct(divider.x),
                          top: pct(divider.y),
                          ...(divider.axis === "v" ? { height: pct(divider.length) } : { width: pct(divider.length) }),
                        }}
                        onPointerDown={(event) => startDrag(event, divider)}
                        onKeyDown={(event) => nudge(event, divider)}
                      />
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </div>
        </ui.Dialog>
      )
    })
  }
  return { open }
}
