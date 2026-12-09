import assert from "node:assert/strict"
import { test } from "node:test"
import {
  buildSubTrees,
  createSubagentLoader,
  loadSessions,
  MAX_OPEN,
  needsMore,
  normalizeOpen,
  statusOf,
  summarize,
  summaryStatus,
  summaryText,
  toggleOpen,
  type Page,
  type SubSession,
} from "./sidebar-subagents.ts"
import { BASE, GROUP_STEP, planSection, ROW_STEP, type ProjectLookup, type RowInput } from "./sidebar-groups.ts"

// Alle Ids, Titel und Namen sind erfunden.
const s = (id: string, parentID: string | undefined, updated: number, extra: Partial<SubSession> = {}): SubSession => ({ id, parentID, time: { created: updated - 5, updated }, ...extra })
const none = { running: new Set<string>(), waiting: new Set<string>() }

const sessions = [
  s("root", undefined, 100),
  s("a", "root", 90, { agent: "implementer", title: "Bauen" }),
  s("b", "root", 95, { agent: "scout", title: "Suchen", outcome: "succeeded" }),
  s("a1", "a", 80, { agent: "scout" }),
  s("a1x", "a1", 70),
  s("a1xx", "a1x", 60), // Tiefe 4: wird nicht gezeigt
  s("other", undefined, 50),
  s("o1", "other", 40),
]

test("Status: wartend vor laufend vor Ergebnis", () => {
  const state = { running: new Set(["r", "w"]), waiting: new Set(["w"]) }
  assert.equal(statusOf({ id: "w" }, state), "waiting")
  assert.equal(statusOf({ id: "r" }, state), "running")
  assert.equal(statusOf({ id: "f", outcome: "failed" }, state), "failed")
  assert.equal(statusOf({ id: "d", outcome: "succeeded" }, state), "done")
  assert.equal(statusOf({ id: "i", outcome: "interrupted" }, state), "idle")
  assert.equal(statusOf({ id: "i" }, state), "idle")
})

test("Baum: Kinder je Wurzel, Eltern vor Kindern, Tiefe, höchstens 3 Ebenen", () => {
  const trees = buildSubTrees(sessions, ["root", "other", "ohne-kinder"], none)
  assert.deepEqual([...trees.keys()], ["root", "other"], "Wurzel ohne Subagenten hat keinen Eintrag")
  const nodes = trees.get("root")!
  assert.deepEqual(nodes.map((n) => `${n.id}:${n.depth}`), ["b:1", "a:1", "a1:2", "a1x:3"])
  assert.equal(nodes.find((n) => n.id === "a1xx"), undefined, "Tiefe 4 entfällt")
  assert.equal(nodes.find((n) => n.id === "a1")!.parentID, "a")
  assert.equal(trees.get("other")!.length, 1)
})

test("Baum: Geschwister nach Status (wartend, laufend, fehlgeschlagen), dann jüngste Änderung", () => {
  const list = [s("r", undefined, 100), s("k1", "r", 10), s("k2", "r", 20), s("k3", "r", 30, { outcome: "failed" }), s("k4", "r", 5), s("k5", "r", 1)]
  const nodes = buildSubTrees(list, ["r"], { running: new Set(["k4"]), waiting: new Set(["k5"]) }).get("r")!
  assert.deepEqual(nodes.map((n) => n.id), ["k5", "k4", "k3", "k2", "k1"])
  assert.deepEqual(nodes.map((n) => n.status), ["waiting", "running", "failed", "idle", "idle"])
})

test("Baum: Kreise und Eltern, die auf sich selbst zeigen, brechen nicht ab", () => {
  const list = [s("r", undefined, 100), s("x", "y", 1), s("y", "x", 2), s("z", "z", 3), s("k", "r", 4)]
  const trees = buildSubTrees(list, ["r"], none)
  assert.deepEqual(trees.get("r")!.map((n) => n.id), ["k"])
})

test("Zähltext: „3 Subagenten · 1 läuft · 1 wartet“, nur Vorhandenes; Punktstatus wartend vor laufend", () => {
  const plural = (key: string, count: number) => `${count}×${key}`
  const nodes = buildSubTrees(sessions, ["root"], { running: new Set(["a"]), waiting: new Set(["a1"]) }).get("root")!
  const summary = summarize(nodes)
  assert.deepEqual(summary, { total: 4, running: 1, waiting: 1, failed: 0 })
  assert.equal(summaryText(summary, plural), "4×sub.count · 1×sub.running · 1×waiting")
  assert.equal(summaryText({ total: 2, running: 0, waiting: 0, failed: 0 }, plural), "2×sub.count")
  assert.equal(summaryText({ total: 2, running: 0, waiting: 0, failed: 1 }, plural), "2×sub.count · 1×sub.failed")
  assert.equal(summaryStatus(summary), "waiting")
  assert.equal(summaryStatus({ total: 1, running: 1, waiting: 0, failed: 0 }), "running")
  assert.equal(summaryStatus({ total: 1, running: 0, waiting: 0, failed: 0 }), "idle")
})

test("Zustand: tolerant (Müll, Doppelte), höchstens 200 Einträge (die jüngsten bleiben); Umschalten", () => {
  assert.deepEqual(normalizeOpen(undefined), [])
  assert.deepEqual(normalizeOpen("x"), [])
  assert.deepEqual(normalizeOpen(["a", "a", 5, "", "b"]), ["a", "b"])
  const many = Array.from({ length: 250 }, (_, i) => `s${i}`)
  const clean = normalizeOpen(many)
  assert.equal(clean.length, MAX_OPEN)
  assert.equal(clean[0], "s50")
  assert.deepEqual(toggleOpen(["a"], "b"), ["a", "b"])
  assert.deepEqual(toggleOpen(["a", "b"], "a"), ["b"])
  assert.equal(toggleOpen(many, "neu").length, MAX_OPEN)
  assert.equal(toggleOpen(many, "neu").at(-1), "neu")
})

// ── Blättern ───────────────────────────────────────────────────────

test("Blättern: hört auf, sobald die älteste geladene Änderung älter ist als die älteste sichtbare Wurzel", async () => {
  const all = Array.from({ length: 30 }, (_, i) => s(`n${i}`, undefined, 1000 - i * 10)) // absteigend nach updated
  const calls: (string | undefined)[] = []
  const fetchPage = async (cursor: string | undefined): Promise<Page> => {
    calls.push(cursor)
    const start = cursor ? Number(cursor) : 0
    const data = all.slice(start, start + 10)
    return { data, cursor: { next: start + 10 < all.length ? String(start + 10) : null } }
  }
  const loaded = await loadSessions(fetchPage, 850)
  assert.equal(loaded.pages, 2, "Seite 1 reicht bis 910, Seite 2 bis 810 (< 850) → Ende")
  assert.equal(loaded.sessions.length, 20)
  const everything = await loadSessions(fetchPage, 0)
  assert.equal(everything.pages, 3)
  assert.equal(everything.floor, -Infinity, "alles geladen")
  assert.equal(everything.sessions.length, 30)
  assert.equal((await loadSessions(fetchPage, 0, 1)).pages, 1, "Seitenlimit")
  assert.equal(needsMore(500, 400, true), true)
  assert.equal(needsMore(300, 400, true), false)
  assert.equal(needsMore(500, 400, false), false)
})

test("Blättern: leere oder wiederholte Seite bricht ab (kein Endlosblättern)", async () => {
  let n = 0
  const loaded = await loadSessions(async () => (++n, { data: [s("x", undefined, 5)], cursor: { next: "gleich" } }), 0)
  assert.ok(loaded.pages <= 2)
  assert.equal(n, loaded.pages)
})

// ── Abrufdienst ────────────────────────────────────────────────────

function harness(over: { running?: string[]; waiting?: string[]; checked?: string[] } = {}) {
  let time = 1_000_000
  const calls = { pages: 0, active: 0, check: 0 }
  const store = { running: [...(over.running ?? [])], waiting: [...(over.waiting ?? [])] }
  const loader = createSubagentLoader({
    fetchPage: async () => (calls.pages++, { data: sessions, cursor: {} }),
    active: async () => (calls.active++, [...store.running]),
    storeRunning: () => [...store.running],
    waitingKnown: () => [...store.waiting],
    checkWaiting: async (ids) => (calls.check++, ids.filter((id) => (over.checked ?? []).includes(id))),
    rootCreated: (id) => (id === "root" ? 95 : id === "other" ? 45 : undefined),
    now: () => time,
  })
  return { loader, calls, store, advance: (ms: number) => (time += ms) }
}

test("Dienst: ohne sichtbare Wurzeln kein Abruf; mit Wurzeln ein Abruf, danach Cache (60 s, mit Laufenden 10 s)", async () => {
  const h = harness()
  assert.equal((await h.loader.refresh()).size, 0)
  assert.equal(h.calls.pages, 0)
  h.loader.setVisible(["root"])
  const trees = await h.loader.refresh()
  assert.equal(trees.get("root")!.length, 4)
  assert.equal(h.calls.pages, 1)
  h.advance(59_000)
  await h.loader.refresh()
  assert.equal(h.calls.pages, 1, "innerhalb von 60 s aus dem Cache")
  h.advance(2_000)
  await h.loader.refresh()
  assert.equal(h.calls.pages, 2, "danach neu")
})

test("Dienst: mit laufenden Sitzungen gilt die kürzere Frist (10 s); Zwang lädt sofort", async () => {
  const h = harness({ running: ["a"] })
  h.loader.setVisible(["root"])
  await h.loader.refresh()
  h.advance(11_000)
  await h.loader.refresh()
  assert.equal(h.calls.pages, 2)
  await h.loader.refresh(true)
  assert.equal(h.calls.pages, 3)
})

test("Dienst: Status aus dem App-Speicher ist sofort frisch (ohne neuen Abruf); wartend per Prüfung laufender Nachfahren", async () => {
  const h = harness({ checked: ["a1"] })
  h.loader.setVisible(["root"])
  await h.loader.refresh()
  h.store.running.push("a1")
  const pages = h.calls.pages
  const trees = await h.loader.refresh()
  assert.equal(h.calls.pages, pages, "kein neuer Seitenabruf")
  assert.equal(trees.get("root")!.find((n) => n.id === "a1")!.status, "running")
  const h2 = harness({ running: ["a1"], checked: ["a1"] })
  h2.loader.setVisible(["root"])
  const waiting = await h2.loader.refresh()
  assert.equal(waiting.get("root")!.find((n) => n.id === "a1")!.status, "waiting", "offene Freigabe über die Prüfung erkannt")
  assert.equal(h2.calls.check, 1)
})

test("Dienst: gleichzeitige Aufrufe teilen sich einen Lauf; Sichtbarkeitsänderung wird gemeldet", async () => {
  const h = harness()
  h.loader.setVisible(["root"])
  await Promise.all([h.loader.refresh(), h.loader.refresh(), h.loader.refresh()])
  assert.equal(h.calls.pages, 1)
  assert.equal(h.loader.setVisible(["root"]), false)
  assert.equal(h.loader.setVisible(["root", "other"]), true)
  assert.equal(h.loader.setVisible(["other", "root"]), false, "Reihenfolge egal")
})

// ── Ordnung zusammen mit Gruppen und „Aktuell“ ─────────────────────

const lookup: ProjectLookup = { projectOf: (id) => ({ s1: "pA", s2: "pB", s3: "pA" })[id], mainOf: (id) => id, isHelper: () => false, nameOf: (id) => id }
const row = (index: number, sessionID: string, current = false): RowInput => ({ index, sessionID, current })

test("Ordnung: Zeilen liegen auf Vielfachen von 10 – darunter ist je Zeile Platz für Aufklapper (+1) und Liste (+2)", () => {
  const plan = planSection([row(0, "s1"), row(1, "s3"), row(2, "s2")], lookup)
  for (const item of plan) assert.equal((item.order - BASE.rest) % 10, 0, "Vielfaches von 10 relativ zur Basis")
  const [first, second] = plan.filter((item) => item.group === "pA")
  assert.equal(second!.order - first!.order, 10)
  assert.ok(first!.order + 2 < second!.order, "Aufklapper und Liste (+1, +2) liegen zwischen den Zeilen")
})

test("Ordnung: Platz je Gruppe reicht für 100 Zeilen samt Aufklapper und Liste (ROW_STEP je Zeile ≤ GROUP_STEP)", () => {
  assert.ok(100 * ROW_STEP <= GROUP_STEP)
  assert.ok(ROW_STEP >= 3, "Platz für Zeile, Aufklapper, Liste")
  const plan = planSection(Array.from({ length: 100 }, (_, i) => row(i, "s1")), lookup)
  assert.equal(Math.max(...plan.map((item) => item.order)) - Math.min(...plan.map((item) => item.order)), 990)
})

test("Ordnung: „Aktuell“ – aktuelle Zeilen bleiben unter dem Kopf „Zuletzt“, ihre Aufklapper (+1, +2) ebenfalls", () => {
  const plan = planSection([row(0, "s1", true), row(1, "s2", true), row(2, "s3")], lookup)
  for (const item of plan.filter((p) => p.index < 2)) assert.ok(item.order + 2 < 2, "aktuell: Zeile + Aufklapper + Liste unter order 2")
  assert.ok(plan.find((p) => p.index === 2)!.order >= BASE.rest)
})

test("Dienst: Wurzel ohne bekannte Anlagezeit lädt bis zum Seitenlimit statt leer zu bleiben", async () => {
  const h = harness()
  h.loader.setVisible(["unbekannt-im-speicher", "root"])
  const trees = await h.loader.refresh()
  assert.equal(trees.get("root")!.length, 4)
  assert.equal(h.calls.pages, 1, "die Attrappe liefert keinen Cursor: eine Seite reicht")
})

import { DONE_VISIBLE_MS, isVisible, splitVisible } from "./sidebar-subagents.ts"

const node = (id: string, status: "waiting" | "running" | "failed" | "done" | "idle", extra: Partial<{ parentID: string; idle: number; updated: number; viewed: number; depth: number }> = {}) => ({
  id,
  parentID: extra.parentID ?? "root",
  depth: extra.depth ?? 1,
  status,
  created: 0,
  updated: extra.updated ?? 1000,
  idle: extra.idle,
  viewed: extra.viewed,
})

test("isVisible: laufend und wartend immer sichtbar", () => {
  assert.equal(isVisible(node("a", "running"), 10_000_000, 9_999_999), true)
  assert.equal(isVisible(node("a", "waiting"), 10_000_000, 9_999_999), true)
})

test("isVisible: fertig bis angesehen, höchstens 10 Minuten", () => {
  const done = node("a", "done", { idle: 1000 })
  assert.equal(isVisible(done, 1000 + 60_000), true)
  assert.equal(isVisible(done, 1000 + DONE_VISIBLE_MS + 1), false)
  // Haupt-Sitzung nach dem Ende angesehen → weg
  assert.equal(isVisible(done, 1000 + 60_000, 2000), false)
  // vor dem Ende angesehen → zählt nicht
  assert.equal(isVisible(done, 1000 + 60_000, 500), true)
  // Subagent selbst angesehen → weg
  assert.equal(isVisible(node("b", "done", { idle: 1000, viewed: 1500 }), 1000 + 60_000), false)
  // ohne idle: updated gilt als Ende
  assert.equal(isVisible(node("c", "idle", { updated: 1000 }), 1000 + DONE_VISIBLE_MS + 1), false)
})

test("isVisible: Fehler bleiben bis angesehen, ohne Zeitgrenze", () => {
  const failed = node("a", "failed", { idle: 1000 })
  assert.equal(isVisible(failed, 1000 + 24 * 3600_000), true)
  assert.equal(isVisible(failed, 1000 + 60_000, 1500), false)
  assert.equal(isVisible(node("b", "failed", { idle: 1000, viewed: 2000 }), 5000), false)
})

test("splitVisible: zählt Ausgeblendete, Eltern bleiben, wenn ein Kind sichtbar ist, showAll zeigt alles", () => {
  const now = 1000 + DONE_VISIBLE_MS + 1
  const nodes = [
    node("p", "done", { idle: 1000 }),
    node("k", "running", { parentID: "p", depth: 2 }),
    node("x", "done", { idle: 1000 }),
    node("y", "failed", { idle: 1000 }),
  ]
  const result = splitVisible(nodes, now)
  assert.deepEqual(result.shown.map((n) => n.id), ["p", "k", "y"])
  assert.equal(result.hidden, 1)
  assert.equal(splitVisible(nodes, now, undefined, true).hidden, 0)
  assert.equal(splitVisible([], now).shown.length, 0)
})
