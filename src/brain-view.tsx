// Brain-Block in der Seitenleiste (über „In Arbeit“): Routinen-Status, letzte Chats, „Neuer Chat“, Schnell-Eingabe, Archiv, Einstellungen.
// Mechanik wie week-bar.tsx: ein eigener DOM-Knoten, mit Solid `render()` gezeichnet; ein MutationObserver hängt ihn wieder ein, falls die
// App die Inbox neu aufbaut. Datenquellen: `ctx.client` (Sitzungen, Automationen) und der Hauptprozess (Vault-Pfad, brain-main.ts).
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { render } from "solid-js/web"
import type { Plugin } from "@opencode/plugin/gui"
import type { definition } from "./gui/definition.ts"
import { BRAIN_NODE_ATTR } from "./gui/brain-style.ts"
import { watchBrainRows } from "./gui/brain-hide.ts"
import { BrainConfig, type BrainSettingsWire } from "./brain-contract.ts"
import {
  CHAT_AGENT,
  chatIds,
  clampChats,
  formatNext,
  pickTarget,
  quickAction,
  routineRows,
  SAVE_PROMPT,
  selectChats,
  summarizeRoutines,
  type Automation,
  type BrainSession,
  type Chat,
} from "./brain-chat.ts"
import { throttle } from "./orchestra.ts"

type Ctx = Parameters<Plugin.Setup<typeof definition>>[0]
const SERVER = "sidecar"
const INBOX = "[data-slot=sidebar-inbox]"
const POLL_MS = 30_000
const EVENT_MS = 1_500
const PAGE = 200

export interface BrainView {
  /** Neuen Chat anlegen (mit Frage, sonst leer) und im Tab öffnen. */
  newChat(text?: string): Promise<void>
  openSettings(): void
  /** Einstellungen und Listen sofort neu laden (nach dem Speichern auf der Einstellungsseite). */
  reload(): void
  stop(): void
}

type SessionPage = { data: Array<BrainSession & { projectID?: string }> }

export function createBrainView(ctx: Ctx): BrainView {
  if (typeof document === "undefined") return { newChat: async () => {}, openSettings() {}, reload() {}, stop() {} }
  const store = ctx.stores.brain
  const [settings, setSettings] = createSignal<BrainSettingsWire | undefined>()
  const [sessions, setSessions] = createSignal<BrainSession[]>([])
  const [automations, setAutomations] = createSignal<Automation[]>([])
  const [running, setRunning] = createSignal<ReadonlySet<string>>(new Set())
  const [waiting, setWaiting] = createSignal<ReadonlySet<string>>(new Set())
  const [now, setNow] = createSignal(Date.now())
  let disposed = false

  const brain = () => ctx.main(BrainConfig)
  const vault = () => settings()?.vault ?? ""
  const limit = () => clampChats(store.value.chats)
  const enabled = () => store.value.show !== false

  const lite = (info: BrainSession & { projectID?: string }): BrainSession => ({
    id: info.id,
    parentID: info.parentID,
    agent: info.agent,
    title: info.title,
    outcome: info.outcome,
    time: info.time,
    location: { directory: info.location.directory },
  })

  // ── Daten laden ──
  const loadSettings = async () => {
    try {
      const value = await brain().read()
      if (!disposed) setSettings(value)
    } catch (error) {
      console.warn("[uebersicht] brain settings", error)
    }
  }
  const loadSessions = async () => {
    const dir = vault()
    if (!dir) return setSessions([])
    try {
      // Aktive und archivierte Wurzelsitzungen im Vault; der Chat-Agent wird danach gefiltert (der Server kennt keinen Agent-Filter).
      const [active, archived] = await Promise.all([
        ctx.client.session.list({ limit: PAGE, parentID: "null", archived: false, directory: dir }) as Promise<SessionPage>,
        ctx.client.session.list({ limit: PAGE, parentID: "null", archived: true, directory: dir }) as Promise<SessionPage>,
      ])
      if (disposed) return
      const all = new Map<string, BrainSession>()
      for (const info of [...active.data, ...archived.data]) all.set(info.id, lite(info))
      setSessions([...all.values()])
    } catch (error) {
      console.warn("[uebersicht] brain sessions", error)
    }
  }
  const loadAutomations = async () => {
    try {
      const list = (await ctx.client.experimental.automation.list()) as unknown as Automation[]
      if (!disposed) setAutomations(list)
    } catch (error) {
      console.warn("[uebersicht] brain routines", error)
    }
  }
  const loadActivity = async () => {
    try {
      const active = await ctx.client.session.active()
      const data = ctx.servers.get(SERVER)?.data
      const ids = new Set(Object.keys(active))
      const wait = new Set<string>()
      if (data) for (const id of [...data.session.permission.sessions(), ...data.session.form.sessions()]) wait.add(id)
      if (disposed) return
      setRunning(ids)
      setWaiting(wait)
    } catch {
      // Aktivität ist nur Zusatz: ohne sie bleibt der Status „ruhend“.
    }
  }
  const loadAll = async () => {
    if (disposed || document.hidden) return
    setNow(Date.now())
    await loadSettings()
    await Promise.all([loadSessions(), loadAutomations(), loadActivity()])
  }
  const throttled = throttle(() => void loadAll(), EVENT_MS)

  // ── Abgeleitete Werte ──
  const active = createMemo(() => selectChats(sessions(), { vault: vault(), archived: false, running: running(), waiting: waiting() }))
  const shown = createMemo(() => active().slice(0, limit()))
  const archivedChats = createMemo(() => selectChats(sessions(), { vault: vault(), archived: true }))
  const prefixes = () => settings()?.routinePrefixes ?? ["Brain:"]
  const summary = createMemo(() => summarizeRoutines(automations(), vault(), prefixes()))
  // Wartende Brain-Chats zählen im Titelleisten-Zähler mit (siehe gui.tsx): die Übersicht kennt sie, weil nichts sie ausblendet.
  const hiddenIds = createMemo(() => (enabled() ? chatIds(sessions(), vault()) : new Set<string>()))

  const hide = watchBrainRows()
  createEffect(() => hide.update(hiddenIds()))

  // ── Aktionen ──
  const fail = () => ctx.toast.show({ variant: "error", title: ctx.t("brain.error") })
  const open = (id: string) => {
    store.update((draft) => {
      draft.last = id
    })
    ctx.tabs.open({ server: SERVER, id }, { focus: true })
  }
  const create = async (title: string): Promise<string | undefined> => {
    const dir = vault()
    if (!dir) return void ctx.layout.settings("uebersicht")
    try {
      // Ohne Titel anlegen: OpenCode erzeugt nach der ersten Nachricht automatisch einen passenden Namen (Titel-Agent).
      // Bis dahin zeigt der Block den Platzhalter („Neuer Chat …“ bzw. den Anfang der Frage).
      const info = await ctx.client.session.create({ agent: CHAT_AGENT, location: { directory: dir }, ...(title ? { title } : {}) })
      void loadSessions()
      return info.id
    } catch (error) {
      console.warn("[uebersicht] brain create", error)
      fail()
      return undefined
    }
  }
  const send = async (sessionID: string, text: string): Promise<boolean> => {
    try {
      await ctx.client.session.prompt({ sessionID, text })
      return true
    } catch (error) {
      console.warn("[uebersicht] brain prompt", error)
      fail()
      return false
    }
  }
  const newChat = async (text?: string) => {
    const question = text?.trim() ?? ""
    // Titel nicht selbst setzen: Ein gesetzter Titel unterdrückt den automatisch erzeugten Namen.
    const id = await create("")
    if (!id) return
    if (question && !(await send(id, question))) return open(id)
    open(id)
  }
  const quick = async (text: string, forceNew: boolean) => {
    const target = pickTarget(active(), store.value.last || undefined)
    const action = quickAction(text, forceNew, target)
    if (action.kind === "none") return false
    if (action.kind === "new") await newChat(action.text)
    else if (await send(action.chatID, action.text)) open(action.chatID)
    return true
  }
  const setArchived = async (chat: Chat, archived: boolean) => {
    try {
      await ctx.client.session.update({ sessionID: chat.id, archived })
      ctx.toast.show({ variant: "success", title: ctx.t(archived ? "brain.archived" : "brain.restored"), description: chat.title || undefined })
      void loadSessions()
    } catch (error) {
      console.warn("[uebersicht] brain archive", error)
      fail()
    }
  }
  const rename = async (chat: Chat) => {
    const title = await ctx.dialogs.prompt({ title: ctx.t("brain.chat.rename.title"), value: chat.title, submit: ctx.t("brain.chat.rename.submit") })
    if (!title?.trim()) return
    try {
      await ctx.client.session.update({ sessionID: chat.id, title: title.trim() })
      void loadSessions()
    } catch {
      fail()
    }
  }
  /** Ergebnis ablegen lassen; archiviert wird erst auf Klick im Hinweis, nie automatisch. */
  const saveAndArchive = async (chat: Chat) => {
    if (!(await send(chat.id, SAVE_PROMPT))) return
    ctx.toast.show({
      variant: "default",
      title: ctx.t("brain.saving.title"),
      description: ctx.t("brain.saving.description"),
      persistent: true,
      actions: [{ label: ctx.t("brain.saving.archive"), run: () => void setArchived(chat, true) }],
    })
  }
  const openSettings = () => ctx.layout.settings("uebersicht")

  const relative = (time: number) => {
    const seconds = Math.round((time - Date.now()) / 1000)
    const format = new Intl.RelativeTimeFormat(ctx.locale.locale(), { numeric: "auto", style: "short" })
    const abs = Math.abs(seconds)
    if (abs < 45) return ctx.t("time.now")
    if (abs < 3600) return format.format(Math.round(seconds / 60), "minute")
    if (abs < 86400) return format.format(Math.round(seconds / 3600), "hour")
    if (abs < 86400 * 30) return format.format(Math.round(seconds / 86400), "day")
    return format.format(Math.round(seconds / (86400 * 30)), "month")
  }
  const statusLabel = (chat: Chat) => ctx.t(`brain.status.${chat.status}`)
  const dotStatus = (chat: Chat) => (chat.status === "done" ? "done" : chat.status)

  const Dot = (props: { chat: Chat }) => (
    <span class="uebersicht-ring" data-status={dotStatus(props.chat)} role="img" aria-label={statusLabel(props.chat)} />
  )

  // ── Dialoge ──
  const openRoutines = () => {
    ctx.dialogs.open((dialog) => {
      const ui = ctx.ui
      const rows = () => routineRows(automations(), vault(), prefixes())
      const when = (ms: number | undefined) => (ms === undefined ? "–" : formatNext(ms, Date.now(), ctx.locale.locale()))
      return (
        <ui.Dialog title={ctx.t("brain.routines.title")} description={ctx.t("brain.routines.description")} size="x-large" footer={<ui.Button variant="contrast" onClick={dialog.close}>{ctx.t("close")}</ui.Button>}>
          <Show when={rows().length > 0} fallback={<div class="uebersicht-brain-empty">{ctx.t("brain.routines.none")}</div>}>
            <table class="uebersicht-brain-table">
              <thead>
                <tr>
                  <th>{ctx.t("brain.routines.col.name")}</th>
                  <th>{ctx.t("brain.routines.col.schedule")}</th>
                  <th>{ctx.t("brain.routines.col.next")}</th>
                  <th>{ctx.t("brain.routines.col.last")}</th>
                  <th>{ctx.t("brain.routines.col.result")}</th>
                </tr>
              </thead>
              <tbody>
                <For each={rows()}>
                  {(row) => (
                    <tr>
                      <td>
                        {row.name}
                        <Show when={row.status !== "active"}> ({ctx.t(`brain.routines.status.${row.status}`)})</Show>
                      </td>
                      <td>{row.schedule}</td>
                      <td>{row.status === "active" ? when(row.next) : "–"}</td>
                      <td>{when(row.last)}</td>
                      <td data-health={row.health}>{ctx.t(`brain.routines.outcome.${row.outcome ?? "none"}`)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </Show>
        </ui.Dialog>
      )
    })
  }

  const openAllChats = () => {
    ctx.dialogs.open((dialog) => {
      const ui = ctx.ui
      const [tab, setTab] = createSignal<"active" | "archived">("active")
      const [query, setQuery] = createSignal("")
      const list = createMemo(() => selectChats(sessions(), { vault: vault(), archived: tab() === "archived", running: running(), waiting: waiting(), query: query() }))
      return (
        <ui.Dialog title={ctx.t("brain.chats.title")} description={ctx.t("brain.chats.description")} size="large" footer={<ui.Button variant="contrast" onClick={dialog.close}>{ctx.t("close")}</ui.Button>}>
          <div class="uebersicht-brain-tabs" role="group" aria-label={ctx.t("brain.chats.title")}>
            <button type="button" class="uebersicht-brain-tab" aria-pressed={tab() === "active"} onClick={() => setTab("active")}>{ctx.t("brain.chats.tab.active")}</button>
            <button type="button" class="uebersicht-brain-tab" aria-pressed={tab() === "archived"} onClick={() => setTab("archived")}>{ctx.t("brain.chats.tab.archived")}</button>
          </div>
          <ui.TextInput label={ctx.t("brain.chats.search")} placeholder={ctx.t("brain.chats.search")} type="search" value={query()} onInput={setQuery} />
          <ul class="uebersicht-brain-list" style={{ "margin-top": "8px" }}>
            <For each={list()} fallback={<li class="uebersicht-brain-empty">{ctx.t("brain.chats.none")}</li>}>
              {(chat) => (
                <li class="uebersicht-brain-item">
                  <Show when={!chat.archived}>
                    <Dot chat={chat} />
                  </Show>
                  <button type="button" class="uebersicht-brain-item-main" onClick={() => (open(chat.id), dialog.close())}>
                    <span>{chat.title || ctx.t("brain.chat.untitled")}</span>
                    <small>{relative(chat.time)}{chat.archived ? ` · ${ctx.t("brain.chats.tab.archived")}` : ` · ${statusLabel(chat)}`}</small>
                  </button>
                  <Show
                    when={chat.archived}
                    fallback={<ui.Button variant="ghost" onClick={() => void setArchived(chat, true)}>{ctx.t("brain.chat.archive")}</ui.Button>}
                  >
                    <ui.Button variant="neutral" onClick={() => void setArchived(chat, false)}>{ctx.t("brain.chat.restore")}</ui.Button>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </ui.Dialog>
      )
    })
  }

  // ── Block ──
  const host = document.createElement("div")
  host.setAttribute(BRAIN_NODE_ATTR, "")
  const [draft, setDraft] = createSignal("")

  const routineLine = () => {
    const s = summary()
    if (s.total === 0) return ctx.t("brain.routines.none")
    const parts = [s.next !== undefined ? ctx.t("brain.routines.line", { active: s.active, next: formatNext(s.next, now(), ctx.locale.locale()) }) : ctx.t("brain.routines.line.none", { active: s.active })]
    if (s.errors.length) parts.push(ctx.plural("brain.routines.errors", s.errors.length))
    else if (s.warnings.length) parts.push(ctx.plural("brain.routines.warnings", s.warnings.length))
    return parts.join(" · ")
  }

  const Block = () => {
    const ui = ctx.ui
    const menu = (chat: Chat) => [
      { label: ctx.t("brain.chat.rename"), icon: "pencil-line" as const, onSelect: () => void rename(chat) },
      { label: ctx.t("brain.chat.save"), icon: "check" as const, onSelect: () => void saveAndArchive(chat) },
      { label: ctx.t("brain.chat.archive"), icon: "archive" as const, onSelect: () => void setArchived(chat, true) },
    ]
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.isComposing) return
      event.preventDefault()
      const text = draft()
      void quick(text, event.metaKey || event.ctrlKey).then((sent) => sent && setDraft(""))
    }
    return (
      <div class="uebersicht-brain" role="region" aria-label={ctx.t("brain.title")}>
        <div class="uebersicht-brain-head">
          <span class="uebersicht-brain-title">{ctx.t("brain.title")}</span>
          <ui.Tooltip value={ctx.t("brain.settings")}>
            <button type="button" class="uebersicht-brain-btn" aria-label={ctx.t("brain.settings")} onClick={openSettings}>
              <ui.Icon name="settings-gear" size="small" />
            </button>
          </ui.Tooltip>
        </div>
        <Show
          when={settings()?.configured}
          fallback={
            <>
              <button type="button" class="uebersicht-brain-setup" onClick={openSettings}>
                <ui.Icon name="settings-gear" size="small" />
                <span class="uebersicht-brain-text">{ctx.t("brain.setup")}</span>
              </button>
              <div class="uebersicht-brain-hint">{ctx.t("brain.setup.hint")}</div>
            </>
          }
        >
          <button type="button" class="uebersicht-brain-routines" data-health={summary().health} onClick={openRoutines} title={routineLine()}>
            <span class="uebersicht-ring" data-status={summary().health === "error" ? "failed" : summary().health === "warn" ? "waiting" : "done"} role="img" aria-label={summary().health} />
            <span class="uebersicht-brain-text">{routineLine()}</span>
          </button>
          <For each={shown()} fallback={<div class="uebersicht-brain-empty">{ctx.t("brain.chats.empty")}</div>}>
            {(chat) => (
              <div class="uebersicht-brain-row-wrap">
                <button type="button" class="uebersicht-brain-row" aria-current={store.value.last === chat.id} title={`${chat.title || ctx.t("brain.chat.untitled")} · ${statusLabel(chat)}`} onClick={() => open(chat.id)}>
                  <Dot chat={chat} />
                  <span class="uebersicht-brain-text">{chat.title || ctx.t("brain.chat.untitled")}</span>
                  <Show when={chat.status !== "idle"}>
                    <span class="uebersicht-brain-state">{statusLabel(chat)}</span>
                  </Show>
                  <span class="uebersicht-brain-time">{relative(chat.time)}</span>
                </button>
                <ui.Menu label={ctx.t("brain.chat.menu")} items={menu(chat)} />
              </div>
            )}
          </For>
          <div class="uebersicht-brain-foot">
            <button type="button" class="uebersicht-brain-link" onClick={() => void newChat()}>
              <ui.Icon name="plus" size="small" />
              <span class="uebersicht-brain-text">{ctx.t("brain.new")}</span>
            </button>
            <button type="button" class="uebersicht-brain-link uebersicht-brain-more" onClick={openAllChats}>
              <span class="uebersicht-brain-text">{ctx.t("brain.chats.all")}</span>
            </button>
          </div>
          <div class="uebersicht-brain-input">
            <input type="text" aria-label={ctx.t("brain.input")} placeholder={ctx.t("brain.input")} value={draft()} onInput={(event) => setDraft(event.currentTarget.value)} onKeyDown={onKey} />
            <ui.Icon name="enter" size="small" />
          </div>
          <div class="uebersicht-brain-hint">{ctx.t("brain.input.hint")}</div>
        </Show>
      </div>
    )
  }

  const dispose = render(() => {
    createEffect(() => (enabled() ? host.removeAttribute("hidden") : host.setAttribute("hidden", "")))
    // Erst zeichnen, wenn die Einstellungen geladen sind: kein Aufblitzen von „einrichten“, und setup() zeichnet nichts vorab.
    return <Show when={enabled() && settings() !== undefined}><Block /></Show>
  }, host)

  // ── Einhängen: letztes Kind der Inbox; bei Umbau durch die App erneut ──
  const attach = () => {
    const inbox = document.querySelector(INBOX)
    if (!inbox) return
    if (host.parentElement !== inbox || inbox.lastElementChild !== host) inbox.appendChild(host)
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

  // ── Aktualisieren: Ereignisse der App (gedrosselt) plus Abfrage ──
  const data = () => ctx.servers.get(SERVER)?.data
  const events = ["session.created", "session.deleted", "session.archived", "session.unarchived", "session.renamed", "session.status", "session.execution.started", "session.execution.succeeded", "session.execution.failed", "session.execution.interrupted", "session.viewed", "permission.asked", "permission.replied", "form.created", "form.replied", "form.cancelled"] as const
  const subscribe = () => {
    const d = data()
    if (!d) return () => undefined
    const offs = events.map((type) => d.on(type, () => !document.hidden && throttled()))
    return () => offs.forEach((off) => off())
  }
  let unsubscribe = subscribe()
  let subscribedTo = data()
  const timer = setInterval(() => {
    if (document.hidden) return
    if (data() !== subscribedTo) {
      unsubscribe()
      subscribedTo = data()
      unsubscribe = subscribe()
    }
    void loadAll()
  }, POLL_MS)
  const onVisible = () => !document.hidden && void loadAll()
  document.addEventListener("visibilitychange", onVisible)
  void loadAll()

  return {
    newChat,
    openSettings,
    reload: () => void loadAll(),
    stop() {
      disposed = true
      observer.disconnect()
      clearInterval(timer)
      throttled.cancel()
      unsubscribe()
      document.removeEventListener("visibilitychange", onVisible)
      hide.stop()
      dispose()
      host.remove()
    },
  }
}
