// Reine Statuslogik für die Projektübersicht – keine Abhängigkeit zu Host oder UI.

export type Status = "waiting" | "running" | "unread" | "idle"

export interface SessionLite {
  id: string
  parentID?: string
  projectID: string
  title?: string
  outcome?: "succeeded" | "failed" | "interrupted"
  time: { created: number; updated: number; busy?: number; idle?: number; viewed?: number }
  directory?: string
}

export interface ProjectLite {
  id: string
  canonical: string
  name?: string
  icon?: { color?: string; override?: string }
  /** `active`: letzte Aktivität im Projekt (ms). */
  time?: { active?: number }
}

export interface OverviewInput {
  sessions: SessionLite[]
  projects: ProjectLite[]
  /** Sitzungen (auch Subagenten), die laufen. */
  running: Iterable<string>
  /** Sitzungen (auch Subagenten) mit offener Freigabe oder offener Rückfrage. */
  waiting: Iterable<string>
  /** Maximale Sitzungen je Projekt in `shown`. */
  limit?: number
  /** Projektbaum: Kinder werden unter ihrem Hauptprojekt eingerechnet, Hilfsläufe zur Karte „Hilfsläufe“. Ohne Angabe flach. */
  tree?: TreeLike
  /** Statt des Baums alles flach zeigen (Schalter „Unterprojekte anzeigen“). */
  flat?: boolean
  /** Name der Sammelkarte für Hilfsläufe. */
  helperName?: string
  /** Ausblendbare Namen für die App-Startseite (vom Aufrufer aus dem Baum berechnet). */
  hideable?: string[]
  /** Baumdaten je Projekt (vom Aufrufer berechnet), für die Seitenleiste. */
  treeInfo?: Record<string, { main: string; helper: boolean; name: string; child: boolean }>
}

export interface Entry {
  id: string
  projectID: string
  title: string | undefined
  status: Status
  /** Zeitpunkt für die Anzeige (ms): letzte Änderung der Wurzelsitzung. */
  time: number
  /** Id des Subagenten, dessen Anfrage die Wurzelsitzung warten lässt. */
  via?: string
  /** Hauptprojekt, wenn die Sitzung zu einem Unterprojekt gehört (für den Hinweis „in <Hauptprojekt>“). */
  main?: string
}

export interface Group {
  projectID: string
  name: string
  color: string | undefined
  letter: string
  shown: Entry[]
  more: number
  waiting: number
  last: number
  /** Projektordner (für Anzeige und Git-Abfrage); Fallback: Ordner der neuesten Sitzung. */
  directory: string | undefined
  /** Wurzelsitzungen im Projekt (insgesamt, nicht nur die angezeigten). */
  total: number
  running: number
  /** Fertig oder fehlgeschlagen und noch nicht angesehen. */
  unread: number
  /** Letzte Aktivität: neueste Sitzung, sonst `project.time.active`. */
  activeAt: number
  /** Unterprojekte (Läufe), die zu diesem Hauptprojekt gehören; leer bei Projekten ohne Kinder. */
  children: ChildInfo[]
  /** Summen der Unterprojekte (laufend/wartend/ungelesen), getrennt von den eigenen Zahlen der Karte. */
  childRunning: number
  childWaiting: number
  childUnread: number
  /** Virtuelle Karte „Hilfsläufe“ (kein echtes Projekt). */
  helper?: boolean
}

/** Kompakte Zeile eines Unterprojekts in der aufgeklappten Karte. */
export interface ChildInfo {
  projectID: string
  name: string
  /** Wichtigster Status seiner Sitzungen (wartend vor laufend vor ungelesen vor ruhend). */
  status: Status
  total: number
  activeAt: number
  /** Id der neuesten Wurzelsitzung (Klick öffnet sie). */
  latest: string | undefined
  /** Anzahl wartender/laufender Sitzungen im Unterprojekt. */
  waiting: number
  running: number
  unread: number
}

export interface TreeLike {
  parentOf(projectID: string): string | undefined
  isHelper(projectID: string): boolean
}

export interface Overview {
  waiting: Entry[]
  groups: Group[]
  waitingCount: number
  /** Alle Wurzelsitzungen mit Status außer „idle“ (für Markierungen auf der Startseite). */
  active: Entry[]
  /** Anzeigenamen aller Projekte mit Sitzungen (auch der Unterprojekte), für Hinweise wie „in <Hauptprojekt>“. */
  names: Record<string, string>
  /** Anzeigenamen von Unterprojekten und Hilfsläufen, die die App-Startseite ausblenden darf (nur eindeutige Namen). */
  hideable: string[]
  /** Projektbaum für die Seitenleiste: je Projekt Hauptprojekt, Hilfslauf-Kennzeichen und Anzeigename. */
  tree: Record<string, { main: string; helper: boolean; name: string; child: boolean }>
}

const RANK: Record<Status, number> = { waiting: 0, running: 1, unread: 2, idle: 3 }

export function lastSegment(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.length ? parts[parts.length - 1]! : path
}

/** Pfad für die Anzeige: Home-Ordner (macOS, Linux, Windows) als `~`. */
export function tildePath(path: string): string {
  return path.replace(/^(?:\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:[\\/]Users[\\/][^\\/]+)(?=[\\/]|$)/, "~")
}

/** Fertig und seit dem Ende nicht angesehen. */
export function isUnread(session: SessionLite): boolean {
  if (!session.outcome) return false
  const done = session.time.idle ?? session.time.updated
  const viewed = session.time.viewed
  return viewed === undefined || done > viewed
}

/** Oberste bekannte Sitzung der Kette; `resolved` ist falsch, wenn die Kette vorher abbricht. */
export function rootOf(id: string, byID: Map<string, SessionLite>): { id: string; resolved: boolean } {
  const seen = new Set<string>()
  let current = id
  while (!seen.has(current)) {
    seen.add(current)
    const session = byID.get(current)
    if (!session) return { id: current, resolved: false }
    if (!session.parentID) return { id: current, resolved: true }
    current = session.parentID
  }
  return { id: current, resolved: false }
}

export function buildOverview(input: OverviewInput): Overview {
  const byID = new Map(input.sessions.map((session) => [session.id, session]))
  const projects = new Map(input.projects.map((project) => [project.id, project]))
  const waitingVia = new Map<string, string>()
  const runningRoots = new Set<string>()

  for (const id of input.waiting) {
    const root = rootOf(id, byID)
    if (!byID.has(root.id)) continue
    // Ist die Kette nicht bis zur Wurzel auflösbar, erscheint die oberste bekannte Sitzung selbst.
    if (!waitingVia.has(root.id) || id === root.id) waitingVia.set(root.id, id)
  }
  for (const id of input.running) {
    const root = rootOf(id, byID)
    if (byID.has(root.id)) runningRoots.add(root.id)
  }

  const roots = new Set<string>()
  for (const session of input.sessions) {
    if (!session.parentID) roots.add(session.id)
  }
  for (const id of waitingVia.keys()) roots.add(id)

  const entries: Entry[] = []
  for (const id of roots) {
    const session = byID.get(id)
    if (!session) continue
    const via = waitingVia.get(id)
    const status: Status = via
      ? "waiting"
      : runningRoots.has(id)
        ? "running"
        : isUnread(session)
          ? "unread"
          : "idle"
    entries.push({
      id,
      projectID: session.projectID,
      title: session.title,
      status,
      time: session.time.updated,
      via: via && via !== id ? via : undefined,
    })
  }

  const order = (a: Entry, b: Entry) => RANK[a.status] - RANK[b.status] || b.time - a.time
  const limit = input.limit ?? 5
  const byProject = new Map<string, Entry[]>()
  for (const entry of entries) {
    const list = byProject.get(entry.projectID) ?? []
    list.push(entry)
    byProject.set(entry.projectID, list)
  }

  const flat = input.flat === true || !input.tree
  const tree = input.tree
  const isChild = (id: string) => !flat && tree!.parentOf(id) !== undefined
  const isHelper = (id: string) => !flat && tree!.isHelper(id)
  const nameOf = (projectID: string, directory?: string) => {
    const project = projects.get(projectID)
    return project?.name || (project ? lastSegment(project.canonical) : directory ? lastSegment(directory) : projectID)
  }

  const make = (projectID: string, list: Entry[], extra: Partial<Group> = {}): Group => {
    const project = projects.get(projectID)
    const directory = list.length ? byID.get(list[0]!.id)?.directory : undefined
    const name = nameOf(projectID, directory)
    return {
      projectID,
      name,
      color: project?.icon?.color,
      letter: (project?.icon?.override || name).slice(0, 1).toUpperCase(),
      shown: list.slice(0, limit),
      more: Math.max(0, list.length - limit),
      waiting: list.filter((entry) => entry.status === "waiting").length,
      last: list.length ? Math.max(...list.map((entry) => entry.time)) : (project?.time?.active ?? 0),
      directory: project?.canonical ?? directory,
      total: list.length,
      running: list.filter((entry) => entry.status === "running").length,
      unread: list.filter((entry) => entry.status === "unread").length,
      // Neueste Sitzung zählt; `project.time.active` springt schon beim Abfragen (z. B. Git-Infos) und bleibt nur Fallback.
      activeAt: list.length ? Math.max(...list.map((entry) => entry.time)) : (project?.time?.active ?? 0),
      children: [],
      childRunning: 0,
      childWaiting: 0,
      childUnread: 0,
      ...extra,
    }
  }
  const childInfo = (projectID: string, list: Entry[]): ChildInfo => {
    const best = list.reduce<Status | undefined>((acc, entry) => (acc === undefined || RANK[entry.status] < RANK[acc] ? entry.status : acc), undefined)
    const newest = list.reduce<Entry | undefined>((acc, entry) => (!acc || entry.time > acc.time ? entry : acc), undefined)
    return {
      projectID,
      name: nameOf(projectID, list.length ? byID.get(list[0]!.id)?.directory : undefined),
      status: best ?? "idle",
      total: list.length,
      activeAt: newest?.time ?? projects.get(projectID)?.time?.active ?? 0,
      latest: newest?.id,
      waiting: list.filter((entry) => entry.status === "waiting").length,
      running: list.filter((entry) => entry.status === "running").length,
      unread: list.filter((entry) => entry.status === "unread").length,
    }
  }

  const groups: Group[] = []
  const childLists = new Map<string, ChildInfo[]>()
  const helperEntries: Entry[] = []
  const helperInfos: ChildInfo[] = []
  for (const [projectID, list] of byProject) {
    list.sort(order)
    if (isHelper(projectID)) {
      helperEntries.push(...list)
      helperInfos.push(childInfo(projectID, list))
      continue
    }
    if (isChild(projectID)) {
      const main = tree!.parentOf(projectID)!
      childLists.set(main, [...(childLists.get(main) ?? []), childInfo(projectID, list)])
      for (const entry of list) entry.main = main
      continue
    }
    groups.push(make(projectID, list))
  }
  // Hauptprojekte ohne eigene Sitzungen, deren Kinder aber Sitzungen haben, bekommen trotzdem eine Karte.
  for (const main of childLists.keys()) {
    if (!groups.some((group) => group.projectID === main) && projects.has(main)) groups.push(make(main, []))
  }
  for (const group of groups) {
    const kids = (childLists.get(group.projectID) ?? []).sort((a, b) => RANK[a.status] - RANK[b.status] || b.activeAt - a.activeAt)
    group.children = kids
    group.childRunning = kids.reduce((n, kid) => n + kid.running, 0)
    group.childWaiting = kids.reduce((n, kid) => n + kid.waiting, 0)
    group.childUnread = kids.reduce((n, kid) => n + kid.unread, 0)
    group.last = Math.max(group.last, ...kids.map((kid) => kid.activeAt))
    group.activeAt = Math.max(group.activeAt, ...kids.map((kid) => kid.activeAt))
  }
  if (helperInfos.length > 0) {
    helperEntries.sort(order)
    groups.push(
      make("__helpers", helperEntries, {
        name: input.helperName ?? "Hilfsläufe",
        letter: "…",
        color: undefined,
        directory: undefined,
        helper: true,
        children: helperInfos.sort((a, b) => RANK[a.status] - RANK[b.status] || b.activeAt - a.activeAt),
        shown: [],
        more: 0,
        // Eigene Zahlen der Sammelkarte: Summe der Hilfsläufe.
        total: helperEntries.length,
      }),
    )
  }
  const attention = (group: Group) => group.waiting + group.childWaiting > 0
  groups.sort((a, b) => Number(!!a.helper) - Number(!!b.helper) || Number(attention(b)) - Number(attention(a)) || b.last - a.last)

  const waiting = entries.filter((entry) => entry.status === "waiting").sort(order)
  const active = entries.filter((entry) => entry.status !== "idle")
  const names: Record<string, string> = {}
  for (const projectID of byProject.keys()) names[projectID] = nameOf(projectID)
  for (const project of input.projects) names[project.id] ??= nameOf(project.id)
  return { waiting, groups, waitingCount: waiting.length, active, names, hideable: input.hideable ?? [], tree: input.treeInfo ?? {} }
}
