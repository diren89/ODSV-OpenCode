// Projektbaum: Messläufe und Hilfsläufe unter ihrem Hauptprojekt eingruppieren – rein, ohne Host und UI.
// OpenCode legt je Git-Ordner ein Projekt an. Läufe liegen oft als eigene Git-Ordner UNTER dem Ordner eines anderen
// Projekts oder in Temp-Ordnern. Regeln (in dieser Reihenfolge):
//  1. Ordner: liegt der Pfad unterhalb des Pfads eines gültigen Elternprojekts (echter Pfadpräfix), ist es dessen Kind.
//     Mehrere Kandidaten: der tiefste gewinnt.
//  2. Elternsitzung: haben die Wurzelsitzungen eines Projekts eine `parentID`, die zu einem anderen Projekt gehört,
//     ist es dessen Kind (Mehrheit bei gemischten Fällen).
//  3. Rest in Temp-Ordnern ohne Bezug: virtuelle Gruppe „Hilfsläufe“.
// Elternprojekt ist nur, wer nicht Home, nicht `/`, nicht ein Elternordner von Home und nicht das Temp-Verzeichnis ist
// und mindestens MIN_PARENT_DEPTH Pfadsegmente tief liegt. Ohne diese Regel fiele alles unter das Home-Projekt.

export interface ProjectRef {
  id: string
  /** Wurzelordner des Projekts. */
  canonical: string
  name?: string
}

export interface SessionRef {
  id: string
  projectID: string
  parentID?: string
}

export type Rule = "folder" | "session" | "helper"

export interface TreeEnv {
  /** Home-Ordner des Nutzers, falls bekannt. */
  home?: string
  /** Temp-Ordner (z. B. `$TMPDIR`), falls bekannt. */
  tmp?: string
}

/** Mindesttiefe (Pfadsegmente) eines Elternprojekts: „/Users/x“ hat 2, ein echter Projektordner mindestens 3. */
export const MIN_PARENT_DEPTH = 3

/** Pfad ohne Schlusstrenner, mit `/` als Trenner; Windows-Pfade werden vereinheitlicht. */
export function normalizePath(path: string): string {
  const slashed = path.replace(/\\/g, "/").replace(/\/+/g, "/")
  return slashed.length > 1 ? slashed.replace(/\/$/, "") : slashed
}

const segments = (path: string) => normalizePath(path).split("/").filter(Boolean)
export const depthOf = (path: string) => segments(path).length

/** `child` liegt echt unterhalb von `parent` (mit Trenner, nicht nur Zeichenpräfix; nicht gleich). */
export function isInside(child: string, parent: string): boolean {
  const c = normalizePath(child)
  const p = normalizePath(parent)
  if (c === p) return false
  return p === "/" ? c.startsWith("/") : c.startsWith(`${p}/`)
}

/** Ist `path` gleich `other` oder einer seiner Elternordner (z. B. `/Users` oder `/` für Home)? */
const isSameOrAncestor = (path: string, other: string) => normalizePath(path) === normalizePath(other) || isInside(other, path)

/** Liegt der Pfad in einem Temp-Ordner (Umgebung oder bekannte Muster)? */
export function isTempPath(path: string, env: TreeEnv = {}): boolean {
  const p = normalizePath(path)
  if (env.tmp && (p === normalizePath(env.tmp) || isInside(p, env.tmp))) return true
  return /^\/(private\/)?(var\/folders|tmp|var\/tmp)(\/|$)/.test(p) || /^[A-Za-z]:\/(Users\/[^/]+\/AppData\/Local\/Temp|Windows\/Temp|Temp)(\/|$)/i.test(p)
}

/** Darf dieses Projekt Elternprojekt sein? Nicht Home, nicht `/`, nicht Elternordner von Home, nicht Temp, mindestens 3 Segmente tief. */
export function canBeParent(canonical: string, env: TreeEnv = {}): boolean {
  const p = normalizePath(canonical)
  if (p === "/" || depthOf(p) < MIN_PARENT_DEPTH) return false
  if (env.home && isSameOrAncestor(p, env.home)) return false
  return !isTempPath(p, env)
}

export interface Tree {
  /** Hauptprojekt eines Projekts (Kette aufgelöst); für Hauptprojekte und Hilfsläufe `undefined`. */
  parentOf(projectID: string): string | undefined
  /** Direkte und indirekte Kinder eines Hauptprojekts, nach Pfad sortiert. */
  childrenOf(projectID: string): string[]
  /** Gehört zur virtuellen Gruppe „Hilfsläufe“. */
  isHelper(projectID: string): boolean
  /** Alle Projekte der Gruppe „Hilfsläufe“. */
  helpers(): string[]
  /** Hauptprojekte (weder Kind noch Hilfslauf), in Eingabereihenfolge. */
  roots(): string[]
  /** Nach welcher Regel das Projekt eingeordnet wurde (nur Kinder und Hilfsläufe). */
  ruleOf(projectID: string): Rule | undefined
  /** Hauptprojekt oder das Projekt selbst (für Summen). */
  mainOf(projectID: string): string
}

export function buildTree(projects: readonly ProjectRef[], sessions: readonly SessionRef[] = [], env: TreeEnv = {}): Tree {
  const byID = new Map(projects.map((project) => [project.id, project]))
  const parent = new Map<string, string>()
  const rule = new Map<string, Rule>()

  // Regel 1: Ordner. Tiefster gültiger Elternkandidat; ein Elternprojekt darf selbst Kind sein (Kette wird unten aufgelöst).
  const candidates = projects.filter((project) => canBeParent(project.canonical, env))
  for (const project of projects) {
    let best: ProjectRef | undefined
    for (const candidate of candidates) {
      if (candidate.id === project.id || !isInside(project.canonical, candidate.canonical)) continue
      if (!best || depthOf(candidate.canonical) > depthOf(best.canonical)) best = candidate
    }
    if (best) (parent.set(project.id, best.id), rule.set(project.id, "folder"))
  }

  // Regel 2: Elternsitzung. Wurzelsitzungen mit parentID, deren Sitzung zu einem anderen Projekt gehört.
  const sessionProject = new Map(sessions.map((session) => [session.id, session.projectID]))
  const votes = new Map<string, Map<string, number>>()
  for (const session of sessions) {
    if (!session.parentID || parent.has(session.projectID)) continue
    const other = sessionProject.get(session.parentID)
    if (!other || other === session.projectID || !byID.has(other) || !byID.has(session.projectID)) continue
    const counts = votes.get(session.projectID) ?? new Map<string, number>()
    counts.set(other, (counts.get(other) ?? 0) + 1)
    votes.set(session.projectID, counts)
  }
  for (const [projectID, counts] of votes) {
    // Mehrheit; bei Gleichstand das Projekt mit dem alphabetisch kleineren Pfad (stabil).
    const best = [...counts].sort((a, b) => b[1] - a[1] || byID.get(a[0])!.canonical.localeCompare(byID.get(b[0])!.canonical))[0]![0]
    // Auch ein Elternprojekt aus Sitzungen muss gültig sein (nicht Home, `/`, Temp): sonst zählt die Sitzungsspur nicht.
    if (canBeParent(byID.get(best)!.canonical, env)) (parent.set(projectID, best), rule.set(projectID, "session"))
  }

  // Ketten auflösen (Kind eines Kindes → Hauptprojekt); Zyklen abfangen.
  const resolve = (id: string): string | undefined => {
    const seen = new Set<string>([id])
    let current = parent.get(id)
    let last: string | undefined
    while (current && !seen.has(current)) {
      seen.add(current)
      last = current
      current = parent.get(current)
    }
    if (current && seen.has(current)) return undefined // Zyklus: kein Hauptprojekt festlegbar
    return last
  }
  const main = new Map<string, string>()
  const cyclic = new Set<string>()
  for (const project of projects) {
    if (!parent.has(project.id)) continue
    const resolved = resolve(project.id)
    if (resolved) main.set(project.id, resolved)
    else cyclic.add(project.id)
  }

  // Regel 3: Rest in Temp-Ordnern ohne Bezug → Hilfsläufe. Zyklische Fälle bleiben Hauptprojekte (sichtbar statt verloren).
  const helper = new Set<string>()
  for (const project of projects) {
    if (main.has(project.id) || cyclic.has(project.id)) continue
    if (isTempPath(project.canonical, env)) (helper.add(project.id), rule.set(project.id, "helper"))
  }
  for (const id of cyclic) rule.delete(id)

  const kids = new Map<string, string[]>()
  for (const [child, root] of main) kids.set(root, [...(kids.get(root) ?? []), child])
  for (const list of kids.values()) list.sort((a, b) => byID.get(a)!.canonical.localeCompare(byID.get(b)!.canonical))

  return {
    parentOf: (id) => main.get(id),
    childrenOf: (id) => kids.get(id) ?? [],
    isHelper: (id) => helper.has(id),
    helpers: () => projects.filter((project) => helper.has(project.id)).map((project) => project.id),
    roots: () => projects.filter((project) => !main.has(project.id) && !helper.has(project.id)).map((project) => project.id),
    ruleOf: (id) => rule.get(id),
    mainOf: (id) => main.get(id) ?? id,
  }
}

/** Anzeigename eines Projekts wie in der App: Name, sonst letzter Ordnername. */
export const displayName = (project: ProjectRef) => project.name || segments(project.canonical).pop() || project.id

/**
 * Anzeigenamen der Kinderprojekte, die in der App-Liste ausgeblendet werden dürfen: nur eindeutige Namen.
 * Hat auch ein Hauptprojekt (oder ein nicht eingeordnetes Projekt) denselben Anzeigenamen, wird nichts ausgeblendet.
 */
export function hideableNames(projects: readonly ProjectRef[], tree: Tree): Set<string> {
  const keep = new Set<string>()
  const hide = new Map<string, number>()
  for (const project of projects) {
    const name = displayName(project)
    if (tree.parentOf(project.id) !== undefined || tree.isHelper(project.id)) hide.set(name, (hide.get(name) ?? 0) + 1)
    else keep.add(name)
  }
  return new Set([...hide.keys()].filter((name) => !keep.has(name)))
}

/**
 * Home-Ordner ohne Systemabfrage ableiten (der Renderer kennt ihn nicht, `server.info()` liefert nur den Temp-Ordner):
 * Ein Projektpfad mit 2 Segmenten (`/Users/x`, `/home/x`), unter dem mindestens ein weiteres Projekt liegt, gilt als Home.
 * Das ist nur eine Ergänzung: die Mindesttiefe in `canBeParent` schützt Home auch ohne diesen Schritt.
 */
export function inferHome(projects: readonly ProjectRef[]): string | undefined {
  const shallow = projects.map((project) => normalizePath(project.canonical)).filter((path) => depthOf(path) === 2 && /^\/(Users|home)\//.test(path))
  return shallow.find((path) => projects.some((project) => isInside(project.canonical, path)))
}

/**
 * Beschriftung für Kacheln: „Hauptprojekt › Unterprojekt“ bei Kindern und Hilfsläufen, sonst nur das Projekt.
 * `mainName` ist der Name des Hauptprojekts bzw. der Sammelgruppe, `ownName` der des eigenen Projekts.
 */
export function tileLabel(mainName: string | undefined, ownName: string | undefined): string | undefined {
  if (!mainName) return ownName
  return ownName && ownName !== mainName ? `${mainName} › ${ownName}` : mainName
}

// ── Alias-Projekte (gleicher Ordner unter zwei Pfaden) ─────────────

/**
 * Führt Projekte zusammen, deren Ordner nach Auflösung von Symlinks (`realpath`, nur im Hauptprozess möglich) gleich sind.
 * Das kanonische Projekt ist das, dessen eigener Pfad schon der echte ist, sonst das mit der kleinsten Id. Die Ergebnisprojekte
 * tragen den echten Pfad (damit der Ordner-Vergleich der Regel 1 stimmt); `aliasOf` bildet jedes Alias auf das kanonische Projekt ab.
 */
export function mergeAliases(projects: readonly ProjectRef[], real: Readonly<Record<string, string>>): { projects: ProjectRef[]; aliasOf: Map<string, string> } {
  const resolved = (project: ProjectRef) => normalizePath(real[project.canonical] ?? project.canonical)
  const groups = new Map<string, ProjectRef[]>()
  for (const project of projects) groups.set(resolved(project), [...(groups.get(resolved(project)) ?? []), project])
  const aliasOf = new Map<string, string>()
  const kept: ProjectRef[] = []
  for (const project of projects) {
    const path = resolved(project)
    const group = groups.get(path)!
    const canonical = group.find((item) => normalizePath(item.canonical) === path) ?? [...group].sort((a, b) => a.id.localeCompare(b.id))[0]!
    if (canonical.id === project.id) kept.push({ ...project, canonical: path })
    else aliasOf.set(project.id, canonical.id)
  }
  return { projects: kept, aliasOf }
}

/** Baum, der Alias-Ids wie ihr kanonisches Projekt behandelt. */
export function aliasTree(tree: Tree, aliasOf: ReadonlyMap<string, string>): Tree {
  const of = (id: string) => aliasOf.get(id) ?? id
  return {
    parentOf: (id) => tree.parentOf(of(id)),
    childrenOf: (id) => tree.childrenOf(of(id)),
    isHelper: (id) => tree.isHelper(of(id)),
    helpers: () => tree.helpers(),
    roots: () => tree.roots(),
    ruleOf: (id) => tree.ruleOf(of(id)),
    mainOf: (id) => tree.mainOf(of(id)),
  }
}
