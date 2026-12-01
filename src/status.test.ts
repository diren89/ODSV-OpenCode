import assert from "node:assert/strict"
import { test } from "node:test"
import { buildOverview, isUnread, tildePath, type SessionLite } from "./status.ts"

const session = (id: string, extra: Partial<SessionLite> = {}): SessionLite => ({
  id,
  projectID: "p1",
  title: id,
  time: { created: 1, updated: 100 },
  ...extra,
})
const project = { id: "p1", canonical: "/Users/x/Dokumente/Shop" }
const run = (sessions: SessionLite[], extra: { running?: string[]; waiting?: string[]; limit?: number } = {}) =>
  buildOverview({ sessions, projects: [project], running: extra.running ?? [], waiting: extra.waiting ?? [], limit: extra.limit })
const status = (sessions: SessionLite[], extra = {}, id = "a") =>
  run(sessions, extra).groups[0]!.shown.find((entry) => entry.id === id)?.status

test("wartet: offene Freigabe oder Rückfrage", () => {
  assert.equal(status([session("a")], { waiting: ["a"], running: ["a"] }), "waiting")
})

test("läuft", () => {
  assert.equal(status([session("a")], { running: ["a"] }), "running")
})

test("fertig, ungelesen: viewed fehlt oder älter als idle", () => {
  assert.equal(status([session("a", { outcome: "succeeded", time: { created: 1, updated: 100, idle: 90 } })]), "unread")
  assert.equal(
    status([session("a", { outcome: "failed", time: { created: 1, updated: 100, idle: 90, viewed: 50 } })]),
    "unread",
  )
})

test("gelesen: viewed nach idle, oder kein outcome", () => {
  assert.equal(
    status([session("a", { outcome: "succeeded", time: { created: 1, updated: 100, idle: 90, viewed: 95 } })]),
    "idle",
  )
  assert.equal(isUnread(session("a")), false)
})

test("Subagent wartet: wird der Eltern-Sitzung zugerechnet, Subagent bleibt ausgeblendet", () => {
  const sessions = [session("a"), session("sub", { parentID: "a" }), session("subsub", { parentID: "sub" })]
  const overview = run(sessions, { waiting: ["subsub"], running: ["subsub"] })
  assert.deepEqual(overview.groups[0]!.shown.map((entry) => entry.id), ["a"])
  assert.equal(overview.groups[0]!.shown[0]!.status, "waiting")
  assert.equal(overview.groups[0]!.shown[0]!.via, "subsub")
  assert.equal(overview.waitingCount, 1)
})

test("Subagent läuft: Eltern-Sitzung läuft", () => {
  assert.equal(status([session("a"), session("sub", { parentID: "a" })], { running: ["sub"] }), "running")
})

test("Gruppen: wartende Projekte zuerst, Limit mit Rest, Projektname = letzter Pfadteil", () => {
  const sessions = [
    session("a", { projectID: "p2", time: { created: 1, updated: 500 } }),
    ...Array.from({ length: 7 }, (_, i) => session(`s${i}`, { time: { created: 1, updated: 100 + i } })),
  ]
  const overview = buildOverview({
    sessions,
    projects: [project, { id: "p2", canonical: "/Users/x/Neu" }],
    running: [],
    waiting: ["s0"],
    limit: 5,
  })
  assert.equal(overview.groups[0]!.name, "Shop")
  assert.equal(overview.groups[0]!.shown.length, 5)
  assert.equal(overview.groups[0]!.more, 2)
  assert.equal(overview.groups[0]!.shown[0]!.id, "s0")
  assert.equal(overview.groups[1]!.name, "Neu")
  assert.deepEqual(overview.waiting.map((entry) => entry.id), ["s0"])
})

import { homeStatusCss } from "./gui/style.ts"
test("active listet alle nicht-idle Wurzeln; homeStatusCss markiert sie", () => {
  const t = { created: 1, updated: 5 }
  const o = buildOverview({
    sessions: [
      { id: "ses_a", projectID: "p", time: t },
      { id: "ses_b", projectID: "p", time: t },
      { id: "ses_c", projectID: "p", time: { ...t, idle: 5 }, outcome: "succeeded" },
    ],
    projects: [],
    running: ["ses_a"],
    waiting: [],
  })
  assert.deepEqual(o.active.map((e) => `${e.id}:${e.status}`).sort(), ["ses_a:running", "ses_c:unread"])
  const out = homeStatusCss([...o.active, { id: 'x"]{}', status: "running" }])
  assert.match(out, /data-session-id="ses_a"/)
  assert.doesNotMatch(out, /x"\]/)
})

test("Gruppen: Zähler, Ordner, Gesamtzahl und letzte Aktivität", () => {
  const sessions = [
    session("a", { time: { created: 1, updated: 100 } }),
    session("b", { time: { created: 1, updated: 200 } }),
    session("c", { outcome: "failed", time: { created: 1, updated: 300, idle: 300 } }),
    session("d", { time: { created: 1, updated: 50 } }),
  ]
  const overview = buildOverview({
    sessions,
    projects: [{ ...project, time: { active: 900 } }],
    running: ["b"],
    waiting: ["a"],
    limit: 3,
  })
  const g = overview.groups[0]!
  assert.deepEqual([g.total, g.waiting, g.running, g.unread, g.shown.length, g.more], [4, 1, 1, 1, 3, 1])
  assert.equal(g.directory, "/Users/x/Dokumente/Shop")
  // Neueste Sitzung zählt, nicht project.time.active (springt schon beim Abfragen).
  assert.equal(g.activeAt, 300)
})

test("activeAt: ohne Sitzungen gilt project.time.active", () => {
  const overview = buildOverview({ sessions: [], projects: [{ ...project, time: { active: 900 } }], running: [], waiting: [] })
  assert.equal(overview.groups.length, 0)
})

test("tildePath ersetzt den Home-Ordner", () => {
  assert.equal(tildePath("/Users/anna/Dokumente/Shop"), "~/Dokumente/Shop")
  assert.equal(tildePath("/Users/anna"), "~")
  assert.equal(tildePath("/home/bob/x"), "~/x")
  assert.equal(tildePath("C:\\Users\\bob\\x"), "~\\x")
  assert.equal(tildePath("/opt/x"), "/opt/x")
  assert.equal(tildePath("/Users/anna2x"), "~")
})
