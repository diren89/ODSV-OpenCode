// Git-Infos je Ordner: kleiner Cache mit begrenzter Parallelität – keine Abhängigkeit zu Host oder UI.

export type Entry<T> = { state: "loading" } | { state: "ready"; value: T; at: number } | { state: "error"; at: number }

export interface VcsCacheOptions {
  /** Gültigkeit eines Ergebnisses (ms). Standard 60 s. Fehler gelten ebenso lange (kein Dauerfeuer). */
  ttl?: number
  /** Gleichzeitige Abfragen. Standard 4. */
  concurrency?: number
  now?: () => number
  /**
   * Eigene Frische-Regel für fertige Ergebnisse (Fehler gelten weiter `ttl`): `at` = Zeitpunkt des Ladens.
   * Beispiel: vergangene, unveränderliche Daten ewig frisch.
   */
  isFresh?: (key: string, at: number, now: number) => boolean
  /** Wird nach jedem abgeschlossenen Laden aufgerufen. */
  onChange?: () => void
}

export function createVcsCache<T>(load: (key: string) => Promise<T>, options: VcsCacheOptions = {}) {
  const ttl = options.ttl ?? 60_000
  const limit = options.concurrency ?? 4
  const now = options.now ?? Date.now
  const entries = new Map<string, Entry<T>>()
  const queue: string[] = []
  let running = 0
  let disposed = false

  /** Schlüssel in der Warteschlange oder in Arbeit. */
  const pending = new Set<string>()
  const fresh = (key: string, entry: Entry<T> | undefined) => {
    if (!entry || entry.state === "loading") return false
    if (entry.state === "ready" && options.isFresh) return options.isFresh(key, entry.at, now())
    return now() - entry.at < ttl
  }

  const pump = () => {
    while (!disposed && running < limit && queue.length > 0) {
      const key = queue.shift()!
      running++
      void load(key)
        .then(
          (value): Entry<T> => ({ state: "ready", value, at: now() }),
          (): Entry<T> => ({ state: "error", at: now() }),
        )
        .then((entry) => {
          running--
          pending.delete(key)
          if (disposed) return
          entries.set(key, entry)
          options.onChange?.()
          pump()
        })
    }
  }

  return {
    /** Letzter bekannter Stand (auch abgelaufen: lieber alt anzeigen als flackern). */
    peek: (key: string): Entry<T> | undefined => entries.get(key),
    /** Stößt das Laden aller Schlüssel an, die fehlen oder abgelaufen sind. Läuft nie doppelt. */
    request(keys: Iterable<string>) {
      for (const key of new Set(keys)) {
        const entry = entries.get(key)
        if (pending.has(key) || fresh(key, entry)) continue
        // Abgelaufene Werte bleiben sichtbar, bis das Ergebnis da ist.
        if (!entry) entries.set(key, { state: "loading" })
        pending.add(key)
        queue.push(key)
      }
      pump()
    },
    dispose() {
      disposed = true
      entries.clear()
      pending.clear()
      queue.length = 0
    },
  }
}
