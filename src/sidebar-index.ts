// Sitzungsindex für die Seitenleiste: Sitzungs-Id → Projekt. Die Inbox der App füllt ihre Zeilen aus einer eigenen Abfrage
// (`inbox-sessions`), nicht aus dem App-Speicher; `data.session.get(id)` ist für solche Zeilen oft leer. Der Index lädt die
// Wurzelsitzungen selbst (ein Abruf, gecacht) und fehlende Einzelsitzungen per `session.get`. Rein, ohne Netz (Abruf injiziert).

export interface IndexEntry {
  id: string
  projectID: string
  parentID?: string
}

export interface IndexDeps {
  /** Wurzelsitzungen (neueste zuerst), ein Abruf. */
  fetchRoots(): Promise<readonly IndexEntry[]>
  /** Einzelne Sitzung; `undefined`, wenn unbekannt oder Fehler. */
  fetchOne(id: string): Promise<IndexEntry | undefined>
  now(): number
}

export const ROOTS_TTL = 30_000
export const MISS_TTL = 60_000
export const MAX_SINGLE = 20

export function createSessionIndex(deps: IndexDeps) {
  const entries = new Map<string, IndexEntry>()
  const misses = new Map<string, number>()
  let rootsAt: number | undefined
  let inflight: Promise<boolean> | undefined

  const missing = (ids: readonly string[]) => ids.filter((id) => !entries.has(id) && deps.now() - (misses.get(id) ?? -Infinity) >= MISS_TTL)

  async function load(ids: readonly string[]): Promise<boolean> {
    let changed = false
    const stale = rootsAt === undefined || deps.now() - rootsAt >= ROOTS_TTL
    // Die Wurzelliste nur holen, wenn sie veraltet ist oder Ids fehlen, die sie enthalten könnte (höchstens einmal je TTL).
    if (stale && (rootsAt === undefined || missing(ids).length > 0)) {
      const roots = await deps.fetchRoots().catch(() => undefined)
      if (roots) {
        rootsAt = deps.now()
        for (const entry of roots) {
          const known = entries.get(entry.id)
          if (!known || known.projectID !== entry.projectID || known.parentID !== entry.parentID) (entries.set(entry.id, entry), (changed = true))
        }
      }
    }
    // Rest (ältere Sitzungen, Archiv, Subagenten): einzeln, begrenzt, mit Negativ-Cache.
    const rest = missing(ids).slice(0, MAX_SINGLE)
    await Promise.all(
      rest.map(async (id) => {
        const entry = await deps.fetchOne(id).catch(() => undefined)
        if (entry) (entries.set(id, entry), (changed = true))
        else misses.set(id, deps.now())
      }),
    )
    return changed
  }

  return {
    get: (id: string) => entries.get(id),
    /** Stellt sicher, dass die Ids bekannt sind (soweit abrufbar). `true`, wenn sich etwas geändert hat. Gleichzeitige Aufrufe teilen sich einen Lauf. */
    ensure(ids: readonly string[]): Promise<boolean> {
      if (missing(ids).length === 0 && rootsAt !== undefined && deps.now() - rootsAt < ROOTS_TTL) return Promise.resolve(false)
      if (inflight) return inflight.then(() => (missing(ids).length ? this.ensure(ids) : false))
      inflight = load(ids).finally(() => {
        inflight = undefined
      })
      return inflight
    },
    size: () => entries.size,
    reset() {
      entries.clear()
      misses.clear()
      rootsAt = undefined
    },
  }
}
