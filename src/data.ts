import type { OpenCodeClient } from "@opencode/client"
import { buildOverview, type Overview, type ProjectLite, type SessionLite } from "./status.ts"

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
export async function loadOverview(client: OpenCodeClient, known: string[]): Promise<Overview> {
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

  return buildOverview({ sessions: [...sessions.values()], projects: list, running, waiting, limit: 3 })
}
