import { createEffect, createMemo, createSignal, For, Index, Match, Show, Switch, onCleanup } from "solid-js"
import { Command, createKeyed, Plugin, SettingsPage, Style, Theme, TitlebarItem } from "@opencode/plugin/gui"
import { loadOverview } from "./data.ts"
import { createVcsCache } from "./vcs.ts"
import { definition } from "./gui/definition.ts"
import { inboxCss } from "./gui/inbox-style.ts"
import { watchInbox } from "./gui/inbox-current.ts"
import { watchHomeProjects } from "./gui/home-children.ts"
import { sectionKey, watchSidebarGroups } from "./gui/sidebar-groups.ts"
import { createSubagentsView } from "./gui/sidebar-subagents.tsx"
import { sessionIdOf, uniqueNames, type ProjectLookup } from "./sidebar-groups.ts"
import type { Source } from "./gui/sidebar-groups.ts"
import { toggleNav, watchNavMenu } from "./gui/nav-menu.ts"
import { odsvScopedCss } from "./vendor/odsv/odsv-scoped.css.ts"
import { createUsagePage } from "./usage-page.tsx"
import { createOrchestraPage } from "./orchestra-page.tsx"
import { createWeekBar } from "./week-bar.tsx"
import { setupMain } from "./litellm-main.ts"
import { setupPaths } from "./paths-main.ts"
import { setupBrain } from "./brain-main.ts"
import { createBrainView } from "./brain-view.tsx"
import { BrainSettings } from "./brain-settings.tsx"
import { brainCss } from "./gui/brain-style.ts"
import { Paths } from "./paths-contract.ts"
import { createSessionIndex } from "./sidebar-index.ts"
import { createRunsView } from "./gui/sidebar-runs.tsx"
import { css, homeStatusCss } from "./gui/style.ts"
import odsv from "./gui/themes/odsv.json"
import { odsvCss } from "./gui/themes/odsv-style.ts"
import {
  addSection,
  assignProject,
  cleanName,
  deleteSection,
  dropIndex,
  groupSections,
  moveProject,
  moveSection,
  moveSectionTo,
  renameSection,
  toggleCollapsed,
  UNSORTED,
  type SectionsState,
  type SectionView,
} from "./sections.ts"
import { tildePath, type Entry, type Group, type Overview, type Status } from "./status.ts"

const SERVER = "sidecar"
const DEBOUNCE_MS = 300
const POLL_MS = 30_000
/** Erinnerung, wenn eine Sitzung so lange unbeantwortet wartet (die App meldet den Beginn selbst). */
const REMIND_MS = 2 * 60_000
const COUNT_ICONS = ["n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8", "n9"] as const

type State = { phase: "loading" } | { phase: "error" } | { phase: "ready"; overview: Overview }

export default Plugin.define({
  ...definition,
  // Hauptprozess: ruft den echten Verbrauch aus LiteLLM ab (Schlüssel und Dateizugriff nur dort). Das Fenster bekommt nur Zahlen.
  main(ctx) {
    setupMain(ctx)
    setupPaths(ctx)
    setupBrain(ctx)
  },
  setup(ctx) {
    // Zuerst: Mehrere Beiträge unten lesen state() sofort (die App wertet Style-Funktionen beim Hinzufügen aus).
    const [state, setState] = createSignal<State>({ phase: "loading" })
    // Wird weiter unten gesetzt; die Ereignis-Abos davor dürfen es lesen (zur Laufzeit gesetzt, nie vorab ausgewertet).
    let subagentsRef: { notify(type: string): void } | undefined
    ctx.add(Style, css)
    ctx.add(Style, () => inboxCss(ctx.t("inbox.current"), ctx.t("nav.search")))
    // ODSV-Theme (Einstellungen › Darstellung › Theme) und Feinschliff, der nur bei aktivem Theme greift.
    ctx.add(Theme, odsv)
    ctx.add(Style, odsvCss)
    // ODSV-Komponenten (Diagramme, Kennzahlen, Tabellen) nur innerhalb von .odsv-scope (Token-Seite).
    ctx.add(Style, odsvScopedCss)
    ctx.add(Style, brainCss)
    const stopInbox = watchInbox()
    // Startseite der App: Unterprojekte und Hilfsläufe aus der Projektliste ausblenden (fragil, hängt an App-Interna).
    const home = watchHomeProjects()
    ctx.add(Style, () => {
      // Der Beobachter bekommt Namen und Schalter, sobald sich Übersicht, Sprache oder Schalter ändern.
      const current = state()
      home.update(new Set(current.phase === "ready" ? current.overview.hideable : []), !ctx.stores.tree.value.showChildren, {
        before: "",
        after: ctx.t("tree.hidden.suffix"),
      })
      return undefined
    })
    // Seitenleiste (Inbox): Sitzungen nach Projekt gruppieren, Läufe unter dem Hauptprojekt. Zeile → Sitzung über `data-focus-key`,
    // Sitzung → Projekt aus dem App-Speicher, Projekt → Hauptprojekt aus dem Baum der Übersicht. Ändert sich der Baum, ordnet der
    // Beobachter neu. Ohne Baum (Übersicht noch nicht geladen) bleibt alles wie in der App.
    // Sitzungsindex: Die Inbox der App füllt ihre Zeilen aus einer eigenen Abfrage, nicht aus dem App-Speicher; `data.session.get`
    // ist für viele Zeilen leer. Der Index lädt die Wurzelsitzungen selbst und fehlende Einzelsitzungen nach (gecacht).
    const [indexVersion, setIndexVersion] = createSignal(0)
    const sessionIndex = createSessionIndex({
      fetchRoots: async () => {
        const page = await ctx.client.session.list({ limit: 200, archived: false, parentID: "null" })
        return page.data.map((info) => ({ id: info.id, projectID: info.projectID, parentID: info.parentID }))
      },
      fetchOne: async (id) => {
        const info = await ctx.client.session.get({ sessionID: id }).catch(() => undefined)
        return info ? { id: info.id, projectID: info.projectID, parentID: info.parentID } : undefined
      },
      now: () => Date.now(),
    })
    const sidebarSource = (): Source => {
      const current = state()
      const info = current.phase === "ready" ? current.overview.tree : {}
      indexVersion() // Änderungen des Index lösen eine Neuberechnung aus
      const data = ctx.servers.get(SERVER)?.data
      const lookup: ProjectLookup = {
        projectOf: (sessionID) => data?.session.get(sessionID)?.projectID ?? sessionIndex.get(sessionID)?.projectID,
        mainOf: (projectID) => info[projectID]?.main ?? projectID,
        isChild: (projectID) => info[projectID]?.child === true,
        isHelper: (projectID) => info[projectID]?.helper === true,
        nameOf: (projectID) => info[projectID]?.name,
      }
      const names = uniqueNames(Object.entries(info).filter(([, item]) => !item.helper).map(([id, item]) => ({ id, name: item.name })))
      const groups = ctx.stores.tree.value.sidebarGroups !== false && Object.keys(info).length > 0
      // „order“ genügt, wenn nur die Subagenten-Knoten Platz unter ihren Zeilen brauchen; „off“, wenn beides aus ist.
      const mode: Source["mode"] = groups ? "groups" : ctx.stores.tree.value.sidebarSubagents !== false ? "order" : "off"
      const flat = ctx.stores.tree.value.showChildren
      return { lookup, options: { flat, collapseRuns: !flat, runsOpen: new Set(ctx.stores.tree.value.runsOpen), helperName: ctx.t("tree.helpers"), byName: names }, mode }
    }
    // Subagenten unter ihrer Haupt-Sitzung: eigene Knoten außerhalb des Zeilencontainers (siehe gui/sidebar-subagents.tsx).
    // Der Zeilencontainer wird dafür per CSS aufgelöst (display: contents, inbox-style.ts). Läufe: ein Aufklapper je Gruppe.
    const subagents = createSubagentsView(ctx, { open: (id) => ctx.tabs.open({ server: SERVER, id }, { focus: true }) })
    subagentsRef = subagents
    const runs = createRunsView(ctx)
    const sidebar = watchSidebarGroups(
      { lookup: { projectOf: () => undefined, mainOf: (id) => id, isHelper: () => false, nameOf: () => undefined }, options: {}, mode: "off" },
      {
        after: (blocks) => {
          runs.sync(blocks, sectionKey)
          subagents.sync()
          // Fehlende Sitzungen in den Index holen (einmal je neue Zeile); danach neu ordnen.
          const ids = [...document.querySelectorAll("[data-slot=sidebar-inbox-item]")].map((row) => sessionIdOf(row.getAttribute("data-focus-key"))).filter((id): id is string => !!id)
          void sessionIndex.ensure(ids).then((changed) => changed && setIndexVersion((value) => value + 1))
        },
      },
    )
    ctx.add(Style, () => {
      // Läuft bei jeder Änderung von Übersicht, Sprache, Schaltern oder Index (die App wertet Style-Funktionen reaktiv aus).
      sidebar.update(sidebarSource())
      return undefined
    })
    const stopNav = watchNavMenu()

    ctx.add(Style, () => {
      const current = state()
      if (current.phase !== "ready") return undefined
      return homeStatusCss(current.overview.active) || undefined
    })
    const waitingCount = () => {
      const current = state()
      return current.phase === "ready" ? current.overview.waitingCount : 0
    }

    // Wartet seit: Sitzungs-Id → erster Zeitpunkt, an dem sie als wartend gesehen wurde.
    const since = new Map<string, number>()
    const reminded = new Set<string>()
    const remind = (overview: Overview) => {
      const now = Date.now()
      const current = new Set(overview.waiting.map((entry) => entry.id))
      for (const id of [...since.keys()]) if (!current.has(id)) (since.delete(id), reminded.delete(id))
      for (const entry of overview.waiting) {
        const start = since.get(entry.id) ?? now
        since.set(entry.id, start)
        if (reminded.has(entry.id) || now - start < REMIND_MS) continue
        reminded.add(entry.id)
        const project = overview.groups.find((group) => group.projectID === entry.projectID)?.name
        void ctx.attention.notify({
          title: ctx.t("notify.title"),
          message: [entry.title || ctx.t("untitled"), project].filter(Boolean).join(" · "),
          session: { server: SERVER, id: entry.id },
          // Gleiche Id in allen Fenstern → nur eine Meldung je Wartephase.
          id: `uebersicht:${entry.id}:${start}`,
        })
      }
    }

    // Lädt neu; verwirft veraltete Antworten.
    let generation = 0
    const refresh = async () => {
      const mine = ++generation
      try {
        const data = ctx.servers.get(SERVER)?.data
        // Die App synchronisiert offene Freigaben/Rückfragen bereits; sie dienen als zusätzliche Kandidaten.
        const known = data ? [...new Set([...data.session.permission.sessions(), ...data.session.form.sessions()])] : []
        // Echte Pfade der Projekte (Symlink-Aliase): einmal je Laden, der Hauptprozess löst sie auf (nur Pfade, nichts Geheimes). Fehler: ohne Zusammenführen.
        const projectPaths = await ctx.client.project.list().then((list) => list.map((project) => project.canonical)).catch(() => [] as string[])
        const realPaths = projectPaths.length ? await ctx.main(Paths).resolve(projectPaths).catch(() => ({}) as Record<string, string>) : {}
        const overview = await loadOverview(ctx.client, known, { flat: ctx.stores.tree.value.showChildren, helperName: ctx.t("tree.helpers"), realPaths })
        if (mine === generation) {
          setState({ phase: "ready", overview })
          remind(overview)
        }
      } catch (error) {
        console.warn("[uebersicht] load failed", error)
        if (mine !== generation) return
        // Eine bereits geladene Übersicht bleibt bei kurzen Fehlern stehen.
        setState((current) => (current.phase === "ready" ? current : { phase: "error" }))
      }
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void refresh(), DEBOUNCE_MS)
    }

    createKeyed(
      () => ctx.servers.get(SERVER)?.data,
      (data) => {
        const events = [
          "permission.asked",
          "permission.replied",
          "form.created",
          "form.replied",
          "form.cancelled",
          "session.status",
          "session.execution.started",
          "session.execution.succeeded",
          "session.execution.failed",
          "session.execution.interrupted",
          "session.idle",
          "session.viewed",
          "session.created",
          "session.deleted",
          "session.archived",
          "session.unarchived",
          "session.renamed",
          "session.inbox.enqueued",
          "session.inbox.delivered",
          "session.inbox.cancelled",
          "session.inbox.delivery.changed",
        ] as const
        // Dieselben Ereignisse treiben die Übersicht und die Subagenten-Liste der Seitenleiste (gedrosselt, je Ziel).
        for (const type of events)
          onCleanup(
            data.on(type, () => {
              schedule()
              subagentsRef?.notify(type)
            }),
          )
        schedule()
      },
    )

    const poll = setInterval(() => void refresh(), POLL_MS)
    void refresh()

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

    const statusLabel = (status: Status) => ctx.t(`status.${status}`)

    const SessionRow = (props: { entry: Entry; onOpen: (id: string) => void; project?: string; main?: string }) => (
      <button type="button" class="uebersicht-row" onClick={() => props.onOpen(props.entry.id)}>
        <span class="uebersicht-dot" data-status={props.entry.status} role="img" aria-label={statusLabel(props.entry.status)} />
        <span class="uebersicht-title">{props.entry.title || ctx.t("untitled")}</span>
        <Show when={props.project}>{(name) => <span class="uebersicht-sub">{name()}</span>}</Show>
        <Show when={props.main}>{(main) => <span class="uebersicht-sub" title={ctx.t("tree.in", { main: main() })}>{ctx.t("tree.in", { main: main() })}</span>}</Show>
        <Show when={props.entry.via}>
          <span class="uebersicht-sub">{ctx.t("via")}</span>
        </Show>
        <span class="uebersicht-time">{relative(props.entry.time)}</span>
      </button>
    )

    // ── Git-Infos je Projektordner (Cache 60 s, höchstens 4 Abfragen gleichzeitig) ──
    const [vcsVersion, setVcsVersion] = createSignal(0)
    const vcs = createVcsCache(
      async (directory: string) => {
        const location = { directory }
        const info = await ctx.client.vcs.get({ location })
        const branch = info.data.branch.current
        const git = Boolean(info.data.provider || branch)
        let changed: number | undefined
        if (git) changed = await ctx.client.vcs.status({ location }).then((result) => result.data.length, () => undefined)
        return { git, branch, changed }
      },
      { onChange: () => setVcsVersion((version) => version + 1) },
    )
    const loadVcs = (overview: Overview) => vcs.request(overview.groups.flatMap((group) => (group.directory ? [group.directory] : [])))

    // ── Drag & Drop (natives HTML5) ──────────────────────────────
    type Drag = { kind: "project"; id: string } | { kind: "section"; id: string }
    type Over =
      | { kind: "card"; section: string; project: string; after: boolean; axis: "x" | "y" }
      | { kind: "zone"; section: string }
      | { kind: "section"; id: string; after: boolean }
    // `dragRef` gilt sofort (Ereignisse), das Signal nur für die Darstellung (nach dem Start, damit der Drag nicht abbricht).
    let dragRef: Drag | undefined
    const [drag, setDrag] = createSignal<Drag>()
    const [over, setOver] = createSignal<Over>()
    const endDrag = () => {
      dragRef = undefined
      setDrag(undefined)
      setOver(undefined)
    }
    const showOver = (next: Over | undefined) =>
      setOver((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next))
    const startDrag = (event: DragEvent, item: Drag, image: Element | null | undefined) => {
      if (!event.dataTransfer) return
      // Ohne setData startet der Drag in manchen Fällen nicht.
      event.dataTransfer.setData("text/plain", item.id)
      event.dataTransfer.effectAllowed = "move"
      if (image instanceof HTMLElement) event.dataTransfer.setDragImage(image, 16, 16)
      dragRef = item
      setTimeout(() => {
        if (dragRef === item) setDrag(item)
      }, 0)
    }
    // Die Quelle kann beim Verschieben aus dem Dokument fallen; `dragend` am Dokument räumt trotzdem auf.
    if (typeof document !== "undefined") document.addEventListener("dragend", endDrag, true)

    // ── Abschnitte ────────────────────────────────────────────────
    const store = ctx.stores.sections
    const treeStore = ctx.stores.tree
    const newID = () =>
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

    /** Mutiert den gespeicherten Zustand; `update` verlangt eine Funktion ohne Rückgabewert. */
    const edit = (mutate: (draft: SectionsState) => void) =>
      store.update((draft) => {
        mutate(draft)
      })

    /** Fragt einen Namen ab. Leere und rein aus Leerraum bestehende Namen werden abgelehnt (Hinweis, kein Abschnitt). */
    const askName = async (title: string, submit: string, value?: string) => {
      const raw = await ctx.dialogs.prompt({ title, submit, value, placeholder: ctx.t("section.new.placeholder") })
      if (raw === undefined) return undefined
      const name = cleanName(raw)
      if (!name) ctx.toast.show({ title: ctx.t("section.name.invalid"), variant: "error" })
      return name
    }

    /** Legt einen Abschnitt an und ordnet optional ein Projekt zu. */
    const createSection = async (projectID?: string) => {
      const name = await askName(ctx.t("section.new.title"), ctx.t("section.new.submit"))
      if (!name) return false
      const id = newID()
      edit((draft) => {
        addSection(draft, id, name)
        if (projectID) assignProject(draft, projectID, id)
      })
      return true
    }

    const renameSectionDialog = async (view: SectionView) => {
      const name = await askName(ctx.t("section.rename.title"), ctx.t("section.rename.submit"), view.name)
      if (name) edit((draft) => renameSection(draft, view.id, name))
    }

    const removeSection = async (view: SectionView) => {
      if (view.projects > 0) {
        const ok = await ctx.dialogs.confirm({
          title: ctx.t("section.delete.title", { name: view.name }),
          description: ctx.t("section.delete.description"),
          confirm: ctx.t("section.delete"),
          danger: true,
        })
        if (!ok) return
      }
      edit((draft) => deleteSection(draft, view.id))
    }

    const GroupCard = (props: { group: Group; view: SectionView; onOpen: (id: string) => void }) => {
      const ui = ctx.ui
      const assigned = () => store.value.assign[props.group.projectID]
      // Aufgeklappt: von der Nutzerin je Hauptprojekt gemerkt; „Hilfsläufe“ eingeklappt, bis sie aufgeklappt wird.
      const childrenOpen = () => (props.group.helper ? treeStore.value.helpersOpen : treeStore.value.open.includes(props.group.projectID))
      const toggleOpen = (draft: { helpersOpen: boolean; open: string[] }) => {
        if (props.group.helper) draft.helpersOpen = !draft.helpersOpen
        else draft.open = draft.open.includes(props.group.projectID) ? draft.open.filter((id) => id !== props.group.projectID) : [...draft.open, props.group.projectID]
      }
      const menu = () => {
        const sections = store.value.sections
        const current = sections.some((section) => section.id === assigned()) ? assigned() : undefined
        return [
          {
            type: "group" as const,
            label: ctx.t("project.move"),
            items: [
              ...sections.map((section) => ({
                label: section.name,
                icon: section.id === current ? ("check" as const) : undefined,
                onSelect: () => edit((draft) => assignProject(draft, props.group.projectID, section.id)),
              })),
              { label: ctx.t("project.new"), icon: "plus" as const, onSelect: () => void createSection(props.group.projectID) },
            ],
          },
          { type: "separator" as const },
          {
            label: ctx.t("project.remove"),
            disabled: current === undefined,
            onSelect: () => edit((draft) => assignProject(draft, props.group.projectID, undefined)),
          },
        ]
      }

      const repo = () => {
        vcsVersion()
        const directory = props.group.directory
        const entry = directory ? vcs.peek(directory) : undefined
        if (!entry || entry.state === "loading") return { text: "…" }
        if (entry.state === "error") return { text: "–" }
        const { git, branch, changed } = entry.value
        if (!git) return { text: ctx.t("detail.nogit") }
        return { text: branch ?? "–", changed: changed && changed > 0 ? ctx.plural("detail.changed", changed) : undefined }
      }

      const place = (event: DragEvent) => {
        const element = event.currentTarget as HTMLElement
        const rect = element.getBoundingClientRect()
        // Eine Karte, die fast die ganze Breite füllt, liegt in einer einzigen Spalte: dann zählt oben/unten.
        const vertical = element.parentElement ? element.offsetWidth > element.parentElement.clientWidth * 0.7 : false
        return {
          axis: vertical ? ("y" as const) : ("x" as const),
          after: vertical ? event.clientY > rect.top + rect.height / 2 : event.clientX > rect.left + rect.width / 2,
        }
      }
      const self = () => dragRef?.kind === "project" && dragRef.id === props.group.projectID
      const mark = () => {
        const current = over()
        return current?.kind === "card" && current.project === props.group.projectID ? current : undefined
      }

      return (
        <section
          class="uebersicht-card"
          data-dragging={drag()?.kind === "project" && drag()!.id === props.group.projectID ? "" : undefined}
          data-drop={mark() ? (mark()!.after ? "after" : "before") : undefined}
          data-axis={mark()?.axis}
          onDragOver={(event) => {
            if (dragRef?.kind !== "project") return
            event.preventDefault() // sonst kein Drop
            event.stopPropagation()
            if (event.dataTransfer) event.dataTransfer.dropEffect = "move"
            if (self()) return showOver(undefined)
            const where = place(event)
            showOver({ kind: "card", section: props.view.id, project: props.group.projectID, ...where })
          }}
          onDrop={(event) => {
            const item = dragRef
            if (item?.kind !== "project") return
            event.preventDefault()
            event.stopPropagation()
            const where = place(event)
            endDrag()
            if (item.id === props.group.projectID) return
            const ids = props.view.groups.map((group) => group.projectID)
            const index = dropIndex(ids, item.id, props.group.projectID, where.after)
            edit((draft) => moveProject(draft, item.id, props.view.id, index, ids))
          }}
        >
          <div
            class="uebersicht-card-head"
            draggable={!props.group.helper}
            title={props.group.helper ? undefined : ctx.t("project.drag")}
            onDragStart={(event) =>
              startDrag(event, { kind: "project", id: props.group.projectID }, event.currentTarget.parentElement)
            }
          >
            <span class="uebersicht-avatar" style={props.group.color ? { background: `var(--avatar-background-${props.group.color}, var(--surface-raised-base))`, color: `var(--avatar-text-${props.group.color}, var(--text-base))` } : undefined}>
              {props.group.letter}
            </span>
            <span class="uebersicht-head-name" title={props.group.name}>{props.group.name}</span>
            <span class="uebersicht-chips">
              <Show when={props.group.waiting > 0}>
                <span class="uebersicht-chip" data-kind="waiting" title={ctx.plural("waiting", props.group.waiting)}>
                  <span class="uebersicht-dot" data-status="waiting" />
                  {ctx.t("chip.waiting")} {props.group.waiting}
                </span>
              </Show>
              <Show when={props.group.running > 0}>
                <span class="uebersicht-chip" data-kind="running" title={statusLabel("running")}>
                  <span class="uebersicht-dot" data-status="running" />
                  {ctx.t("chip.running")} {props.group.running}
                </span>
              </Show>
              <Show when={props.group.unread > 0}>
                <span class="uebersicht-chip" data-kind="unread" title={statusLabel("unread")}>
                  <span class="uebersicht-dot" data-status="unread" />
                  {ctx.t("chip.unread")} {props.group.unread}
                </span>
              </Show>
            </span>
            <Show when={!props.group.helper}>
              <span class="uebersicht-menu">
                <ui.Menu label={ctx.t("project.menu")} items={menu()} />
              </span>
            </Show>
          </div>
          <Show when={!props.group.helper}>
          <div class="uebersicht-details">
            <Show when={props.group.directory}>
              {(directory) => (
                <div class="uebersicht-detail" title={directory()}>
                  <ui.Icon name="folder" size="small" />
                  <span>{tildePath(directory())}</span>
                </div>
              )}
            </Show>
            <div class="uebersicht-detail" title={ctx.t("detail.repo")}>
              <ui.Icon name="branch" size="small" />
              <span>{repo().text}</span>
              <Show when={repo().changed}>{(changed) => <span class="uebersicht-detail-extra">{changed()}</span>}</Show>
            </div>
            <div class="uebersicht-detail" title={ctx.t("detail.last")}>
              <ui.Icon name="outline-rotate-clockwise" size="small" />
              <span>{relative(props.group.activeAt)}</span>
              <span class="uebersicht-detail-extra">{ctx.plural("detail.sessions", props.group.total)}</span>
            </div>
          </div>
          </Show>
          <div class="uebersicht-rows">
            <For each={props.group.shown}>{(entry) => <SessionRow entry={entry} onOpen={props.onOpen} />}</For>
            <Show when={props.group.more > 0}>
              <div class="uebersicht-more">{ctx.plural("more", props.group.more)}</div>
            </Show>
          </div>
          <Show when={props.group.children.length > 0}>
            <div class="uebersicht-children">
              <button
                type="button"
                class="uebersicht-children-toggle"
                aria-expanded={childrenOpen()}
                onClick={() => treeStore.update((draft) => void toggleOpen(draft))}
              >
                <ui.Icon name={childrenOpen() ? "chevron-down" : "chevron-right"} size="small" />
                <span>{ctx.plural(props.group.helper ? "tree.helper.count" : "tree.children", props.group.children.length)}</span>
                <Show when={props.group.childWaiting > 0}>
                  <span class="uebersicht-chip" data-kind="waiting" title={ctx.t("tree.in.children")}>
                    <span class="uebersicht-dot" data-status="waiting" />
                    {ctx.t("chip.waiting")} {props.group.childWaiting}
                  </span>
                </Show>
                <Show when={props.group.childRunning > 0}>
                  <span class="uebersicht-chip" data-kind="running" title={ctx.t("tree.in.children")}>
                    <span class="uebersicht-dot" data-status="running" />
                    {ctx.t("chip.running")} {props.group.childRunning}
                  </span>
                </Show>
                <Show when={props.group.childUnread > 0}>
                  <span class="uebersicht-chip" data-kind="unread" title={ctx.t("tree.in.children")}>
                    <span class="uebersicht-dot" data-status="unread" />
                    {ctx.t("chip.unread")} {props.group.childUnread}
                  </span>
                </Show>
              </button>
              <Show when={childrenOpen()}>
                <For each={props.group.children}>
                  {(child) => (
                    <button type="button" class="uebersicht-child" disabled={!child.latest} onClick={() => child.latest && props.onOpen(child.latest)} title={child.name}>
                      <span class="uebersicht-dot" data-status={child.status} role="img" aria-label={statusLabel(child.status)} />
                      <span class="uebersicht-title">{child.name}</span>
                      <span class="uebersicht-sub">{ctx.plural("detail.sessions", child.total)}</span>
                      <span class="uebersicht-time">{relative(child.activeAt)}</span>
                    </button>
                  )}
                </For>
              </Show>
            </div>
          </Show>
        </section>
      )
    }

    /** Leere Ansicht für die virtuelle Karte „Hilfsläufe“ (keine Abschnitts-Zuordnung, kein Ziehen). */
    const helperView: SectionView = { id: "__helpers", name: "", collapsed: false, unsorted: true, heading: false, groups: [], projects: 0, waiting: 0 }

    const SectionBlock = (props: { view: SectionView; onOpen: (id: string) => void }) => {
      const ui = ctx.ui
      const index = () => store.value.sections.findIndex((section) => section.id === props.view.id)
      const menu = () => [
        { label: ctx.t("section.rename"), onSelect: () => void renameSectionDialog(props.view) },
        { label: ctx.t("section.up"), disabled: index() <= 0, onSelect: () => edit((draft) => moveSection(draft, props.view.id, -1)) },
        {
          label: ctx.t("section.down"),
          disabled: index() < 0 || index() >= store.value.sections.length - 1,
          onSelect: () => edit((draft) => moveSection(draft, props.view.id, 1)),
        },
        { type: "separator" as const },
        { label: ctx.t("section.delete"), icon: "trash" as const, onSelect: () => void removeSection(props.view) },
      ]
      const hint = () =>
        props.view.unsorted ? ctx.t("section.unsorted.empty") : ctx.t("section.empty")
      const body = () => (
        <Show when={!props.view.heading || !props.view.collapsed}>
          <Show
            when={props.view.groups.length > 0}
            fallback={<div class="uebersicht-more uebersicht-empty">{hint()}</div>}
          >
            <div class="uebersicht-projects">
              <Index each={props.view.groups}>{(group) => <GroupCard group={group()} view={props.view} onOpen={props.onOpen} />}</Index>
            </div>
          </Show>
        </Show>
      )
      const mark = () => {
        const current = over()
        if (current?.kind === "zone" && current.section === props.view.id) return { zone: true }
        if (current?.kind === "section" && current.id === props.view.id) return { line: current.after ? "after" : "before" }
        return undefined
      }
      return (
        <section
          class="uebersicht-block"
          data-over={mark()?.zone ? "" : undefined}
          data-drop={mark()?.line}
          data-dragging={drag()?.kind === "section" && drag()!.id === props.view.id ? "" : undefined}
          onDragOver={(event) => {
            const item = dragRef
            if (!item) return
            if (item.kind === "project") {
              event.preventDefault()
              if (event.dataTransfer) event.dataTransfer.dropEffect = "move"
              return showOver({ kind: "zone", section: props.view.id })
            }
            if (item.id === props.view.id) return showOver(undefined)
            event.preventDefault()
            if (event.dataTransfer) event.dataTransfer.dropEffect = "move"
            const rect = event.currentTarget.getBoundingClientRect()
            // „Ohne Abschnitt“ steht immer am Ende: ein Abschnitt landet davor.
            showOver({ kind: "section", id: props.view.id, after: !props.view.unsorted && event.clientY > rect.top + rect.height / 2 })
          }}
          onDrop={(event) => {
            const item = dragRef
            if (!item) return
            event.preventDefault()
            const below = event.clientY > event.currentTarget.getBoundingClientRect().top + event.currentTarget.getBoundingClientRect().height / 2
            endDrag()
            if (item.kind === "project") {
              const ids = props.view.groups.map((group) => group.projectID)
              return edit((draft) => moveProject(draft, item.id, props.view.id, ids.length, ids))
            }
            if (item.id === props.view.id) return
            const ids = store.value.sections.map((section) => section.id)
            const target = props.view.unsorted ? ids.length : dropIndex(ids, item.id, props.view.id, below)
            edit((draft) => moveSectionTo(draft, item.id, target))
          }}
        >
          <Show when={props.view.heading}>
            <div class="uebersicht-block-head">
              <Show when={!props.view.unsorted}>
                <span
                  class="uebersicht-grip"
                  draggable={true}
                  title={ctx.t("section.drag")}
                  onDragStart={(event) =>
                    startDrag(event, { kind: "section", id: props.view.id }, event.currentTarget.parentElement)
                  }
                >
                  <ui.Icon name="dot-grid" size="small" />
                </span>
              </Show>
              <button
                type="button"
                class="uebersicht-toggle"
                aria-expanded={!props.view.collapsed}
                aria-label={`${props.view.collapsed ? ctx.t("section.expand") : ctx.t("section.collapse")}: ${props.view.name}`}
                onClick={() => edit((draft) => toggleCollapsed(draft, props.view.id))}
              >
                <ui.Icon name={props.view.collapsed ? "chevron-right" : "chevron-down"} size="small" />
                <span class="uebersicht-block-name">{props.view.name}</span>
                <span class="uebersicht-sub">{ctx.plural("section.projects", props.view.projects)}</span>
                <Show when={props.view.waiting > 0}>
                  <span class="uebersicht-count" data-warn>{ctx.plural("waiting", props.view.waiting)}</span>
                </Show>
              </button>
              <Show when={!props.view.unsorted}>
                <ui.Menu label={ctx.t("section.menu")} items={menu()} />
              </Show>
            </div>
          </Show>
          {body()}
        </section>
      )
    }

    const open = () => {
      void refresh()
      ctx.dialogs.open((dialog) => {
        // Aktiv-Zustand des Übersichts-Buttons (Seitenleiste), solange der Dialog offen ist.
        document.documentElement.setAttribute("data-ueb-overview-open", "")
        onCleanup(() => document.documentElement.removeAttribute("data-ueb-overview-open"))
        const ui = ctx.ui
        const go = (id: string) => {
          ctx.tabs.open({ server: SERVER, id }, { focus: true })
          dialog.close()
        }
        const overview = () => {
          const current = state()
          return current.phase === "ready" ? current.overview : undefined
        }
        // Git-Infos nur laden, solange der Dialog offen ist. Der Cache (60 s) verhindert Wiederholungen bei jedem Ereignis.
        createEffect(() => {
          const current = overview()
          if (current) loadVcs(current)
        })
        const projectNames = createMemo(() => new Map((overview()?.groups ?? []).map((group) => [group.projectID, group.name])))
        // Die virtuelle Karte „Hilfsläufe“ gehört in keinen Abschnitt und lässt sich nicht ziehen: sie steht immer ganz am Ende.
        const mains = () => (overview()?.groups ?? []).filter((group) => !group.helper)
        const helperGroup = () => (overview()?.groups ?? []).find((group) => group.helper)
        const views = createMemo(() => groupSections(mains(), store.value, ctx.t("section.unsorted"), {
            // Während eines Karten-Drags ist „Ohne Abschnitt“ immer als Ziel sichtbar.
            keepUnsorted: drag()?.kind === "project",
          }))
        return (
          <ui.Dialog
            title={ctx.t("dialog.title")}
            description={ctx.t("dialog.description")}
            size="x-large"
            footer={
              <>
                <label class="uebersicht-tree-switch" title={ctx.t("tree.show.hint")}>
                  <ui.Switch
                    label={ctx.t("tree.show")}
                    checked={treeStore.value.showChildren}
                    onChange={(checked) => {
                      treeStore.update((draft) => {
                        draft.showChildren = checked
                      })
                      void refresh()
                    }}
                  />
                </label>
                <ui.Button variant="neutral" icon="plus" onClick={() => void createSection()}>
                  {ctx.t("section.add")}
                </ui.Button>
                <ui.Button variant="neutral" onClick={dialog.close}>
                  {ctx.t("close")}
                </ui.Button>
              </>
            }
          >
            <div class="uebersicht-frame">
            <Switch>
              <Match when={state().phase === "loading"}>
                <div class="uebersicht-note">
                  <ui.Loader />
                </div>
              </Match>
              <Match when={state().phase === "error"}>
                <div class="uebersicht-note">
                  <span>{ctx.t("error")}</span>
                  <ui.Button size="small" onClick={() => void refresh()}>
                    {ctx.t("retry")}
                  </ui.Button>
                </div>
              </Match>
              <Match when={(overview()?.groups.length ?? 0) === 0 && store.value.sections.length === 0}>
                <div class="uebersicht-note">{ctx.t("empty")}</div>
              </Match>
              <Match when={overview()}>
                {(ready) => (
                  <div class="uebersicht">
                    <Show when={ready().waiting.length > 0}>
                      <section class="uebersicht-section">
                        <div class="uebersicht-head">
                          <span class="uebersicht-head-name">{ctx.t("section.waiting")}</span>
                          <span class="uebersicht-count" data-warn>{ready().waiting.length}</span>
                        </div>
                        <For each={ready().waiting}>
                          {(entry) => <SessionRow entry={entry} onOpen={go} project={projectNames().get(entry.projectID)} main={entry.main ? ready().names[entry.main] : undefined} />}
                        </For>
                      </section>
                    </Show>
                    <Index each={views()}>{(view) => <SectionBlock view={view()} onOpen={go} />}</Index>
                    {/* „Hilfsläufe“: virtuelle Karte, immer ganz am Ende, außerhalb der Abschnitte (nicht ziehbar). */}
                    <Show when={helperGroup()}>
                      {(group) => (
                        <div class="uebersicht-projects uebersicht-helpers">
                          <GroupCard group={group()} view={helperView} onOpen={go} />
                        </div>
                      )}
                    </Show>
                  </div>
                )}
              </Match>
            </Switch>
            </div>
          </ui.Dialog>
        )
      })
    }

    ctx.add(
      Command,
      (): Command => ({
        id: "open",
        title: ctx.t("command.open"),
        description: ctx.t("command.open.description"),
        group: ctx.t("command.group"),
        keywords: "übersicht uebersicht overview projects projekte sessions sitzungen waiting wartet",
        section: "navigation",
        bind: "mod+shift+u",
        featured: true,
        run: open,
      }),
    )

    ctx.add(
      Command,
      (): Command => ({
        id: "section.add",
        title: ctx.t("command.section.add"),
        description: ctx.t("command.section.add.description"),
        group: ctx.t("command.group"),
        keywords: "übersicht uebersicht abschnitt section gruppe group ordnen projekte projects",
        section: "navigation",
        run: () => {
          void createSection().then((created) => created && open())
        },
      }),
    )

    ctx.add(
      TitlebarItem,
      (): TitlebarItem => {
        const count = waitingCount()
        const icons = ctx.icons as Record<string, (typeof ctx.icons)[keyof typeof ctx.icons]>
        return count > 0
          ? {
              id: "waiting",
              label: ctx.plural("waiting", count),
              // Präfix hält die Pill für style.ts erkennbar.
              title: `${ctx.t("titlebar.title")}: ${ctx.plural("waiting", count)}`,
              icon: icons[count <= 9 ? COUNT_ICONS[count - 1]! : "nmore"],
              run: open,
            }
          : { id: "waiting", label: ctx.t("titlebar.overview"), title: ctx.t("titlebar.title"), icon: "bullet-list", run: open }
      },
    )

    // ── Token-Verbrauch ────────────────────────────────────────────
    let weekBarRef: { litellm(): import("./litellm.ts").WeekCost | undefined; cost(): import("./litellm.ts").WeekCost | undefined } | undefined
    const usage = createUsagePage(ctx, {
      openSession: (id) => ctx.tabs.open({ server: SERVER, id }, { focus: true }),
      litellm: () => weekBarRef?.litellm(),
      weekCost: () => weekBarRef?.cost(),
    })
    ctx.add(
      Command,
      (): Command => ({
        id: "tokens",
        title: ctx.t("tokens.command"),
        description: ctx.t("tokens.command.description"),
        group: ctx.t("command.group"),
        keywords: "token verbrauch usage kosten cost tokens statistik statistics",
        section: "navigation",
        bind: "mod+shift+k",
        run: () => usage.open(),
      }),
    )
    // Der Titel beginnt mit „Token-Verbrauch“ bzw. „Token usage“: daran erkennt inbox-style.ts den Eintrag.
    ctx.add(
      TitlebarItem,
      (): TitlebarItem => ({ id: "tokens", label: ctx.t("tokens.title"), title: ctx.t("tokens.title"), icon: "window-analytics", run: () => usage.open() }),
    )

    // ── Seitenleiste nach Projekt gruppieren: ein-/ausschalten ─────
    ctx.add(
      Command,
      (): Command => ({
        id: "sidebar.groups",
        title: ctx.t("command.sidebar"),
        description: ctx.t("command.sidebar.description"),
        group: ctx.t("command.group"),
        keywords: "seitenleiste sidebar projekt gruppieren group project inbox",
        section: "navigation",
        run: () => {
          const next = ctx.stores.tree.value.sidebarGroups === false
          ctx.stores.tree.update((draft) => {
            draft.sidebarGroups = next
          })
          ctx.toast.show({ title: ctx.t(next ? "sidebar.on" : "sidebar.off"), variant: "success" })
        },
      }),
    )

    // ── Subagenten in der Seitenleiste: ein-/ausschalten ─────
    ctx.add(
      Command,
      (): Command => ({
        id: "sidebar.subagents",
        title: ctx.t("command.subs"),
        description: ctx.t("command.subs.description"),
        group: ctx.t("command.group"),
        keywords: "seitenleiste sidebar subagenten subagents unteragenten aufklappen",
        section: "navigation",
        run: () => {
          const next = ctx.stores.tree.value.sidebarSubagents === false
          ctx.stores.tree.update((draft) => {
            draft.sidebarSubagents = next
          })
          ctx.toast.show({ title: ctx.t(next ? "sub.on" : "sub.off"), variant: "success" })
        },
      }),
    )

    // ── Wochenverbrauch (Leiste ganz unten in der Seitenleiste) ─────
    const weekBar = createWeekBar(ctx, { onOpen: () => usage.open({ period: "week", focusBudget: true }) })
    weekBarRef = weekBar

    // ── Orchestrierung ─────────────────────────────────────────────
    const orchestra = createOrchestraPage(ctx, {
      openSession: (id) => ctx.tabs.open({ server: SERVER, id }, { focus: true }),
    })
    ctx.add(
      Command,
      (): Command => ({
        id: "orchestra",
        title: ctx.t("orch.command"),
        description: ctx.t("orch.command.description"),
        group: ctx.t("command.group"),
        keywords: "orchestrierung orchestration agents subagents sessions live kacheln tiles cmux split",
        section: "navigation",
        bind: "mod+shift+j",
        run: orchestra.open,
      }),
    )
    // Der Titel beginnt mit „Orchestrierung“ bzw. „Orchestration“: daran erkennt inbox-style.ts den Eintrag (Menü ☰).
    ctx.add(
      TitlebarItem,
      (): TitlebarItem => ({ id: "orchestra", label: ctx.t("orch.title"), title: ctx.t("orch.title"), icon: "layout-right", run: orchestra.open }),
    )

    // ── Brain-Block (Seitenleiste, über „In Arbeit“), Einstellungsseite und Befehl „Neuer Brain-Chat“ ──
    // Nach Wochenleiste und Orchestrierung: setup() liest hier nichts, was weiter unten deklariert wird.
    const brainView = createBrainView(ctx)
    ctx.add(SettingsPage, {
      id: "uebersicht",
      icon: "brain",
      get title() {
        return ctx.t("brain.settings.title")
      },
      get entries() {
        return [
          { id: "brain-show", title: ctx.t("brain.settings.show"), keywords: "brain block sidebar seitenleiste second" },
          { id: "brain-vault", title: ctx.t("brain.settings.vault"), keywords: "vault ordner pfad folder path obsidian" },
          { id: "brain-clarify", title: ctx.t("brain.settings.clarify"), keywords: "offene fragen open questions clarify" },
          { id: "brain-prefixes", title: ctx.t("brain.settings.prefixes"), keywords: "routinen präfix prefix automationen" },
          { id: "brain-guard", title: ctx.t("brain.settings.guard"), keywords: "wächter guard schreiben write brain-chat" },
          { id: "brain-chats", title: ctx.t("brain.settings.chats"), keywords: "chats anzahl number" },
        ]
      },
      render: () => <BrainSettings ctx={ctx} onSaved={brainView.reload} />,
    })
    // Kein Kurzbefehl: mod+shift+b ist in der App belegt (Seitenleiste ein/aus).
    ctx.add(
      Command,
      (): Command => ({
        id: "brain.new",
        title: ctx.t("brain.command.new"),
        description: ctx.t("brain.command.new.description"),
        group: ctx.t("command.group"),
        keywords: "brain second chat neu new frage question",
        section: "navigation",
        run: () => void brainView.newChat(),
      }),
    )

    // Menü für Startseite, Automatisierungen, Einstellungen (nur Seitenleiste; in der Titelleiste per CSS ausgeblendet).
    ctx.add(
      TitlebarItem,
      (): TitlebarItem => ({ id: "nav", label: ctx.t("nav.menu"), title: ctx.t("nav.menu"), icon: "menu", run: toggleNav }),
    )

    return () => {
      stopInbox()
      home.stop()
      sidebar.stop()
      subagents.stop()
      runs.stop()
      stopNav()
      weekBar.stop()
      brainView.stop()
      vcs.dispose()
      if (typeof document !== "undefined") document.removeEventListener("dragend", endDrag, true)
      clearInterval(poll)
      clearTimeout(timer)
      generation++
    }
  },
})
