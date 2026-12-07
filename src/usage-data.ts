// Datenschicht der Token-Seite: Statistik-Aufrufe mit Promise-Cache und begrenzter Parallelität.
// Vergangene Tage sind unveränderlich und bleiben dauerhaft im Speicher; Bereiche, die heute enthalten, verfallen nach 60 s.
import type { OpenCodeClient } from "@opencode/client"
import {
  dateKey,
  dayRange,
  dayStart,
  previousDays,
  emptyStats,
  isFuture,
  rangeOf,
  sumStats,
  type DayStats,
  type Range,
  type SessionUsage,
  type StatsLite,
} from "./usage.ts"

export const TODAY_TTL = 60_000
const PROJECTS_TTL = 5 * 60_000

/** Lässt höchstens `limit` Aufgaben gleichzeitig laufen. */
export function createLimiter(limit: number) {
  let active = 0
  const queue: (() => void)[] = []
  const next = () => {
    while (active < limit && queue.length > 0) queue.shift()!()
  }
  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push(() => {
        active++
        task().then(resolve, reject).finally(() => {
          active--
          next()
        })
      })
      next()
    })
}

/** Cache für Promises: gleiche Schlüssel laufen nie doppelt; Fehler werden nicht gemerkt; `ttl` = Infinity für Unveränderliches. */
export function createPromiseCache(options: { concurrency?: number; now?: () => number } = {}) {
  const run = createLimiter(options.concurrency ?? 6)
  const now = options.now ?? Date.now
  const entries = new Map<string, { at: number; ttl: number; promise: Promise<unknown> }>()
  return {
    get<T>(key: string, load: () => Promise<T>, ttl: number): Promise<T> {
      const known = entries.get(key)
      if (known && now() - known.at < known.ttl) return known.promise as Promise<T>
      const promise = run(load)
      const entry = { at: now(), ttl, promise }
      entries.set(key, entry)
      promise.catch(() => {
        if (entries.get(key) === entry) entries.delete(key)
      })
      return promise
    },
    size: () => entries.size,
    /** Verwirft einen Eintrag, damit der nächste Zugriff neu lädt (für „jetzt aktualisieren“). */
    drop: (key: string) => entries.delete(key),
    clear: () => entries.clear(),
  }
}

type Raw = Awaited<ReturnType<OpenCodeClient["experimental"]["session"]["stats"]>>
export const toLite = (raw: Raw): StatsLite => ({
  sessions: raw.sessions,
  subagents: raw.subagents,
  prompts: raw.prompts,
  steps: raw.steps,
  tokens: raw.tokens,
  cost: raw.cost,
  models: raw.models.map((item) => ({ model: item.model, steps: item.steps, tokens: item.tokens, cost: item.cost })),
})

export interface ProjectUsage {
  id: string
  name: string
  stats: StatsLite
}

export interface UsageData {
  asOf: Date
  days: DayStats[]
  range: Range
  /** Gesamtstatistik des Zeitraums (eigener Aufruf: Sitzungen/Anfragen lassen sich nicht aus Tageswerten addieren). */
  whole: StatsLite
  previous: StatsLite
  previousRange: Range
  /** Nur bei „Alle Projekte“. */
  projects: ProjectUsage[]
  sessions: SessionUsage[]
}

export interface ProjectRef {
  id: string
  name: string
  /** Wurzelordner (für den Projektbaum). */
  canonical: string
}

export function createUsageLoader(client: OpenCodeClient, timezone: string, now: () => Date = () => new Date()) {
  const cache = createPromiseCache({ concurrency: 6 })

  const stats = (range: Range, project: string | undefined, fresh = false): Promise<StatsLite> => {
    const today = dayStart(now()).getTime()
    if (fresh) cache.drop(`stats|${range.from}|${range.to}|${project ?? ""}`)
    return cache.get(
      `stats|${range.from}|${range.to}|${project ?? ""}`,
      () => client.experimental.session.stats({ from: range.from, to: range.to, project, timezone, tools: "none" }).then(toLite),
      range.to >= today ? TODAY_TTL : Infinity,
    )
  }

  const projects = (): Promise<ProjectRef[]> =>
    cache.get(
      "projects",
      () =>
        client.project.list().then((list) =>
          list
            .filter((project) => project.time.archived === undefined)
            .map((project) => ({
              id: project.id,
              name: project.name || project.canonical.split(/[\\/]/).filter(Boolean).pop() || project.id,
              canonical: project.canonical,
            })),
        ),
      PROJECTS_TTL,
    )

  const sessions = (project: string | undefined): Promise<SessionUsage[]> =>
    cache.get(
      `sessions|${project ?? ""}`,
      async () => {
        const seen = new Map<string, SessionUsage>()
        let cursor: string | undefined
        for (let page = 0; page < 20; page++) {
          const result = await client.session.list({ limit: 1000, project, cursor })
          let added = 0
          for (const info of result.data) {
            if (seen.has(info.id)) continue
            added++
            seen.set(info.id, {
              id: info.id,
              parentID: info.parentID,
              projectID: info.projectID,
              agent: info.agent,
              title: info.title,
              cost: info.cost,
              tokens: info.tokens,
              time: { created: info.time.created, updated: info.time.updated },
            })
          }
          const next = result.cursor.next
          cursor = typeof next === "string" ? next : undefined
          if (added === 0 || !cursor) break
        }
        return [...seen.values()]
      },
      TODAY_TTL,
    )

  return {
    /** Gesamtstatistik eines Bereichs (ein Aufruf). Bereiche ohne heute bleiben dauerhaft im Cache; `fresh` lädt neu. */
    stats,
    /** `compare`: Tage des Vorzeitraums; ohne Angabe gleich viele Tage unmittelbar davor. */
    /**
     * `project`: ein Projekt, mehrere (Hauptprojekt samt seiner Unterprojekte: die Werte werden addiert, höchstens 6
     * Aufrufe gleichzeitig dank gemeinsamer Warteschlange) oder `undefined` für alle.
     */
    async load(days: readonly Date[], project: string | readonly string[] | undefined, compare?: readonly Date[]): Promise<UsageData> {
      const range = rangeOf(days)
      const previousRange = rangeOf(compare ?? previousDays(days))
      const ids = project === undefined ? undefined : typeof project === "string" ? [project] : [...project]
      const list = ids ? [] : await projects()
      // Mehrere Projekte: je Projekt ein Aufruf, Summe. Ein Projekt: wie bisher.
      const total = async (r: Range): Promise<StatsLite> => (ids ? sumStats(await Promise.all(ids.map((id) => stats(r, id)))) : stats(r, undefined))
      const [whole, previous, perDay, byProject, all] = await Promise.all([
        total(range),
        total(previousRange),
        Promise.all(
          days.map((date) =>
            // Künftige Tage (Rest der laufenden Woche) sind leer und werden nicht abgefragt.
            isFuture(date, now())
              ? Promise.resolve<DayStats>({ date, stats: emptyStats() })
              : total(dayRange(date)).then((s): DayStats => ({ date, stats: s })),
          ),
        ),
        Promise.all(list.map((ref) => stats(range, ref.id).then((s): ProjectUsage => ({ id: ref.id, name: ref.name, stats: s })))),
        ids ? Promise.all(ids.map((id) => sessions(id))).then((lists) => lists.flat()) : sessions(undefined),
      ])
      return { asOf: now(), days: perDay, range, whole, previous, previousRange, projects: byProject, sessions: all }
    },
    projects,
    /** Für Tests und „Neu laden“. */
    clear: () => cache.clear(),
  }
}

export const dayLabel = (date: Date, locale: string) =>
  new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" }).format(date)
export { dateKey }
