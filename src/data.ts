import type { OpenCodeClient } from "@opencode/client"
import { buildOverview, type Overview, type ProjectLite, type SessionLite } from "./status.ts"
import { aliasTree, buildTree, displayName, hideableNames, inferHome, mergeAliases, type ProjectRef, type SessionRef } from "./project-tree.ts"

type Info = Awaited<ReturnType<OpenCodeClient["session"]["get"]>>

const lite = (info: Info): SessionLite => ({
  id: info.id,
  parentID: info.parentID,
  projectID: info.projectID,
  title: info.title,
  outcome: info.outcome,
  time: info.time,
  directory: info.location.directory,
})

const quiet = <T>(promise: Promise<T>, fallback: T): Promise<T> => promise.catch(() => fallback)

/**
 * Lädt Projekte, Wurzelsitzungen, laufende Sitzungen und offene Freigaben/Rückfragen.
 * `known` sind Sitzungen mit offener Freigabe laut App-Daten (ctx.servers.get("sidecar").data).
 */
export interface OverviewOptions {
  /** Alles flach zeigen (Schalter „Unterprojekte anzeigen“). */
  flat?: boolean
  helperName?: string
  /** Echte Pfade (Symlinks aufgelöst) zu Projektpfaden, aus dem Hauptprozess. Ohne Angabe wird nicht zusammengeführt. */
  realPaths?: Readonly<Record<string, string>>
}

/** Temp-Ordner des Servers (nur einmal je Fenster erfragt); schlägt die Abfrage fehl, bleiben die Pfadmuster. */
let tmpDir: Promise<string | undefined> | undefined
const tempOf = (client: OpenCodeClient) => (tmpDir ??= client.server.info().then((info) => info.paths.tmp, () => undefined))

export async function loadOverview(client: OpenCodeClient, known: string[], options: OverviewOptions = {}): Promise<Overview> {
  const [projects, page, active] = await Promise.all([
    client.project.list(),
    client.session.list({ limit: 200, archived: false, parentID: "null" }),
    client.session.active(),
  ])

  const sessions = new Map<string, SessionLite>(page.data.map((info) => [info.id, lite(info)]))
  const running = Object.keys(active)
  const candidates = [...new Set([...running, ...known])]

  // Fehlende Sitzungen samt Eltern-Kette nachladen (Subagenten, ältere Wurzeln).
  const ensure = async (id: string, depth = 0): Promise<void> => {
    if (sessions.has(id) || depth > 6) return
    const info = await quiet<Info | undefined>(client.session.get({ sessionID: id }), undefined)
    if (!info) return
    sessions.set(info.id, lite(info))
    if (info.parentID) await ensure(info.parentID, depth + 1)
  }
  await Promise.all(candidates.map((id) => ensure(id)))

  const waiting = new Set<string>()
  await Promise.all(
    candidates.map(async (sessionID) => {
      const [permissions, forms] = await Promise.all([
        quiet(client.permission.list({ sessionID }), []),
        quiet(client.session.form.list({ sessionID }), []),
      ])
      if (permissions.length > 0 || forms.length > 0) waiting.add(sessionID)
    }),
  )

  const list: ProjectLite[] = projects
    .filter((project) => project.time.archived === undefined)
    .map((project) => ({ id: project.id, canonical: project.canonical, name: project.name, icon: project.icon, time: { active: project.time.active } }))

  // Projektbaum: Läufe unter ihr Hauptprojekt. Sitzungen für Regel 2 (Elternsitzung): alle bekannten, auch nachgeladene Eltern.
  const refs: SessionRef[] = [...sessions.values()].map((session) => ({ id: session.id, projectID: session.projectID, parentID: session.parentID }))
  // Alias-Projekte (derselbe Ordner unter zwei Pfaden) zusammenführen: Der Baum arbeitet mit echten Pfaden, Alias-Ids verhalten sich
  // wie ihr kanonisches Projekt.
  const merged = mergeAliases(list, options.realPaths ?? {})
  const baseTree = buildTree(merged.projects, refs.map((ref) => ({ ...ref, projectID: merged.aliasOf.get(ref.projectID) ?? ref.projectID })), { home: inferHome(merged.projects), tmp: await tempOf(client) })
  const tree = aliasTree(baseTree, merged.aliasOf)
  // Namen für die App-Startseite: alle Projekte der Liste, nicht nur die mit Sitzungen.
  const refsOfProjects: ProjectRef[] = list.map((project) => ({ id: project.id, canonical: project.canonical, name: project.name }))
  const hideable = [...hideableNames(refsOfProjects, tree)]
  // Baumdaten je Projekt für die Seitenleiste (Zeile → Projekt → Hauptprojekt, Namen).
  const treeInfo: Record<string, { main: string; helper: boolean; name: string; child: boolean }> = {}
  for (const project of refsOfProjects) treeInfo[project.id] = { main: tree.mainOf(project.id), helper: tree.isHelper(project.id), name: displayName(project), child: tree.parentOf(project.id) !== undefined }
  return buildOverview({ sessions: [...sessions.values()], projects: list, running, waiting, limit: 3, tree, flat: options.flat, helperName: options.helperName, hideable, treeInfo })
}
