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
}

export interface Overview {
  waiting: Entry[]
  groups: Group[]
  waitingCount: number
  /** Alle Wurzelsitzungen mit Status außer „idle“ (für Markierungen auf der Startseite). */
  active: Entry[]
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

  const groups: Group[] = []
  for (const [projectID, list] of byProject) {
    list.sort(order)
    const project = projects.get(projectID)
    const directory = byID.get(list[0]!.id)?.directory
    const name = project?.name || (project ? lastSegment(project.canonical) : directory ? lastSegment(directory) : projectID)
    groups.push({
      projectID,
      name,
      color: project?.icon?.color,
      letter: (project?.icon?.override || name).slice(0, 1).toUpperCase(),
      shown: list.slice(0, limit),
      more: Math.max(0, list.length - limit),
      waiting: list.filter((entry) => entry.status === "waiting").length,
      last: Math.max(...list.map((entry) => entry.time)),
      directory: project?.canonical ?? directory,
      total: list.length,
      running: list.filter((entry) => entry.status === "running").length,
      unread: list.filter((entry) => entry.status === "unread").length,
      // Neueste Sitzung zählt; `project.time.active` springt schon beim Abfragen (z. B. Git-Infos) und bleibt nur Fallback.
      activeAt: list.length ? Math.max(...list.map((entry) => entry.time)) : (project?.time?.active ?? 0),
    })
  }
  groups.sort((a, b) => Number(b.waiting > 0) - Number(a.waiting > 0) || b.last - a.last)

  const waiting = entries.filter((entry) => entry.status === "waiting").sort(order)
  const active = entries.filter((entry) => entry.status !== "idle")
  return { waiting, groups, waitingCount: waiting.length, active }
}
