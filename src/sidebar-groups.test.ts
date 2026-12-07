import assert from "node:assert/strict"
import { test } from "node:test"
import { BASE, classify, GROUP_STEP, planSection, ROW_STEP, sessionIdOf, uniqueNames, type ProjectLookup, type RowInput } from "./sidebar-groups.ts"
import { buildTree, displayName, type ProjectRef } from "./project-tree.ts"

// Alle Namen und Pfade sind erfunden.
const projects: ProjectRef[] = [
  { id: "pShop", canonical: "/home/x/work/shop" },
  { id: "pRun1", canonical: "/home/x/work/shop/runs/lauf-1" },
  { id: "pBlog", canonical: "/home/x/work/blog" },
  { id: "pTmp", canonical: "/var/folders/ab/cd/T/opencode/probe" },
]
const tree = buildTree(projects, [], { home: "/home/x", tmp: "/var/folders/ab/cd/T" })
const nameById = new Map(projects.map((project) => [project.id, displayName(project)]))
const sessions: Record<string, string> = { s1: "pShop", s2: "pBlog", s3: "pShop", s4: "pRun1", s5: "pTmp", s6: "pBlog" }
const lookup: ProjectLookup = {
  projectOf: (id) => sessions[id],
  mainOf: (id) => tree.mainOf(id),
  isHelper: (id) => tree.isHelper(id),
  nameOf: (id) => nameById.get(id),
}
const row = (index: number, sessionID: string | undefined, extra: Partial<RowInput> = {}): RowInput => ({ index, sessionID, current: false, ...extra })

test("Session-ID aus data-focus-key (inbox:<Server>\\0<ID>); Entwürfe und fremde Muster ergeben nichts", () => {
  assert.equal(sessionIdOf("inbox:sidecar\0ses_abc"), "ses_abc")
  assert.equal(sessionIdOf("inbox:ses_abc"), "ses_abc")
  assert.equal(sessionIdOf("inbox:draft:7"), undefined)
  assert.equal(sessionIdOf("tab:x"), undefined)
  assert.equal(sessionIdOf(null), undefined)
  assert.equal(sessionIdOf("inbox:"), undefined)
})

test("Zuordnung: Kinderprojekte gehören zum Hauptprojekt und tragen „Hauptprojekt › Lauf“", () => {
  assert.deepEqual(classify(row(0, "s4"), lookup), { group: "pShop", head: "shop", run: "shop › lauf-1", isRun: true })
  assert.deepEqual(classify(row(0, "s1"), lookup), { group: "pShop", head: "shop", run: "", isRun: false })
})

test("Zuordnung: Hilfsläufe bilden die Sammelgruppe mit Namen aus der Sprache", () => {
  assert.deepEqual(classify(row(0, "s5"), lookup, { helperName: "Hilfsläufe" }), { group: "__helpers", head: "Hilfsläufe", run: "Hilfsläufe › probe", isRun: true })
})

test("Zuordnung: Schalter „Unterprojekte einzeln“ gruppiert jedes Projekt für sich, ohne Lauf-Beschriftung", () => {
  assert.deepEqual(classify(row(0, "s4"), lookup, { flat: true }), { group: "pRun1", head: "lauf-1", run: "", isRun: false })
})

test("Zuordnung: ohne Session-ID zählt nur ein eindeutiger Projektname; sonst keine Gruppe", () => {
  const byName = uniqueNames([{ id: "a", name: "Shop" }, { id: "b", name: "Blog" }, { id: "c", name: "Blog" }])
  assert.deepEqual([...byName], [["Shop", "a"]])
  const l: ProjectLookup = { projectOf: () => undefined, mainOf: (id) => id, isHelper: () => false, nameOf: (id) => ({ a: "Shop" })[id] }
  assert.equal(classify(row(0, undefined, { label: " Shop " }), l, { byName }).group, "a")
  assert.equal(classify(row(0, undefined, { label: "Blog" }), l, { byName }).group, "")
  assert.equal(classify(row(0, "unbekannt", { label: "Blog" }), l, { byName }).group, "")
})

test("Planung: Zeilen eines Projekts stehen zusammen; Gruppen in der Reihenfolge ihrer ersten Zeile; Reihenfolge innerhalb bleibt", () => {
  const plan = planSection([row(0, "s1"), row(1, "s2"), row(2, "s3"), row(3, "s4"), row(4, "s6")], lookup)
  const byOrder = [...plan].sort((a, b) => a.order - b.order).map((item) => item.index)
  assert.deepEqual(byOrder, [0, 2, 3, 1, 4]) // shop (s1, s3, Lauf s4), dann blog (s2, s6)
  assert.deepEqual(plan.map((item) => item.group), ["pShop", "pBlog", "pShop", "pShop", "pBlog"])
})

test("Planung: Überschrift nur an der ersten Zeile je Gruppe und nur ab 2 Projekten im Abschnitt", () => {
  const two = planSection([row(0, "s1"), row(1, "s2"), row(2, "s3")], lookup)
  assert.deepEqual(two.map((item) => item.first), [true, true, false])
  assert.deepEqual(two.filter((item) => item.first).map((item) => item.head), ["shop", "blog"])
  const one = planSection([row(0, "s1"), row(1, "s3"), row(2, "s4")], lookup) // alles shop (Lauf zählt zum Hauptprojekt)
  assert.ok(one.every((item) => !item.first), "ein Projekt: keine Überschrift")
  assert.deepEqual(planSection([], lookup), [])
})

test("Planung: Läufe zählen als Hauptprojekt – Shop und Lauf allein ergeben keine Überschrift, aber die Lauf-Beschriftung", () => {
  const plan = planSection([row(0, "s1"), row(1, "s4")], lookup)
  assert.ok(plan.every((item) => !item.first))
  assert.equal(plan[1]!.run, "shop › lauf-1")
})

test("Planung: Zeilen ohne Zuordnung stehen am Ende des Bereichs und zählen nicht als eigenes Projekt", () => {
  const plan = planSection([row(0, "unbekannt"), row(1, "s1"), row(2, "s2")], lookup)
  const order = [...plan].sort((a, b) => a.order - b.order).map((item) => item.index)
  assert.deepEqual(order, [1, 2, 0])
  assert.equal(plan[0]!.first, false)
  // nur eine echte Gruppe + Unzugeordnete: keine Überschrift
  assert.ok(planSection([row(0, "unbekannt"), row(1, "s1")], lookup).every((item) => !item.first))
})

test("Zusammenspiel mit „Aktuell“: aktuelle Zeilen liegen unter dem Kopf „Zuletzt“ (2), die übrigen darüber; je Bereich Gruppen für sich", () => {
  const rows = [row(0, "s1"), row(1, "s2", { current: true }), row(2, "s3", { current: true }), row(3, "s6"), row(4, "s5")]
  const plan = planSection(rows, lookup)
  const current = plan.filter((item) => rows[item.index]!.current)
  const rest = plan.filter((item) => !rows[item.index]!.current)
  assert.ok(current.every((item) => item.order < 0), "aktuell: negativ, also vor dem Kopf „Zuletzt“ (2)")
  assert.ok(rest.every((item) => item.order >= BASE.rest), "übrige: ab BASE.rest, also hinter dem Kopf „Zuletzt“")
  assert.ok(Math.max(...current.map((item) => item.order)) < 1 && BASE.rest > 2)
  // Gruppen im Bereich „aktuell“: blog (s2) zuerst, dann shop (s3) – Reihenfolge der App
  assert.deepEqual([...current].sort((a, b) => a.order - b.order).map((item) => item.group), ["pBlog", "pShop"])
  // Die Überschrift gehört je Bereich zur ersten Zeile der Gruppe
  assert.equal(current.filter((item) => item.first).length, 2)
  assert.equal(rest.filter((item) => item.first).length, 3) // shop (s1), blog (s6), Hilfslauf-Gruppe (s5)
})

test("Order-Werte: genügend Platz je Gruppe (auch bei sehr langen Listen) und eindeutig innerhalb einer Gruppe", () => {
  const many = Array.from({ length: 120 }, (_, i) => row(i, i % 2 ? "s1" : "s2"))
  const plan = planSection(many, lookup)
  const orders = plan.map((item) => item.order)
  assert.equal(new Set(orders).size, orders.length, "alle Werte verschieden")
  assert.ok(120 * ROW_STEP < GROUP_STEP)
  const first = plan.filter((item) => item.group === "pBlog")
  const second = plan.filter((item) => item.group === "pShop")
  assert.ok(Math.max(...first.map((item) => item.order)) < Math.min(...second.map((item) => item.order)), "Gruppen überlappen nicht")
})

test("Planung: Schalter „einzeln“ trennt Kinder als eigene Gruppe mit Überschrift", () => {
  const plan = planSection([row(0, "s1"), row(1, "s4")], lookup, { flat: true })
  assert.deepEqual(plan.map((item) => item.first), [true, true])
  assert.deepEqual(plan.map((item) => item.head), ["shop", "lauf-1"])
})
