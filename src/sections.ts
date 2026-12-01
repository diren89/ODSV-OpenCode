// Reine Gruppierungs- und Verwaltungslogik für Abschnitte – keine Abhängigkeit zu Host oder UI.
import type { Group } from "./status.ts"

export interface Section {
  id: string
  name: string
  collapsed: boolean
}

/** Gespeicherter Zustand: Reihenfolge der Abschnitte = Array-Reihenfolge; `assign` bildet projectID → Abschnitts-Id ab. */
export interface SectionsState {
  sections: Section[]
  assign: Record<string, string>
  unsortedCollapsed: boolean
  /** Manuelle Reihenfolge der Projekte je Abschnitts-Id (oder `UNSORTED`). Fehlende Projekte stehen dahinter. */
  order: Record<string, string[]>
}

/** Schlüssel des Sammelbereichs „Ohne Abschnitt“ (keine echte Abschnitts-Id). */
export const UNSORTED = "__unsorted"
export const MAX_NAME = 60

/** Lesende Sicht auf den Zustand (Store-Werte sind schreibgeschützt typisiert). */
export interface SectionsSnapshot {
  readonly sections: readonly Readonly<Section>[]
  readonly assign: Readonly<Record<string, string>>
  readonly unsortedCollapsed: boolean
  /** Optional, damit ältere Stände ohne Reihenfolge weiter funktionieren. */
  readonly order?: Readonly<Record<string, readonly string[]>>
}

export interface SectionView {
  /** Abschnitts-Id oder `UNSORTED`. */
  id: string
  name: string
  collapsed: boolean
  unsorted: boolean
  /** Überschrift anzeigen. Gibt es noch keinen Abschnitt, bleibt die Liste flach (wie vor den Abschnitten). */
  heading: boolean
  /** Projekte in der bisherigen Reihenfolge (wartend zuerst, dann zuletzt aktiv). */
  groups: Group[]
  projects: number
  /** Summe der wartenden Sitzungen der Projekte. */
  waiting: number
}

const view = (id: string, name: string, collapsed: boolean, unsorted: boolean, heading: boolean, groups: Group[]): SectionView => ({
  id,
  name,
  collapsed,
  unsorted,
  heading,
  groups,
  projects: groups.length,
  waiting: groups.reduce((sum, group) => sum + group.waiting, 0),
})

/**
 * Ordnet Projektgruppen den Abschnitten zu. Ergebnis: eigene Abschnitte in Array-Reihenfolge, danach „Ohne Abschnitt“
 * (nur wenn nicht leer). Zuordnungen auf gelöschte Abschnitte zählen als nicht zugeordnet; Zuordnungen auf Projekte,
 * die es nicht (mehr) gibt, werden ignoriert. Doppelte Abschnitts-Ids: die erste gewinnt.
 */
export function groupSections(
  groups: readonly Group[],
  state: SectionsSnapshot,
  unsortedName = "Unsorted",
  options: { keepUnsorted?: boolean } = {},
): SectionView[] {
  const known = new Set<string>()
  const sections = state.sections.filter((section) => {
    if (section.id === UNSORTED || known.has(section.id)) return false
    known.add(section.id)
    return true
  })
  const lists = new Map<string, Group[]>(sections.map((section) => [section.id, []]))
  const rest: Group[] = []
  for (const group of groups) {
    const target = Object.hasOwn(state.assign, group.projectID) ? lists.get(state.assign[group.projectID]!) : undefined
    ;(target ?? rest).push(group)
  }
  const heading = sections.length > 0
  const sorted = (id: string, list: Group[]) => manualOrder(list, state.order && Object.hasOwn(state.order, id) ? state.order[id]! : [])
  const result = sections.map((section) =>
    view(section.id, section.name, section.collapsed, false, true, sorted(section.id, lists.get(section.id)!)),
  )
  if (rest.length > 0 || (options.keepUnsorted && heading))
    result.push(view(UNSORTED, unsortedName, state.unsortedCollapsed, true, heading, sorted(UNSORTED, rest)))
  return result
}

/** Manuell sortierte Projekte zuerst (in gespeicherter Reihenfolge), der Rest dahinter in bisheriger Reihenfolge. Unbekannte Ids werden ignoriert. */
function manualOrder(list: Group[], manual: readonly string[]): Group[] {
  if (manual.length === 0 || list.length < 2) return list
  const byID = new Map(list.map((group) => [group.projectID, group]))
  const first: Group[] = []
  for (const id of manual) {
    const group = byID.get(id)
    if (group) {
      first.push(group)
      byID.delete(id)
    }
  }
  return [...first, ...list.filter((group) => byID.has(group.projectID))]
}

/**
 * Einfügeposition für Drag & Drop: Index in der Liste ohne das gezogene Element, wenn es vor oder hinter `overID`
 * landet. Ist `overID` unbekannt oder das gezogene Element selbst, geht es ans Ende.
 */
export function dropIndex(ids: readonly string[], dragged: string, overID: string, after: boolean): number {
  const rest = ids.filter((id) => id !== dragged)
  const at = rest.indexOf(overID)
  return at < 0 ? rest.length : at + (after ? 1 : 0)
}

/** Bereinigter Name oder `undefined` bei leerem/rein aus Leerraum bestehendem Namen. */
export function cleanName(raw: string | undefined): string | undefined {
  const name = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trim()
  return name || undefined
}

// Mutationen für `update(draft => …)`: ändern den Entwurf in place und geben nichts zurück.

export function addSection(state: SectionsState, id: string, name: string): void {
  const clean = cleanName(name)
  if (!clean || id === UNSORTED || state.sections.some((section) => section.id === id)) return
  state.sections.push({ id, name: clean, collapsed: false })
}

export function renameSection(state: SectionsState, id: string, name: string): void {
  const clean = cleanName(name)
  const section = state.sections.find((item) => item.id === id)
  if (section && clean) section.name = clean
}

/** Verschiebt einen Abschnitt um eine Position (-1 nach oben, +1 nach unten); am Rand passiert nichts. */
export function moveSection(state: SectionsState, id: string, delta: -1 | 1): void {
  const index = state.sections.findIndex((section) => section.id === id)
  const target = index + delta
  if (index < 0 || target < 0 || target >= state.sections.length) return
  const [section] = state.sections.splice(index, 1)
  state.sections.splice(target, 0, section!)
}

/** Löscht den Abschnitt und entfernt alle Zuordnungen darauf; die Projekte fallen zurück in „Ohne Abschnitt“. */
export function deleteSection(state: SectionsState, id: string): void {
  const index = state.sections.findIndex((section) => section.id === id)
  if (index >= 0) state.sections.splice(index, 1)
  for (const projectID of Object.keys(state.assign)) if (state.assign[projectID] === id) delete state.assign[projectID]
  if (state.order) delete state.order[id]
}

/** Ordnet ein Projekt zu; `undefined` hebt die Zuordnung auf. Unbekannte Abschnitts-Ids werden nicht gespeichert. */
export function assignProject(state: SectionsState, projectID: string, sectionID: string | undefined): void {
  dropFromOrders(state, projectID)
  if (sectionID === undefined || !state.sections.some((section) => section.id === sectionID)) {
    delete state.assign[projectID]
    return
  }
  state.assign[projectID] = sectionID
}

/** Entfernt ein Projekt aus allen manuellen Reihenfolgen (leere Listen entfallen). */
function dropFromOrders(state: SectionsState, projectID: string): void {
  if (!state.order) state.order = {}
  for (const key of Object.keys(state.order)) {
    const list = state.order[key]!
    if (!list.includes(projectID)) continue
    const next = list.filter((id) => id !== projectID)
    if (next.length > 0) state.order[key] = next
    else delete state.order[key]
  }
}

/**
 * Verschiebt ein Projekt in einen Abschnitt (oder `UNSORTED`) an die Position `index` der dort angezeigten Liste
 * `displayed` (ohne das Projekt gezählt). Die angezeigte Reihenfolge wird dabei als manuelle Reihenfolge gespeichert;
 * alte Einträge nicht (mehr) sichtbarer Projekte bleiben dahinter erhalten. Unbekannte Ziele ändern nichts.
 */
export function moveProject(state: SectionsState, projectID: string, target: string, index: number, displayed: readonly string[]): void {
  if (target !== UNSORTED && !state.sections.some((section) => section.id === target)) return
  const previous = Object.hasOwn(state.order ?? {}, target) ? state.order[target]! : []
  const list = displayed.filter((id) => id !== projectID)
  list.splice(Math.max(0, Math.min(index, list.length)), 0, projectID)
  const kept = previous.filter((id) => id !== projectID && !list.includes(id))
  dropFromOrders(state, projectID)
  state.order[target] = [...list, ...kept]
  if (target === UNSORTED) delete state.assign[projectID]
  else state.assign[projectID] = target
}

/** Setzt einen Abschnitt auf die Position `index` (in der Liste ohne ihn gezählt). */
export function moveSectionTo(state: SectionsState, id: string, index: number): void {
  const from = state.sections.findIndex((section) => section.id === id)
  if (from < 0) return
  const [section] = state.sections.splice(from, 1)
  state.sections.splice(Math.max(0, Math.min(index, state.sections.length)), 0, section!)
}

export function toggleCollapsed(state: SectionsState, id: string): void {
  if (id === UNSORTED) {
    state.unsortedCollapsed = !state.unsortedCollapsed
    return
  }
  const section = state.sections.find((item) => item.id === id)
  if (section) section.collapsed = !section.collapsed
}
