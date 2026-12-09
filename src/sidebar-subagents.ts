// Seitenleiste: Subagenten unter ihrer Haupt-Sitzung ein- und ausklappbar – reine Logik und Abruf ohne DOM.
//
// Daten: Ein `session.list` ohne `parentID` liefert Wurzeln UND Subagenten. Das spart eine Abfrage je Wurzel (und je Kind
// für die Enkel). Ein Subagent wird nie vor seiner Wurzel angelegt und nie vor seiner Anlage geändert; also gilt
// `updated(Kind) ≥ created(Wurzel)`. Die Liste ist nach `updated` absteigend sortiert, deshalb genügt es, so lange
// nachzublättern, bis die älteste geladene Sitzung älter ist als die älteste sichtbare Wurzel: Dann sind ALLE Kinder aller
// sichtbaren Wurzeln geladen (Abbruchkriterium `needsMore`).

export type SubStatus = "waiting" | "running" | "failed" | "done" | "idle"

export interface SubSession {
  id: string
  parentID?: string
  agent?: string
  title?: string
  outcome?: "succeeded" | "failed" | "interrupted"
  time: { created: number; updated: number; busy?: number; idle?: number; viewed?: number }
}

export interface SubNode {
  id: string
  parentID: string
  /** 1 = direktes Kind der Wurzel, 2 = Enkel, 3 = Urenkel. */
  depth: number
  agent?: string
  title?: string
  status: SubStatus
  created: number
  updated: number
  busy?: number
  /** Ende des letzten Laufs (ms), falls bekannt. */
  idle?: number
  /** Zuletzt angesehen (ms), falls bekannt. */
  viewed?: number
}

export const MAX_DEPTH = 3
export const MAX_OPEN = 200
export const MAX_PAGES = 10

/** Anzeigestatus: wartend vor laufend vor Ergebnis. */
export function statusOf(session: Pick<SubSession, "id" | "outcome">, state: { running: ReadonlySet<string>; waiting: ReadonlySet<string> }): SubStatus {
  if (state.waiting.has(session.id)) return "waiting"
  if (state.running.has(session.id)) return "running"
  if (session.outcome === "failed") return "failed"
  if (session.outcome === "succeeded") return "done"
  return "idle"
}

const RANK: Record<SubStatus, number> = { waiting: 0, running: 1, failed: 2, idle: 3, done: 3 }

/**
 * Subagenten-Bäume der gegebenen Wurzeln, als flache Liste in Anzeigereihenfolge (Eltern vor Kindern).
 * Geschwister: wartend, laufend, fehlgeschlagen, dann nach jüngster Änderung. Tiefer als `maxDepth` wird nicht gezeigt.
 * Kreise und Eltern ohne Wurzel werden abgefangen.
 */
export function buildSubTrees(
  sessions: readonly SubSession[],
  roots: Iterable<string>,
  state: { running: ReadonlySet<string>; waiting: ReadonlySet<string> },
  maxDepth = MAX_DEPTH,
): Map<string, SubNode[]> {
  const children = new Map<string, SubSession[]>()
  for (const session of sessions) {
    if (!session.parentID) continue
    const list = children.get(session.parentID) ?? []
    list.push(session)
    children.set(session.parentID, list)
  }
  const result = new Map<string, SubNode[]>()
  for (const root of roots) {
    const out: SubNode[] = []
    const seen = new Set<string>([root])
    const walk = (parent: string, depth: number) => {
      const kids = (children.get(parent) ?? [])
        .filter((kid) => !seen.has(kid.id))
        .map((kid) => ({ kid, status: statusOf(kid, state) }))
        .sort((a, b) => RANK[a.status] - RANK[b.status] || b.kid.time.updated - a.kid.time.updated)
      for (const { kid, status } of kids) {
        if (seen.has(kid.id)) continue
        seen.add(kid.id)
        out.push({ id: kid.id, parentID: parent, depth, agent: kid.agent, title: kid.title, status, created: kid.time.created, updated: kid.time.updated, busy: kid.time.busy, idle: kid.time.idle, viewed: kid.time.viewed })
        if (depth < maxDepth) walk(kid.id, depth + 1)
      }
    }
    walk(root, 1)
    if (out.length > 0) result.set(root, out)
  }
  return result
}

// ── Fertige ausblenden ─────────────────────────────────────────────

/** Fertige (erfolgreich/ruhend) bleiben höchstens so lange sichtbar. */
export const DONE_VISIBLE_MS = 10 * 60_000

/** Zeitpunkt, ab dem ein Knoten als „fertig“ gilt: Ende des Laufs, sonst letzte Änderung. */
const finishedAt = (node: Pick<SubNode, "idle" | "updated">) => node.idle ?? node.updated

/**
 * Ist ein Subagent noch sichtbar?
 * - wartend und laufend: immer
 * - fehlgeschlagen: bis angesehen (der Subagent selbst oder die Haupt-Sitzung nach dem Fehler)
 * - fertig/ruhend: bis angesehen, höchstens `DONE_VISIBLE_MS` nach dem Ende
 * `rootViewed`: wann die Haupt-Sitzung zuletzt angesehen wurde.
 */
export function isVisible(node: SubNode, now: number, rootViewed?: number): boolean {
  if (node.status === "waiting" || node.status === "running") return true
  const end = finishedAt(node)
  const seen = Math.max(node.viewed ?? 0, rootViewed ?? 0) >= end
  if (node.status === "failed") return !seen
  return !seen && now - end < DONE_VISIBLE_MS
}

/**
 * Teilt die Knoten einer Haupt-Sitzung in sichtbare und ausgeblendete. Ein Elternknoten bleibt sichtbar, solange eines
 * seiner Kinder sichtbar ist (sonst hinge das Kind ohne Bezug). `showAll`: alles zeigen („+ N fertig“ angeklickt).
 */
export function splitVisible(nodes: readonly SubNode[], now: number, rootViewed?: number, showAll = false): { shown: SubNode[]; hidden: number } {
  if (showAll) return { shown: [...nodes], hidden: 0 }
  const keep = new Set(nodes.filter((node) => isVisible(node, now, rootViewed)).map((node) => node.id))
  const byID = new Map(nodes.map((node) => [node.id, node]))
  for (const id of [...keep]) {
    let parent = byID.get(id)?.parentID
    while (parent && byID.has(parent) && !keep.has(parent)) (keep.add(parent), (parent = byID.get(parent)!.parentID))
  }
  const shown = nodes.filter((node) => keep.has(node.id))
  return { shown, hidden: nodes.length - shown.length }
}

export interface Summary {
  total: number
  running: number
  waiting: number
  failed: number
}

export function summarize(nodes: readonly SubNode[]): Summary {
  return {
    total: nodes.length,
    running: nodes.filter((node) => node.status === "running").length,
    waiting: nodes.filter((node) => node.status === "waiting").length,
    failed: nodes.filter((node) => node.status === "failed").length,
  }
}

/** „3 Subagenten · 1 läuft · 1 wartet“. `plural(key, count)` kommt aus der App-Sprache (Schlüssel: sub.count, sub.running, waiting, sub.failed). */
export function summaryText(summary: Summary, plural: (key: string, count: number) => string): string {
  const parts = [plural("sub.count", summary.total)]
  if (summary.running > 0) parts.push(plural("sub.running", summary.running))
  if (summary.waiting > 0) parts.push(plural("waiting", summary.waiting))
  if (summary.failed > 0) parts.push(plural("sub.failed", summary.failed))
  return parts.join(" · ")
}

/** Wichtigster Zustand für den Punkt am Schalter: wartend vor laufend vor fehlgeschlagen vor ruhend. */
export const summaryStatus = (summary: Summary): SubStatus => (summary.waiting > 0 ? "waiting" : summary.running > 0 ? "running" : summary.failed > 0 ? "failed" : "idle")

// ── Zustand (aufgeklappt) ──────────────────────────────────────────

/** Macht aus beliebigen gespeicherten Daten eine Liste von Sitzungs-Ids (ohne Doppelte, höchstens `MAX_OPEN`, die jüngsten bleiben). */
export function normalizeOpen(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const list: string[] = []
  for (const item of raw) {
    if (typeof item !== "string" || !item || seen.has(item)) continue
    seen.add(item)
    list.push(item)
  }
  return list.slice(-MAX_OPEN)
}

/** Schaltet eine Sitzung um (rein): auf → hinten angehängt, zu → entfernt; begrenzt auf `MAX_OPEN`. */
export function toggleOpen(list: readonly string[], id: string): string[] {
  const clean = normalizeOpen(list)
  return clean.includes(id) ? clean.filter((item) => item !== id) : [...clean, id].slice(-MAX_OPEN)
}

// ── Abruf ──────────────────────────────────────────────────────────

/** Muss noch eine Seite geladen werden? Ja, solange die älteste geladene Änderung nicht älter ist als die älteste sichtbare Wurzel. */
export const needsMore = (oldestUpdated: number, minCreated: number, hasCursor: boolean): boolean => hasCursor && oldestUpdated >= minCreated

export interface Page {
  data: readonly SubSession[]
  cursor: { next?: string | null }
}

export interface Loaded {
  sessions: SubSession[]
  /** Älteste geladene Änderung; `-Infinity`, wenn alles geladen ist. */
  floor: number
  pages: number
}

/** Blättert, bis alle Kinder der Wurzeln mit `created ≥ minCreated` geladen sind (höchstens `maxPages`). */
export async function loadSessions(fetchPage: (cursor: string | undefined) => Promise<Page>, minCreated: number, maxPages = MAX_PAGES): Promise<Loaded> {
  const seen = new Map<string, SubSession>()
  let cursor: string | undefined
  let floor = -Infinity
  let pages = 0
  while (pages < maxPages) {
    const page = await fetchPage(cursor)
    pages++
    let added = 0
    for (const session of page.data) {
      if (seen.has(session.id)) continue
      seen.set(session.id, session)
      added++
    }
    const next = typeof page.cursor.next === "string" && page.cursor.next ? page.cursor.next : undefined
    const oldest = page.data.length ? Math.min(...page.data.map((session) => session.time.updated)) : -Infinity
    if (!next || added === 0) {
      floor = -Infinity
      break
    }
    floor = oldest
    cursor = next
    if (!needsMore(oldest, minCreated, true)) break
  }
  return { sessions: [...seen.values()], floor, pages }
}

export interface LoaderDeps {
  fetchPage(cursor: string | undefined): Promise<Page>
  /** Laufende Sitzungen laut globaler API. */
  active(): Promise<string[]>
  /** Laufende Sitzungen laut App-Speicher (sofort, ohne Netz). */
  storeRunning(): string[]
  /** Sitzungen mit offener Freigabe/Rückfrage laut App-Speicher. */
  waitingKnown(): string[]
  /** Prüft laufende Sitzungen per API auf offene Freigaben/Rückfragen; gibt die wartenden zurück. */
  checkWaiting(ids: string[]): Promise<string[]>
  /** Anlagezeit einer Wurzel aus dem App-Speicher; `undefined`, wenn unbekannt. */
  rootCreated(id: string): number | undefined
  now(): number
}

export const TTL_IDLE = 60_000
export const TTL_RUNNING = 10_000

/** Abrufdienst: ein Cache für alle sichtbaren Wurzeln; lädt neu bei Ablauf (60 s, mit laufenden 10 s), bei Zwang oder wenn eine ältere Wurzel sichtbar wird. */
export function createSubagentLoader(deps: LoaderDeps) {
  let visible: string[] = []
  let cache: { at: number; loaded: Loaded; running: Set<string>; waiting: Set<string> } | undefined
  let inflight: Promise<Map<string, SubNode[]>> | undefined
  let latest: Map<string, SubNode[]> = new Map()

  /** Älteste Anlagezeit der sichtbaren Wurzeln. Ist eine unbekannt, wird bis zum Seitenlimit alles geladen (0). */
  const minCreated = () => (visible.length === 0 ? undefined : Math.min(...visible.map((id) => deps.rootCreated(id) ?? 0)))

  async function reload(floorNeed: number): Promise<void> {
    const loaded = await loadSessions((cursor) => deps.fetchPage(cursor), floorNeed)
    const running = new Set([...(await deps.active().catch(() => [] as string[])), ...deps.storeRunning()])
    const waiting = new Set(deps.waitingKnown())
    // Nur laufende Nachfahren sichtbarer Wurzeln auf offene Freigaben prüfen (selten und klein).
    const state = { running, waiting }
    const trees = buildSubTrees(loaded.sessions, visible, state)
    const candidates = [...trees.values()].flat().filter((node) => running.has(node.id) && !waiting.has(node.id)).map((node) => node.id)
    if (candidates.length) for (const id of await deps.checkWaiting(candidates).catch(() => [] as string[])) waiting.add(id)
    cache = { at: deps.now(), loaded, running, waiting }
  }

  async function compute(force: boolean): Promise<Map<string, SubNode[]>> {
    const need = minCreated()
    if (need === undefined) return (latest = new Map())
    const ttl = cache && cache.running.size > 0 ? TTL_RUNNING : TTL_IDLE
    const stale = !cache || force || deps.now() - cache.at >= ttl || need < cache.loaded.floor
    if (stale) await reload(need)
    // Status laufender/wartender Sitzungen aus dem App-Speicher ist immer frisch.
    const running = new Set([...cache!.running, ...deps.storeRunning()])
    const waiting = new Set([...cache!.waiting, ...deps.waitingKnown()])
    latest = buildSubTrees(cache!.loaded.sessions, visible, { running, waiting })
    return latest
  }

  return {
    /** Sichtbare Wurzeln setzen. Gibt `true` zurück, wenn sich die Menge geändert hat. */
    setVisible(ids: readonly string[]): boolean {
      const next = [...new Set(ids)].sort()
      const same = next.length === visible.length && next.every((id, index) => id === [...visible].sort()[index])
      visible = [...next]
      return !same
    },
    /** Neu berechnen; gleichzeitige Aufrufe teilen sich einen Lauf. `force` überspringt den Cache. */
    refresh(force = false): Promise<Map<string, SubNode[]>> {
      if (inflight) return inflight
      inflight = compute(force).finally(() => {
        inflight = undefined
      })
      return inflight
    },
    current: () => latest,
    reset() {
      cache = undefined
      latest = new Map()
    },
  }
}
