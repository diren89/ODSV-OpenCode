import assert from "node:assert/strict"
import { test } from "node:test"
import {
  applyDrag,
  buildGroups,
  clamp,
  cleanPins,
  computeLayout,
  DEFAULT_SPLIT,
  DEFAULT_STATE,
  dragStrip,
  duration,
  filterByProject,
  pinCandidates,
  projectsOf,
  runStart,
  unionRunning,
  normalizeState,
  reduceLive,
  replaceMessages,
  stripFractions,
  throttle,
  tileItems,
  tileStatus,
  toolInfo,
  togglePin,
  withFinished,
  type LiveMessage,
  type SessionNode,
} from "./orchestra.ts"

const s = (id: string, extra: Partial<SessionNode> = {}): SessionNode => ({ id, time: { created: 1, updated: 1 }, ...extra })

// ── Gruppen ────────────────────────────────────────────────────────

test("Gruppen: eine je Wurzel, Subagenten gehören dazu, laufende vor fertigen", () => {
  const sessions = [
    s("root", { time: { created: 1, updated: 50 } }),
    s("a", { parentID: "root", time: { created: 2, updated: 40 } }),
    s("b", { parentID: "root", time: { created: 3, updated: 60 } }),
    s("aa", { parentID: "a", time: { created: 4, updated: 45 } }),
    s("other", { time: { created: 1, updated: 10 } }),
  ]
  const groups = buildGroups({ sessions, running: ["root", "b", "aa", "other"] })
  assert.equal(groups.length, 2)
  assert.deepEqual(groups[0]!.members, ["root", "b", "aa"]) // Subagent von Subagent gehört in die Gruppe
  assert.deepEqual(groups[0]!.finished, [])
  assert.equal(groups[0]!.live, true)
  assert.deepEqual(groups[1]!.members, ["other"])
})

test("Gruppen: läuft nur ein Subagent, bleibt die Wurzel (ruhend) das Haupt der Gruppe", () => {
  const sessions = [s("root"), s("sub", { parentID: "root" })]
  const [group] = buildGroups({ sessions, running: ["sub"] })
  assert.deepEqual(group!.members, ["root", "sub"])
  assert.equal(group!.live, true)
})

test("Gruppen: angeheftete ruhende Sitzung bildet eine Gruppe; Subagent als fertig markiert", () => {
  const sessions = [s("root"), s("sub", { parentID: "root" }), s("idle")]
  const groups = buildGroups({ sessions, running: ["root"], pinned: ["sub", "idle", "unbekannt"] })
  assert.deepEqual(groups.map((g) => g.root), ["root", "idle"])
  assert.deepEqual(groups[0]!.members, ["root", "sub"])
  assert.deepEqual(groups[0]!.finished, ["sub"])
  assert.equal(groups[1]!.live, false)
})

test("Gruppen: Reihenfolge – laufende Wurzel zuerst, dann jüngste Aktivität; Kreise und fehlende Eltern brechen nicht ab", () => {
  const sessions = [
    s("old", { time: { created: 1, updated: 5 } }),
    s("new", { time: { created: 1, updated: 99 } }),
    s("x", { parentID: "y" }),
    s("y", { parentID: "x" }),
    s("orphan", { parentID: "fehlt" }),
  ]
  const groups = buildGroups({ sessions, running: ["old", "new", "x", "orphan"] })
  assert.deepEqual(groups.slice(0, 2).map((g) => g.root), ["new", "old"])
  assert.ok(groups.some((g) => g.members.includes("orphan")))
  assert.ok(groups.some((g) => g.members.includes("x")))
})

test("Gruppen: ohne laufende Sitzungen keine Gruppen", () => {
  assert.deepEqual(buildGroups({ sessions: [s("a")], running: [] }), [])
})

test("Fertige Subagenten bleiben sichtbar (gedimmt), bis sie gelöst werden", () => {
  const sessions = [s("root"), s("done", { parentID: "root", outcome: "succeeded", time: { created: 2, updated: 3 } }), s("other")]
  const [group] = buildGroups({ sessions, running: ["root"] })
  const kept = withFinished(group!, sessions, new Set(["done", "other"]))
  assert.deepEqual(kept.members, ["root", "done"]) // „other“ gehört zu einer anderen Wurzel
  assert.deepEqual(kept.finished, ["done"])
  assert.deepEqual(withFinished(group!, sessions, new Set(["done"]), new Set(["done"])).members, ["root"])
})

test("Status: wartend vor laufend vor Ergebnis", () => {
  assert.equal(tileStatus({ running: true, waiting: true }), "waiting")
  assert.equal(tileStatus({ running: true, waiting: false }), "running")
  assert.equal(tileStatus({ running: false, waiting: false, session: s("a", { outcome: "failed" }) }), "failed")
  assert.equal(tileStatus({ running: false, waiting: false, session: s("a", { outcome: "succeeded" }) }), "done")
  assert.equal(tileStatus({ running: false, waiting: false, session: s("a", { outcome: "interrupted" }) }), "idle")
  assert.equal(tileStatus({ running: false, waiting: false }), "idle")
  // Koordinator wartet auf laufenden Subagenten: ruhend statt „fertig“
  assert.equal(tileStatus({ running: false, waiting: false, childRunning: true, session: s("a", { outcome: "succeeded" }) }), "idle")
  assert.equal(tileStatus({ running: false, waiting: true, childRunning: true }), "waiting")
})

// ── Pins ───────────────────────────────────────────────────────────

test("Pin/Unpin und Bereinigung", () => {
  assert.deepEqual(togglePin([], "a"), ["a"])
  assert.deepEqual(togglePin(["a", "b"], "a"), ["b"])
  assert.deepEqual(cleanPins(["a", "a", "", "b", 3 as unknown as string]), ["a", "b"])
  assert.deepEqual(cleanPins(Array.from({ length: 30 }, (_, i) => `s${i}`), 5), ["s25", "s26", "s27", "s28", "s29"])
  assert.deepEqual(cleanPins(undefined), [])
})

// ── Layouts ────────────────────────────────────────────────────────

const area = (rects: { w: number; h: number }[]) => rects.reduce((sum, r) => sum + r.w * r.h, 0)
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9
const ids = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`)

test("Layout: jede Form füllt die Fläche lückenlos (Summe der Flächen = 1) für 1…8 Kacheln", () => {
  for (const kind of ["main", "grid", "columns", "focus"] as const)
    for (let n = 1; n <= 8; n++) {
      const layout = computeLayout(kind, ids(n))
      assert.equal(layout.rects.length, n, `${kind} ${n}`)
      // Gitter mit leerer letzter Zelle (z. B. 3 Kacheln in 2×2) lässt Platz frei; sonst füllen alle Formen die Fläche lückenlos.
      const cols = n <= 4 ? 2 : 3
      const full = kind !== "grid" || n === 1 || n % cols === 0
      if (full) assert.ok(near(area(layout.rects), 1), `${kind} ${n}: Fläche ${area(layout.rects)}`)
      else assert.ok(area(layout.rects) < 1 && area(layout.rects) > 0.5, `${kind} ${n}: Fläche ${area(layout.rects)}`)
      for (const r of layout.rects) assert.ok(r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.w <= 1 + 1e-9 && r.y + r.h <= 1 + 1e-9, `${kind} ${n} ${r.id}`)
    }
})

test("Layout 1+N: Hauptkachel links in Breite des Teilers, Rest rechts gestapelt", () => {
  const { rects, dividers } = computeLayout("main", ids(4), { ...DEFAULT_SPLIT, main: 0.7 })
  assert.deepEqual(rects[0], { id: "t0", x: 0, y: 0, w: 0.7, h: 1 })
  assert.ok(near(rects[1]!.x, 0.7) && near(rects[1]!.w, 0.3) && near(rects[1]!.h, 1 / 3))
  assert.deepEqual(dividers.map((d) => d.key), ["main", "stack:0", "stack:1"])
})

test("Layout 2×2 und Spalten und Fokus", () => {
  const grid = computeLayout("grid", ids(4), { ...DEFAULT_SPLIT, col: 0.4, row: 0.3 })
  assert.deepEqual(grid.rects.map((r) => [r.x, r.y]).map(([x, y]) => [x, y]), [[0, 0], [0.4, 0], [0, 0.3], [0.4, 0.3]])
  assert.deepEqual(grid.dividers.map((d) => d.key), ["col", "row"])
  assert.equal(computeLayout("grid", ids(6)).rects.every((r) => near(r.w, 1 / 3)), true) // darüber 3 Spalten
  const cols = computeLayout("columns", ids(3))
  assert.ok(cols.rects.every((r) => near(r.w, 1 / 3) && r.h === 1))
  const focus = computeLayout("focus", ids(3), { ...DEFAULT_SPLIT, main: 0.7 }, { focus: "t2" })
  assert.deepEqual(focus.rects[0], { id: "t2", x: 0, y: 0, w: 1, h: 0.7 })
  assert.deepEqual(focus.rects.slice(1).map((r) => r.id), ["t0", "t1"])
  assert.equal(computeLayout("focus", ids(2), DEFAULT_SPLIT, { focus: "unbekannt" }).rects[0]!.id, "t0")
})

test("Layout: leere Liste und eine Kachel", () => {
  assert.deepEqual(computeLayout("main", []), { rects: [], dividers: [] })
  assert.deepEqual(computeLayout("grid", ["a"]).rects, [{ id: "a", x: 0, y: 0, w: 1, h: 1 }])
})

test("Teiler klemmen auf mindestens 15 %", () => {
  assert.equal(clamp(0.02), 0.15)
  assert.equal(clamp(0.99), 0.85)
  assert.equal(clamp(Number.NaN), 0.5)
  const next = applyDrag({ splits: { ...DEFAULT_SPLIT } }, { key: "main", axis: "v", x: 0.6, y: 0, length: 1 }, -3, { columns: 3, stack: 3 })
  assert.equal(next.splits.main, 0.15)
  const row = applyDrag({ splits: { ...DEFAULT_SPLIT } }, { key: "row", axis: "h", x: 0, y: 0.5, length: 1 }, 5, { columns: 2, stack: 2 })
  assert.equal(row.splits.row, 0.85)
  const focus = applyDrag({ splits: { ...DEFAULT_SPLIT } }, { key: "main", axis: "h", x: 0, y: 0.6, length: 1 }, 0.1, { columns: 2, stack: 2 })
  assert.equal(focus.splits.main, 0.3) // Fokuskachel mindestens 30 %
})

test("Streifen: Teiler zwischen zwei Streifen verschieben; beide bleiben über dem Mindestanteil, Summe bleibt 1", () => {
  assert.deepEqual(stripFractions(4).map((v) => v.toFixed(2)), ["0.25", "0.25", "0.25", "0.25"])
  const moved = dragStrip([0.25, 0.25, 0.25, 0.25], 1, 0.1)
  assert.ok(near(moved[1]!, 0.35) && near(moved[2]!, 0.15))
  assert.ok(near(moved.reduce((a, b) => a + b, 0), 1))
  const extreme = dragStrip([0.5, 0.5], 0, 9)
  assert.ok(extreme[1]! >= 0.075 - 1e-9 && near(extreme[0]! + extreme[1]!, 1))
  assert.deepEqual(dragStrip([0.5, 0.5], 5, 1), [0.5, 0.5]) // ungültiger Index
  assert.deepEqual(stripFractions(3, [1, -1, 1]).map((v) => v.toFixed(2)), ["0.33", "0.33", "0.33"]) // ungültig → gleich
  const via = applyDrag({ splits: { ...DEFAULT_SPLIT }, cols: [0.5, 0.5] }, { key: "cols:0", axis: "v", x: 0.5, y: 0, length: 1 }, 0.7, { columns: 2, stack: 1 })
  assert.ok(near(via.cols![0]!, 0.7))
})

// ── Store ──────────────────────────────────────────────────────────

test("Store-Schema ist tolerant: Müll, fehlende Felder, falsche Typen, unbekannte Felder", () => {
  assert.deepEqual(normalizeState(undefined), DEFAULT_STATE)
  assert.deepEqual(normalizeState(null), DEFAULT_STATE)
  assert.deepEqual(normalizeState("x"), DEFAULT_STATE)
  const state = normalizeState({ layout: "grid", pins: ["a", "a", 5, "b"], splits: { main: 7, col: "x", row: 0.4 }, group: "", cols: [0.5, "a", -1, 0.5], extra: 1 })
  assert.equal(state.layout, "grid")
  assert.deepEqual(state.pins, ["a", "b"])
  assert.deepEqual(state.splits, { main: 0.9, col: DEFAULT_SPLIT.col, row: 0.4 })
  assert.equal(state.group, "all")
  assert.deepEqual(state.cols, [0.5, 0.5])
  assert.equal(normalizeState({ layout: "kaputt" }).layout, "main")
  assert.ok(!("extra" in state))
})

// ── Throttle ───────────────────────────────────────────────────────

test("Throttle: höchstens einmal je Fenster, letzter Aufruf wird nachgeholt, cancel verwirft", () => {
  let now = 0
  const timers: { at: number; fn: () => void }[] = []
  const clock = {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => { const t = { at: now + ms, fn }; timers.push(t); return t },
    clearTimeout: (id: unknown) => { const i = timers.indexOf(id as never); if (i >= 0) timers.splice(i, 1) },
  }
  const advance = (to: number) => { now = to; for (const t of timers.filter((x) => x.at <= to)) { timers.splice(timers.indexOf(t), 1); t.fn() } }
  const calls: number[] = []
  const run = throttle((v: number) => calls.push(v), 100, clock)
  run(1) // sofort
  run(2)
  run(3) // innerhalb des Fensters: nur der letzte zählt
  assert.deepEqual(calls, [1])
  advance(99)
  assert.deepEqual(calls, [1])
  advance(100)
  assert.deepEqual(calls, [1, 3])
  advance(500)
  run(4) // Fenster vorbei: sofort
  assert.deepEqual(calls, [1, 3, 4])
  run(5)
  run.cancel()
  advance(1000)
  assert.deepEqual(calls, [1, 3, 4])
})

// ── Nachrichten ────────────────────────────────────────────────────

test("Kurzinfo je Werkzeug: Befehl, Datei, Agent·Beschreibung, Muster; lange Texte gekürzt, Zeilenumbrüche entfernt", () => {
  assert.equal(toolInfo("shell", { command: "npm  test\n--silent" }), "npm test --silent")
  assert.equal(toolInfo("read", { path: "/a/b.txt", offset: 3 }), "/a/b.txt")
  assert.equal(toolInfo("subagent", { agent: "scout", description: "Suche", prompt: "lang" }), "scout · Suche")
  assert.equal(toolInfo("grep", { pattern: "foo", path: "src" }), "foo in src")
  assert.equal(toolInfo("unbekannt", { query: "was" }), "was")
  assert.equal(toolInfo("shell", { command: "x".repeat(200) }).length, 90)
  assert.equal(toolInfo("shell", null), "")
  assert.equal(toolInfo("question", { questions: [{ question: "Weiter?" }] }), "Weiter?")
})

test("Kachelzeilen: Text, Werkzeug mit Status und gekürzter Ausgabe, Nutzer, Fehler; Begrenzung auf die letzten n", () => {
  const items = tileItems([
    { id: "u1", type: "user", text: "Hallo" },
    { id: "m1", type: "assistant", content: [{ type: "text", text: "Ich prüfe" }, { type: "tool", id: "t1", name: "shell", state: { status: "completed", input: { command: "ls" }, content: [{ type: "text", text: "x".repeat(2000) }] } }, { type: "tool", id: "t2", name: "read", state: { status: "running", input: { path: "/f" } } }] },
    { id: "s1", type: "synthetic", text: "ignoriert" },
    { id: "m2", type: "assistant", content: [{ type: "reasoning", text: "denke" }], error: { message: "Fehler!" } },
  ])
  assert.deepEqual(items.map((i) => i.kind), ["user", "text", "tool", "tool", "reasoning", "text"])
  const tool = items[2] as Extract<(typeof items)[number], { kind: "tool" }>
  assert.equal(tool.info, "ls")
  assert.equal(tool.output!.length, 600)
  assert.equal((items[3] as typeof tool).output, undefined)
  assert.equal(tileItems(Array.from({ length: 50 }, (_, i) => ({ id: `u${i}`, type: "user", text: `n${i}` })), 30).length, 30)
  assert.equal((tileItems(Array.from({ length: 50 }, (_, i) => ({ id: `u${i}`, type: "user", text: `n${i}` })), 30)[29] as { text: string }).text, "n49")
})

// ── Live-Reducer ───────────────────────────────────────────────────

const start = (): LiveMessage[] => reduceLive([], { type: "session.step.started", data: { assistantMessageID: "m1" } })

test("Reducer: Text – Start, Deltas anhängen, Ende ersetzt durch Endtext", () => {
  let list = start()
  list = reduceLive(list, { type: "session.text.started", data: { assistantMessageID: "m1" } })
  list = reduceLive(list, { type: "session.text.delta", data: { assistantMessageID: "m1", delta: "Hal" } })
  list = reduceLive(list, { type: "session.text.delta", data: { assistantMessageID: "m1", delta: "lo" } })
  assert.equal((list[0]!.content[0] as { text: string }).text, "Hallo")
  list = reduceLive(list, { type: "session.text.ended", data: { assistantMessageID: "m1", text: "Hallo Welt" } })
  assert.equal((list[0]!.content[0] as { text: string }).text, "Hallo Welt")
})

test("Reducer: Werkzeug – Eingabe streamt, aufgerufen, Erfolg bzw. Fehler; unbekannte Nachricht und Id werden ignoriert", () => {
  let list = start()
  list = reduceLive(list, { type: "session.tool.input.started", data: { assistantMessageID: "m1", id: "t", name: "shell" } })
  list = reduceLive(list, { type: "session.tool.input.delta", data: { assistantMessageID: "m1", id: "t", delta: "{\"co" } })
  assert.equal((list[0]!.content[0] as { state: { status: string; input: string } }).state.input, "{\"co")
  list = reduceLive(list, { type: "session.tool.called", data: { assistantMessageID: "m1", id: "t", input: { command: "ls" } } })
  assert.equal((list[0]!.content[0] as { state: { status: string } }).state.status, "running")
  const ok = reduceLive(list, { type: "session.tool.success", data: { assistantMessageID: "m1", id: "t", content: [{ type: "text", text: "a" }] } })
  assert.equal((ok[0]!.content[0] as { state: { status: string } }).state.status, "completed")
  const bad = reduceLive(list, { type: "session.tool.failed", data: { assistantMessageID: "m1", id: "t", error: { message: "x" } } })
  assert.equal((bad[0]!.content[0] as { state: { status: string } }).state.status, "error")
  assert.deepEqual(reduceLive(list, { type: "session.tool.success", data: { assistantMessageID: "nix", id: "t", content: [] } }), list)
  assert.deepEqual(reduceLive(list, { type: "session.tool.success", data: { assistantMessageID: "m1", id: "nix", content: [] } }), list)
  assert.equal(reduceLive(start(), { type: "session.step.started", data: { assistantMessageID: "m1" } }).length, 1) // doppelter Start
  assert.deepEqual(list.length, 1) // rein: Eingabe bleibt unverändert
})

test("Nachladen ersetzt Nachrichten mit gleicher Id; neuere lokale ohne Gegenstück bleiben", () => {
  const local = [{ id: "a", v: "alt" }, { id: "b", v: "alt" }, { id: "c", v: "lokal neu" }]
  const loaded = [{ id: "a", v: "neu" }, { id: "b", v: "neu" }]
  assert.deepEqual(replaceMessages(local, loaded), [{ id: "a", v: "neu" }, { id: "b", v: "neu" }, { id: "c", v: "lokal neu" }])
  assert.deepEqual(replaceMessages(local, []), local)
  assert.deepEqual(replaceMessages([{ id: "x", v: "eins" }], loaded), loaded) // keine Überschneidung: Geladenes gewinnt
})

test("Laufzeit", () => {
  assert.equal(duration(4_000), "4 s")
  assert.equal(duration(125_000), "2 min 05 s")
  assert.equal(duration(3_700_000), "1 h 01 min")
  assert.equal(duration(-5), "0 s")
})

test("Laufzeitbeginn: busy vor created", () => {
  assert.equal(runStart({ created: 1, busy: 5 }), 5)
  assert.equal(runStart({ created: 1 }), 1)
})

// ── Projektübergreifend ────────────────────────────────────────────

const p = (id: string, project: string, extra: Partial<SessionNode> = {}): SessionNode => ({ id, projectID: project, time: { created: 1, updated: 1 }, ...extra })
const twoProjects = [
  p("a", "P1", { time: { created: 1, updated: 50 }, title: "A" }),
  p("a-sub", "P1", { parentID: "a" }),
  p("b", "P2", { time: { created: 1, updated: 90 }, title: "B" }),
  p("c", "P2", { time: { created: 1, updated: 10 } }),
]

test("Projektübergreifend: Gruppen aus zwei Projekten, Filter nach Projekt, „all“ und unbekannt zeigen alles", () => {
  const groups = buildGroups({ sessions: twoProjects, running: ["a-sub", "b"] })
  assert.deepEqual(groups.map((g) => g.root).sort(), ["a", "b"])
  assert.deepEqual(filterByProject(groups, twoProjects, "P1").map((g) => g.root), ["a"])
  assert.deepEqual(filterByProject(groups, twoProjects, "P2").map((g) => g.root), ["b"])
  assert.equal(filterByProject(groups, twoProjects, "all").length, 2)
  assert.equal(filterByProject(groups, twoProjects, "gibt-es-nicht").length, 0) // unbekanntes Projekt: leer (der Filter zeigt dann den Hinweis)
})

test("Projektübergreifend: Projektliste für den Filter mit Namen und Gruppenzahl, nach Name sortiert", () => {
  const groups = buildGroups({ sessions: twoProjects, running: ["a", "b", "c"] })
  const names = new Map([["P1", "Zebra"], ["P2", "Alpha"]])
  assert.deepEqual(projectsOf(groups, twoProjects, names), [{ id: "P2", name: "Alpha", groups: 2 }, { id: "P1", name: "Zebra", groups: 1 }])
  assert.deepEqual(projectsOf(groups, twoProjects, new Map()).map((x) => x.name).sort(), ["P1", "P2"]) // ohne Namen: Id
})

test("Anheft-Kandidaten: alle Projekte, nur Wurzeln, jüngste zuerst, ohne Angeheftete, mit Projektname, begrenzt", () => {
  const names = new Map([["P1", "Eins"], ["P2", "Zwei"]])
  const list = pinCandidates(twoProjects, ["c"], names)
  assert.deepEqual(list.map((x) => x.id), ["b", "a"]) // b (90) vor a (50); c angeheftet, a-sub ist Subagent
  assert.deepEqual(list.map((x) => x.project), ["Zwei", "Eins"])
  assert.equal(pinCandidates(twoProjects, [], names, 1).length, 1)
  assert.equal(pinCandidates(twoProjects, [], new Map())[0]!.project, "")
})

test("Laufende Sitzungen: Vereinigung aus App-Speicher und globaler API, ohne Doppelte", () => {
  assert.deepEqual(unionRunning(["a", "b"], ["b", "c"]), ["a", "b", "c"])
  assert.deepEqual(unionRunning([], ["x"]), ["x"])
  assert.deepEqual(unionRunning(["a"], new Set<string>()), ["a"])
})

test("Store: Projektfilter hat Standard „all“ und wird bereinigt", () => {
  assert.equal(normalizeState({}).project, "all")
  assert.equal(normalizeState({ project: "P1" }).project, "P1")
  assert.equal(normalizeState({ project: 5 }).project, "all")
  assert.equal(DEFAULT_STATE.project, "all")
})
