import assert from "node:assert/strict"
import { test } from "node:test"
import { createSessionIndex, MAX_SINGLE, MISS_TTL, ROOTS_TTL, type IndexEntry } from "./sidebar-index.ts"
import { runKey, planSectionRuns, GROUP_STEP, ROW_STEP, BASE, type ProjectLookup, type RowInput } from "./sidebar-groups.ts"
import { aliasTree, buildTree, mergeAliases, type ProjectRef } from "./project-tree.ts"
import { resolvePaths } from "./paths-main.ts"

// Alle Pfade, Ids und Namen sind erfunden.
const projects: ProjectRef[] = [
  { id: "pShop", canonical: "/home/x/work/shop" },
  { id: "pRunA", canonical: "/home/x/work/shop/runs/lauf-a" },
  { id: "pRunB", canonical: "/home/x/work/shop/runs/lauf-b" },
  { id: "pBlog", canonical: "/home/x/work/blog" },
]
const tree = buildTree(projects, [], { home: "/home/x", tmp: "/tmp" })
const names: Record<string, string> = { pShop: "shop", pRunA: "lauf-a", pRunB: "lauf-b", pBlog: "blog" }
const sessionProject: Record<string, string> = { s1: "pShop", s2: "pRunA", s3: "pRunB", s4: "pBlog", s5: "pShop", s6: "pRunA" }
const lookup: ProjectLookup = {
  projectOf: (id) => sessionProject[id],
  mainOf: (id) => tree.mainOf(id),
  isHelper: (id) => tree.isHelper(id),
  nameOf: (id) => names[id],
}
const row = (index: number, sessionID: string, extra: Partial<RowInput> = {}): RowInput => ({ index, sessionID, current: false, status: "ready", ...extra })

// ── Index (Zeilen ohne Eintrag im App-Speicher) ────────────────────

function indexHarness(roots: IndexEntry[], single: Record<string, IndexEntry> = {}) {
  let time = 1_000_000
  const calls = { roots: 0, one: [] as string[] }
  const index = createSessionIndex({
    fetchRoots: async () => (calls.roots++, roots),
    fetchOne: async (id) => (calls.one.push(id), single[id]),
    now: () => time,
  })
  return { index, calls, advance: (ms: number) => (time += ms) }
}

test("Index: lädt die Wurzeln einmal und kennt danach jede Sitzung (App-Speicher nicht nötig)", async () => {
  const h = indexHarness([{ id: "s1", projectID: "pShop" }, { id: "s2", projectID: "pRunA" }])
  assert.equal(h.index.get("s1"), undefined)
  assert.equal(await h.index.ensure(["s1", "s2"]), true)
  assert.equal(h.index.get("s2")?.projectID, "pRunA")
  assert.equal(h.calls.roots, 1)
  assert.equal(await h.index.ensure(["s1", "s2"]), false, "innerhalb der Frist nichts Neues")
  assert.equal(h.calls.roots, 1)
})

test("Index: unbekannte Ids einzeln nachladen, begrenzt; Negativ-Cache verhindert Wiederholung", async () => {
  const h = indexHarness([], { x: { id: "x", projectID: "pBlog", parentID: "s1" } })
  await h.index.ensure(["x", "fehlt"])
  assert.equal(h.index.get("x")?.projectID, "pBlog")
  assert.deepEqual(h.calls.one.sort(), ["fehlt", "x"])
  h.advance(ROOTS_TTL + 1)
  await h.index.ensure(["x", "fehlt"])
  assert.deepEqual(h.calls.one.filter((id) => id === "fehlt").length, 1, "unbekannte Id nicht erneut innerhalb von MISS_TTL")
  h.advance(MISS_TTL)
  await h.index.ensure(["fehlt"])
  assert.equal(h.calls.one.filter((id) => id === "fehlt").length, 2)
  const many = Array.from({ length: MAX_SINGLE + 10 }, (_, i) => `m${i}`)
  const h2 = indexHarness([])
  await h2.index.ensure(many)
  assert.equal(h2.calls.one.length, MAX_SINGLE, "höchstens MAX_SINGLE Einzelabrufe je Lauf")
})

test("Index: gleichzeitige Aufrufe teilen sich einen Abruf; Fehler brechen nicht ab", async () => {
  const h = indexHarness([{ id: "s1", projectID: "pShop" }])
  await Promise.all([h.index.ensure(["s1"]), h.index.ensure(["s1"]), h.index.ensure(["s1"])])
  assert.equal(h.calls.roots, 1)
  const broken = createSessionIndex({ fetchRoots: async () => { throw new Error("offline") }, fetchOne: async () => undefined, now: () => 1 })
  assert.equal(await broken.ensure(["a"]), false)
  assert.equal(broken.get("a"), undefined)
})

// ── Alias (realpath, gestubbt) ─────────────────────────────────────

test("Alias: Projekte mit gleichem echten Pfad werden zusammengeführt; das mit dem echten Pfad gewinnt", () => {
  const list: ProjectRef[] = [
    { id: "pAlias", canonical: "/home/x/link/shop" },
    { id: "pShop", canonical: "/home/x/work/shop" },
    { id: "pRun", canonical: "/home/x/link/shop/runs/lauf" },
    { id: "pBlog", canonical: "/home/x/work/blog" },
  ]
  const real = { "/home/x/link/shop": "/home/x/work/shop", "/home/x/link/shop/runs/lauf": "/home/x/work/shop/runs/lauf" }
  const merged = mergeAliases(list, real)
  assert.deepEqual(merged.projects.map((p) => p.id).sort(), ["pBlog", "pRun", "pShop"])
  assert.equal(merged.aliasOf.get("pAlias"), "pShop")
  assert.equal(merged.projects.find((p) => p.id === "pRun")!.canonical, "/home/x/work/shop/runs/lauf", "Pfad vergleichbar gemacht")
  // Baum: Lauf unter dem Alias-Pfad hängt jetzt am Hauptprojekt
  const t = aliasTree(buildTree(merged.projects, [], { home: "/home/x", tmp: "/tmp" }), merged.aliasOf)
  assert.equal(t.parentOf("pRun"), "pShop")
  assert.equal(t.mainOf("pAlias"), "pShop", "Alias-Id verhält sich wie das Hauptprojekt")
  assert.equal(t.parentOf("pAlias"), undefined)
})

test("Alias: ohne Alias bleibt alles gleich; zwei Alias-Pfade ohne echten Pfad → kleinste Id kanonisch", () => {
  const list: ProjectRef[] = [{ id: "b", canonical: "/l/x" }, { id: "a", canonical: "/m/y" }]
  assert.equal(mergeAliases(list, {}).aliasOf.size, 0)
  const merged = mergeAliases(list, { "/l/x": "/echt/z", "/m/y": "/echt/z" })
  assert.deepEqual(merged.projects.map((p) => p.id), ["a"])
  assert.equal(merged.aliasOf.get("b"), "a")
})

test("Pfade im Hauptprozess: nur absolute Pfade, Fehler werden übergangen, unveränderte Pfade fehlen im Ergebnis; Anzahl begrenzt", () => {
  const real = (path: string) => {
    if (path === "/kaputt") throw new Error("ENOENT")
    return path.replace("/link", "/work")
  }
  assert.deepEqual(resolvePaths(["/home/x/link/p", "/home/x/work/q", "relativ", "/kaputt", 5 as unknown as string], real), { "/home/x/link/p": "/home/x/work/p" })
  assert.equal(Object.keys(resolvePaths(Array.from({ length: 800 }, (_, i) => `/a/link/${i}`), real)).length, 500)
})

// ── Lauf-Aufklapper: Aufteilung, Ordnung, Sichtbarkeit ─────────────

test("Läufe: Hauptzeilen zuerst, dann Aufklapper, dann Läufe; Läufe eingeklappt (ausgeblendet)", () => {
  const plan = planSectionRuns([row(0, "s2"), row(1, "s1"), row(2, "s6"), row(3, "s5")], lookup, { section: "recent" })
  const byIndex = (i: number) => plan.rows.find((r) => r.index === i)!
  assert.deepEqual(plan.rows.map((r) => r.group), ["pShop", "pShop", "pShop", "pShop"], "alle vier gehören zur Gruppe shop")
  const mains = [byIndex(1), byIndex(3)].map((r) => r.order)
  const runs = [byIndex(0), byIndex(2)].map((r) => r.order)
  assert.ok(Math.max(...mains) < plan.runs[0]!.order && plan.runs[0]!.order < Math.min(...runs), "Hauptzeilen < Aufklapper < Läufe")
  assert.equal(plan.runs.length, 1)
  assert.deepEqual([plan.runs[0]!.total, plan.runs[0]!.open, plan.runs[0]!.hasMain], [2, false, true])
  assert.ok(byIndex(0).hidden && byIndex(2).hidden, "eingeklappt")
  assert.ok(!byIndex(1).hidden && !byIndex(3).hidden)
  assert.ok(byIndex(0).isRun && !byIndex(1).isRun)
  assert.equal(byIndex(0).run, "shop › lauf-a")
})

test("Läufe: Aufklapper belegt den Platz +1 nach der letzten Hauptzeile, Läufe folgen; Subagenten-Knoten (+1) bleiben dazwischen frei", () => {
  const plan = planSectionRuns([row(0, "s1"), row(1, "s5"), row(2, "s2"), row(3, "s3")], lookup, { section: "recent", runsOpen: new Set([runKey("recent", "pShop")]) })
  const orders = plan.rows.map((r) => r.order - BASE.rest)
  assert.deepEqual(orders, [0, 10, 30, 40], "Hauptzeilen 0 und 10, Platz 20 gehört dem Aufklapper (+1), Läufe 30 und 40")
  assert.equal(plan.runs[0]!.order - BASE.rest, 21)
  assert.ok(plan.runs[0]!.open)
  assert.ok(plan.rows.every((r) => !r.hidden), "aufgeklappt: alles sichtbar")
  for (const r of plan.rows) assert.ok(r.order % ROW_STEP === BASE.rest % ROW_STEP, "Zeilen im Abstand ROW_STEP, +1 und +2 bleiben frei")
})

test("Läufe: wartender Lauf (Freigabe/Rückfrage) bleibt sichtbar, auch eingeklappt; Zähler nennt ihn", () => {
  const plan = planSectionRuns([row(0, "s1"), row(1, "s2", { status: "approval" }), row(2, "s3", { status: "working" }), row(3, "s6", { status: "input" })], lookup, { section: "recent" })
  const hidden = plan.rows.map((r) => r.hidden)
  assert.deepEqual(hidden, [false, false, true, false])
  assert.deepEqual([plan.runs[0]!.total, plan.runs[0]!.waiting, plan.runs[0]!.running], [3, 2, 1])
})

test("Läufe: „Aktuell“ wird nie eingeklappt und hat keinen Aufklapper; Läufe dort tragen „Hauptprojekt › Lauf“", () => {
  const plan = planSectionRuns([row(0, "s2", { current: true }), row(1, "s1"), row(2, "s3")], lookup, { section: "recent" })
  const cur = plan.rows.find((r) => r.index === 0)!
  assert.equal(cur.hidden, false)
  assert.equal(cur.run, "shop › lauf-a")
  assert.ok(cur.order < 0, "aktuell: unter dem Kopf „Zuletzt“ (negativ)")
  assert.equal(plan.runs.length, 1, "nur der Rest hat einen Aufklapper")
  assert.equal(plan.runs[0]!.total, 1)
  assert.ok(plan.rows.find((r) => r.index === 2)!.hidden)
})

test("Läufe: Gruppe nur mit Läufen, ohne Hauptzeile → Überschrift trotzdem, auch bei einem einzigen Projekt", () => {
  const plan = planSectionRuns([row(0, "s2"), row(1, "s3")], lookup, { section: "recent" })
  assert.equal(plan.runs.length, 1)
  assert.equal(plan.runs[0]!.hasMain, false)
  assert.equal(plan.runs[0]!.head, "shop")
  assert.ok(plan.rows.every((r) => r.hidden), "eingeklappt")
  // Überschrift gehört dem Aufklapper (keine sichtbare Zeile davor): keine Zeile trägt sie
  assert.ok(plan.rows.every((r) => !r.first))
  // mit einem wartenden Lauf: die sichtbare Zeile kommt NACH dem Aufklapper → die Überschrift bleibt beim Aufklapper
  const waiting = planSectionRuns([row(0, "s2", { status: "approval" }), row(1, "s3")], lookup, { section: "recent" })
  assert.ok(waiting.rows.every((r) => !r.first))
})

test("Läufe: Überschriften ab 2 Gruppen an der ersten sichtbaren Hauptzeile; ein Projekt mit Hauptzeile und Läufen: keine", () => {
  const two = planSectionRuns([row(0, "s1"), row(1, "s4"), row(2, "s2")], lookup, { section: "recent" })
  assert.deepEqual(two.rows.map((r) => r.first), [true, true, false])
  const one = planSectionRuns([row(0, "s1"), row(1, "s2")], lookup, { section: "recent" })
  assert.ok(one.rows.every((r) => !r.first))
})

test("Läufe: „Unterprojekte einzeln“ (flat) schaltet den Aufklapper aus; Läufe sind eigene Gruppen", () => {
  const plan = planSectionRuns([row(0, "s1"), row(1, "s2")], lookup, { section: "recent", flat: true })
  assert.equal(plan.runs.length, 0)
  assert.ok(plan.rows.every((r) => !r.hidden && !r.isRun))
  assert.deepEqual(plan.rows.map((r) => r.group), ["pShop", "pRunA"])
})

test("Läufe: Zustandsschlüssel je Abschnitt und Hauptprojekt – derselbe Lauf-Block ist in zwei Abschnitten unabhängig", () => {
  assert.equal(runKey("recent", "pShop"), "recent|pShop")
  const open = new Set([runKey("recent", "pShop")])
  const recent = planSectionRuns([row(0, "s1"), row(1, "s2")], lookup, { section: "recent", runsOpen: open })
  const archived = planSectionRuns([row(0, "s1"), row(1, "s2")], lookup, { section: "archived", runsOpen: open })
  assert.equal(recent.runs[0]!.open, true)
  assert.equal(archived.runs[0]!.open, false)
})

test("Läufe: Platz je Gruppe reicht für viele Läufe samt Aufklapper (ROW_STEP·n < GROUP_STEP)", () => {
  const many = Array.from({ length: 200 }, (_, i) => row(i, i % 2 ? "s2" : "s1"))
  const plan = planSectionRuns(many, lookup, { section: "recent" })
  assert.ok(Math.max(...plan.rows.map((r) => r.order)) - BASE.rest < GROUP_STEP)
  assert.equal(new Set(plan.rows.map((r) => r.order)).size, plan.rows.length, "Order-Werte eindeutig")
})

// ── Befunde aus dem Browser-Nachbau (Alias, Überschrift am Aufklapper) ─

test("Alias ist kein Lauf: ein Alias-Projekt (mainOf ≠ eigene Id, aber kein Kind) gehört zur Gruppe seines Hauptprojekts ohne Lauf-Aufklapper", () => {
  const aliasLookup: ProjectLookup = {
    projectOf: (id) => ({ a1: "pAlias", a2: "pShop" })[id],
    mainOf: (id) => (id === "pAlias" ? "pShop" : id),
    isChild: () => false, // Alias ist kein Kind
    isHelper: () => false,
    nameOf: (id) => ({ pAlias: "shop", pShop: "shop" })[id],
  }
  const plan = planSectionRuns([row(0, "a1"), row(1, "a2")], aliasLookup, { section: "recent" })
  assert.deepEqual(plan.rows.map((r) => r.group), ["pShop", "pShop"])
  assert.ok(plan.rows.every((r) => !r.isRun && !r.hidden))
  assert.equal(plan.runs.length, 0)
  // Ohne isChild (ältere Lookups) bliebe es beim bisherigen Verhalten: mainOf ≠ id zählt als Kind
  const legacy: ProjectLookup = { ...aliasLookup, isChild: undefined }
  assert.equal(planSectionRuns([row(0, "a1")], legacy, { section: "recent" }).runs.length, 1)
})

test("Gruppe nur mit Läufen: der Aufklapper trägt die Überschrift (showHead), auch bei einem einzigen Projekt", () => {
  const only = planSectionRuns([row(0, "s2"), row(1, "s3")], lookup, { section: "recent" })
  assert.equal(only.runs[0]!.showHead, true)
  assert.equal(only.runs[0]!.head, "shop")
  assert.ok(only.rows.every((r) => !r.first), "keine Zeile trägt die Überschrift")
  const mixed = planSectionRuns([row(0, "s1"), row(1, "s2")], lookup, { section: "recent" })
  assert.equal(mixed.runs[0]!.showHead, false, "mit Hauptzeile trägt die Zeile die Überschrift (falls nötig), nicht der Aufklapper")
  const two = planSectionRuns([row(0, "s2"), row(1, "s4")], lookup, { section: "recent" })
  assert.equal(two.runs[0]!.showHead, true, "ab 2 Gruppen ebenfalls: die Gruppe hat keine Hauptzeile")
})
