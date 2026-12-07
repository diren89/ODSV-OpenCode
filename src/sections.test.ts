import assert from "node:assert/strict"
import { test } from "node:test"
import {
  addSection,
  assignProject,
  cleanName,
  deleteSection,
  dropIndex,
  moveProject,
  moveSectionTo,
  groupSections,
  moveSection,
  renameSection,
  toggleCollapsed,
  UNSORTED,
  type SectionsState,
} from "./sections.ts"
import type { Group } from "./status.ts"

const group = (projectID: string, waiting = 0): Group => ({
  projectID,
  name: projectID,
  color: undefined,
  letter: projectID.slice(0, 1).toUpperCase(),
  shown: [],
  more: 0,
  waiting,
  last: 0,
  directory: undefined,
  total: 0,
  running: 0,
  unread: 0,
  activeAt: 0,
  children: [],
  childRunning: 0,
  childWaiting: 0,
  childUnread: 0,
})
const state = (extra: Partial<SectionsState> = {}): SectionsState => ({
  sections: [
    { id: "s1", name: "Arbeit", collapsed: false },
    { id: "s2", name: "Privat", collapsed: true },
  ],
  assign: {},
  unsortedCollapsed: false,
  order: {},
  ...extra,
})
const ids = (views: ReturnType<typeof groupSections>) => views.map((view) => `${view.id}:${view.groups.map((g) => g.projectID).join(",")}`)

test("Zuordnung und Unsortierte; Gruppenreihenfolge bleibt erhalten", () => {
  const views = groupSections([group("a"), group("b"), group("c"), group("d")], state({ assign: { a: "s2", c: "s1", d: "s2" } }), "Ohne")
  assert.deepEqual(ids(views), ["s1:c", "s2:a,d", `${UNSORTED}:b`])
  assert.equal(views[2]!.name, "Ohne")
  assert.equal(views[2]!.unsorted, true)
  assert.equal(views[1]!.collapsed, true)
  assert.equal(views[0]!.projects, 1)
})

test("Reihenfolge der Abschnitte = Array-Reihenfolge; leere Abschnitte bleiben, leere Unsortierte nicht", () => {
  const views = groupSections([group("a")], state({ assign: { a: "s2" } }))
  assert.deepEqual(ids(views), ["s1:", "s2:a"])
  moveSection(state(), "s1", 1)
  const s = state()
  moveSection(s, "s1", 1)
  assert.deepEqual(groupSections([], s).map((v) => v.id), ["s2", "s1"])
  moveSection(s, "s1", 1) // am Ende: nichts
  moveSection(s, "s2", -1) // am Anfang: nichts
  assert.deepEqual(s.sections.map((x) => x.id), ["s2", "s1"])
})

test("ohne Abschnitte: flache Liste ohne Überschrift", () => {
  const views = groupSections([group("a")], state({ sections: [] }))
  assert.equal(views.length, 1)
  assert.equal(views[0]!.heading, false)
  assert.equal(groupSections([group("a")], state())[1]!.heading, true)
})

test("Abschnitt gelöscht, Zuordnung zeigt noch darauf: Projekt landet in Ohne Abschnitt", () => {
  const views = groupSections([group("a"), group("b")], state({ assign: { a: "weg", b: "s1" } }))
  assert.deepEqual(ids(views), ["s1:b", "s2:", `${UNSORTED}:a`])
})

test("Zuordnung auf nicht existierendes Projekt wird ignoriert", () => {
  const views = groupSections([group("a")], state({ assign: { gone: "s1", a: "s1" } }))
  assert.deepEqual(ids(views), ["s1:a", "s2:"])
  assert.equal(views.reduce((n, v) => n + v.projects, 0), 1)
})

test("Zähler warten je Abschnitt", () => {
  const views = groupSections([group("a", 2), group("b", 1), group("c", 0), group("d", 3)], state({ assign: { a: "s1", b: "s1", c: "s2" } }))
  assert.deepEqual(views.map((v) => [v.id, v.waiting, v.projects]), [["s1", 3, 2], ["s2", 0, 1], [UNSORTED, 3, 1]])
})

test("Prototyp-Schlüssel als projectID zuordnen nichts Ungewolltes", () => {
  const views = groupSections([group("constructor"), group("__proto__")], state())
  assert.deepEqual(ids(views), ["s1:", "s2:", `${UNSORTED}:constructor,__proto__`])
})

test("doppelte oder reservierte Abschnitts-Ids werden ignoriert", () => {
  const views = groupSections([group("a")], state({ sections: [{ id: "x", name: "1", collapsed: false }, { id: "x", name: "2", collapsed: false }, { id: UNSORTED, name: "?", collapsed: false }], assign: { a: "x" } }))
  assert.deepEqual(ids(views), ["x:a"])
})

test("Namen: leer und Leerraum abgelehnt, sonst bereinigt", () => {
  assert.equal(cleanName(""), undefined)
  assert.equal(cleanName("  \t\n "), undefined)
  assert.equal(cleanName(undefined), undefined)
  assert.equal(cleanName("  Mein   Abschnitt "), "Mein Abschnitt")
  assert.equal(cleanName("x".repeat(100))!.length, 60)
  const s = state()
  addSection(s, "n", "   ")
  renameSection(s, "s1", "  ")
  assert.equal(s.sections.length, 2)
  assert.equal(s.sections[0]!.name, "Arbeit")
  addSection(s, "n", " Neu ")
  renameSection(s, "s1", " Job ")
  assert.deepEqual(s.sections.map((x) => x.name), ["Job", "Privat", "Neu"])
  addSection(s, "n", "Doppelt")
  assert.equal(s.sections.length, 3)
})

test("löschen entfernt Zuordnungen; zuordnen prüft Ziel; aufheben", () => {
  const s = state({ assign: { a: "s1", b: "s2", c: "s1" } }) as SectionsState
  deleteSection(s, "s1")
  assert.deepEqual({ ...s.assign }, { b: "s2" })
  assert.deepEqual(s.sections.map((x) => x.id), ["s2"])
  assignProject(s, "z", "nix")
  assert.equal("z" in s.assign, false)
  assignProject(s, "z", "s2")
  assert.equal(s.assign.z, "s2")
  assignProject(s, "z", undefined)
  assert.equal("z" in s.assign, false)
})

test("ein-/ausklappen wird im Zustand gehalten, auch für Ohne Abschnitt", () => {
  const s = state()
  toggleCollapsed(s, "s1")
  toggleCollapsed(s, "s2")
  toggleCollapsed(s, UNSORTED)
  assert.deepEqual(s.sections.map((x) => x.collapsed), [true, false])
  assert.equal(s.unsortedCollapsed, true)
  assert.equal(groupSections([group("a")], s)[2]!.collapsed, true)
})

const names = (views: ReturnType<typeof groupSections>, id: string) => views.find((view) => view.id === id)!.groups.map((g) => g.projectID)

test("manuelle Reihenfolge hat Vorrang (auch vor wartend); Rest folgt in bisheriger Reihenfolge; unbekannte Ids ignoriert", () => {
  const groups = [group("a", 5), group("b"), group("c"), group("d")]
  const views = groupSections(groups, state({ assign: { a: "s1", b: "s1", c: "s1", d: "s1" }, order: { s1: ["c", "weg", "b"] } }))
  assert.deepEqual(names(views, "s1"), ["c", "b", "a", "d"])
})

test("Reihenfolge je Abschnitt und für Ohne Abschnitt; fehlende order-Eigenschaft ist ok", () => {
  const groups = [group("a"), group("b"), group("c")]
  assert.deepEqual(names(groupSections(groups, state({ order: { [UNSORTED]: ["c", "a"] } })), UNSORTED), ["c", "a", "b"])
  const legacy = { sections: state().sections, assign: {}, unsortedCollapsed: false }
  assert.deepEqual(names(groupSections(groups, legacy), UNSORTED), ["a", "b", "c"])
})

test("dropIndex: vor/hinter Ziel, ohne das gezogene Element gezählt; unbekannt = Ende", () => {
  const ids = ["a", "b", "c", "d"]
  assert.equal(dropIndex(ids, "a", "c", false), 1) // [b, a, c, d]
  assert.equal(dropIndex(ids, "a", "c", true), 2)
  assert.equal(dropIndex(ids, "d", "a", false), 0)
  assert.equal(dropIndex(ids, "b", "zzz", false), 3)
  assert.equal(dropIndex(ids, "b", "b", false), 3)
})

test("moveProject: innerhalb eines Abschnitts umsortieren", () => {
  const s = state({ assign: { a: "s1", b: "s1", c: "s1" } })
  moveProject(s, "c", "s1", 0, ["a", "b", "c"])
  assert.deepEqual(s.order.s1, ["c", "a", "b"])
  assert.equal(s.assign.c, "s1")
  moveProject(s, "c", "s1", 99, ["c", "a", "b"]) // Index wird begrenzt
  assert.deepEqual(s.order.s1, ["a", "b", "c"])
})

test("moveProject: zwischen Abschnitten; Quelle verliert den Eintrag, Ziel bekommt ihn an Position", () => {
  const s = state({ assign: { a: "s1", b: "s2" }, order: { s1: ["a"], s2: ["b"] } })
  moveProject(s, "a", "s2", 0, ["b"])
  assert.equal(s.assign.a, "s2")
  assert.deepEqual(s.order.s2, ["a", "b"])
  assert.equal("s1" in s.order, false)
})

test("moveProject: nach Ohne Abschnitt hebt Zuordnung auf; unbekanntes Ziel ändert nichts; verwaiste Einträge bleiben dahinter", () => {
  const s = state({ assign: { a: "s1" }, order: { s1: ["a"], [UNSORTED]: ["alt"] } })
  moveProject(s, "a", UNSORTED, 0, ["x"])
  assert.equal("a" in s.assign, false)
  assert.deepEqual(s.order[UNSORTED], ["a", "x", "alt"])
  const before = JSON.stringify(s)
  moveProject(s, "a", "gibts-nicht", 0, [])
  assert.equal(JSON.stringify(s), before)
})

test("moveSectionTo: Abschnitt umsortieren; unbekannte Id ändert nichts", () => {
  const s = state({ sections: [{ id: "x", name: "X", collapsed: false }, { id: "y", name: "Y", collapsed: false }, { id: "z", name: "Z", collapsed: false }] })
  moveSectionTo(s, "x", dropIndex(["x", "y", "z"], "x", "z", true))
  assert.deepEqual(s.sections.map((v) => v.id), ["y", "z", "x"])
  moveSectionTo(s, "z", 0)
  assert.deepEqual(s.sections.map((v) => v.id), ["z", "y", "x"])
  moveSectionTo(s, "nix", 0)
  assert.deepEqual(s.sections.map((v) => v.id), ["z", "y", "x"])
})

test("Abschnitt löschen entfernt dessen Reihenfolge; Zuordnen per Menü entfernt alte Position", () => {
  const s = state({ assign: { a: "s1" }, order: { s1: ["a"], s2: ["b"] } })
  assignProject(s, "a", "s2")
  assert.deepEqual(s.order, { s2: ["b"] })
  deleteSection(s, "s2")
  assert.deepEqual(s.order, {})
})

test("keepUnsorted zeigt Ohne Abschnitt auch leer (Ablageziel), aber nur mit Abschnitten", () => {
  assert.deepEqual(groupSections([group("a")], state({ assign: { a: "s1" } }), "U", { keepUnsorted: true }).map((v) => v.id), ["s1", "s2", UNSORTED])
  assert.deepEqual(groupSections([], state({ sections: [] }), "U", { keepUnsorted: true }), [])
})
