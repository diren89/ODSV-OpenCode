import assert from "node:assert/strict"
import { test } from "node:test"
import { buildTree, canBeParent, inferHome, tileLabel, depthOf, displayName, hideableNames, isInside, isTempPath, normalizePath, type ProjectRef, type SessionRef } from "./project-tree.ts"

// Alle Pfade und Namen sind erfunden.
const env = { home: "/home/x", tmp: "/var/folders/ab/cd/T" }
const proj = (id: string, canonical: string, name?: string): ProjectRef => ({ id, canonical, name })

const base = [
  proj("home", "/home/x"),
  proj("root", "/"),
  proj("main", "/home/x/work/shop"),
  proj("run1", "/home/x/work/shop/.agent/work/runs/r1"),
  proj("run2", "/home/x/work/shop/.agent/work/runs/r2"),
  proj("other", "/home/x/work/blog"),
]

test("Pfade: Normalisierung, Tiefe, echter Präfix mit Trenner", () => {
  assert.equal(normalizePath("/a/b/"), "/a/b")
  assert.equal(normalizePath("C:\\Users\\x\\p\\"), "C:/Users/x/p")
  assert.equal(normalizePath("/"), "/")
  assert.equal(depthOf("/"), 0)
  assert.equal(depthOf("/home/x/work"), 3)
  assert.equal(isInside("/home/x/work/shop/sub", "/home/x/work/shop"), true)
  assert.equal(isInside("/home/x/work/shop-2", "/home/x/work/shop"), false) // nur Zeichenpräfix
  assert.equal(isInside("/home/x/work/shop", "/home/x/work/shop"), false) // gleich
  assert.equal(isInside("/a", "/"), true)
})

test("Elternprojekt: nicht Home, nicht „/“, nicht Elternordner von Home, nicht Temp, mindestens 3 Segmente", () => {
  assert.equal(canBeParent("/home/x", env), false)
  assert.equal(canBeParent("/", env), false)
  assert.equal(canBeParent("/home", env), false)
  assert.equal(canBeParent("/home/x/work", env), true)
  assert.equal(canBeParent("/home/x/work/shop", env), true)
  assert.equal(canBeParent("/var/folders/ab/cd/T/opencode/x", env), false)
  assert.equal(canBeParent("/tmp/foo/bar", {}), false)
  assert.equal(canBeParent("/srv/a", {}), false) // nur 2 Segmente, ohne Umgebung
  assert.equal(canBeParent("/srv/a/b", {}), true)
  // ohne bekannte Umgebung schützt die Mindesttiefe vor Home (2 Segmente)
  assert.equal(canBeParent("/Users/x", {}), false)
})

test("Temp-Erkennung: Umgebung und bekannte Muster", () => {
  assert.equal(isTempPath("/var/folders/ab/cd/T/opencode/p", env), true)
  assert.equal(isTempPath("/private/var/folders/ab/cd/T/x", {}), true)
  assert.equal(isTempPath("/tmp/run", {}), true)
  assert.equal(isTempPath("/opt/tmp-tools/x", {}), false)
  assert.equal(isTempPath("/data/t/x", { tmp: "/data/t" }), true)
  assert.equal(isTempPath("C:/Users/x/AppData/Local/Temp/p", {}), true)
  assert.equal(isTempPath("/home/x/work/shop", env), false)
})

test("Regel 1 (Ordner): Läufe unter dem Ordner des Hauptprojekts sind Kinder; Home und „/“ nehmen nichts auf", () => {
  const tree = buildTree(base, [], env)
  assert.equal(tree.parentOf("run1"), "main")
  assert.equal(tree.parentOf("run2"), "main")
  assert.deepEqual(tree.childrenOf("main"), ["run1", "run2"])
  assert.equal(tree.ruleOf("run1"), "folder")
  assert.equal(tree.parentOf("main"), undefined, "unter Home liegend, aber Home ist kein Elternprojekt")
  assert.equal(tree.parentOf("other"), undefined)
  assert.equal(tree.parentOf("home"), undefined)
  assert.deepEqual(tree.roots(), ["home", "root", "main", "other"])
  assert.equal(tree.mainOf("run1"), "main")
  assert.equal(tree.mainOf("other"), "other")
})

test("Regel 1: der tiefste Kandidat gewinnt; Ketten werden zum Hauptprojekt aufgelöst", () => {
  const projects = [proj("a", "/home/x/work/a"), proj("b", "/home/x/work/a/sub/b"), proj("c", "/home/x/work/a/sub/b/runs/c")]
  const tree = buildTree(projects, [], env)
  assert.equal(tree.parentOf("c"), "a", "Kind eines Kindes → Hauptprojekt")
  assert.equal(tree.parentOf("b"), "a")
  assert.deepEqual(tree.childrenOf("a"), ["b", "c"])
  assert.deepEqual(tree.roots(), ["a"])
})

test("Regel 1: Geschwister mit ähnlichem Namen werden nicht verwechselt (Pfadgrenze)", () => {
  const tree = buildTree([proj("a", "/home/x/work/shop"), proj("b", "/home/x/work/shop-2")], [], env)
  assert.equal(tree.parentOf("b"), undefined)
})

test("Regel 2 (Elternsitzung): Projekt ohne Pfadbezug, dessen Wurzelsitzungen von einem anderen Projekt gestartet wurden", () => {
  const projects = [proj("main", "/home/x/work/shop"), proj("side", "/home/x/other/probe")]
  const sessions: SessionRef[] = [
    { id: "s1", projectID: "main" },
    { id: "p1", projectID: "side", parentID: "s1" },
    { id: "p2", projectID: "side", parentID: "s1" },
  ]
  const tree = buildTree(projects, sessions, env)
  assert.equal(tree.parentOf("side"), "main")
  assert.equal(tree.ruleOf("side"), "session")
})

test("Regel 2: Mehrheit bei gemischten Eltern; Gleichstand stabil; Selbstverweis und unbekannte Sitzung ignoriert", () => {
  const projects = [proj("a", "/home/x/work/a"), proj("b", "/home/x/work/b"), proj("c", "/home/x/other/c")]
  const sessions: SessionRef[] = [
    { id: "sa", projectID: "a" }, { id: "sb", projectID: "b" },
    { id: "c1", projectID: "c", parentID: "sb" }, { id: "c2", projectID: "c", parentID: "sb" }, { id: "c3", projectID: "c", parentID: "sa" },
    { id: "c4", projectID: "c", parentID: "c1" }, // Elternsitzung im eigenen Projekt: zählt nicht
    { id: "c5", projectID: "c", parentID: "unbekannt" },
  ]
  assert.equal(buildTree(projects, sessions, env).parentOf("c"), "b")
  const tie = buildTree(projects, [{ id: "sa", projectID: "a" }, { id: "sb", projectID: "b" }, { id: "c1", projectID: "c", parentID: "sa" }, { id: "c2", projectID: "c", parentID: "sb" }], env)
  assert.equal(tie.parentOf("c"), "a") // kleinerer Pfad
})

test("Regel 2: Home oder „/“ als Elternprojekt zählt nicht (sonst fiele alles darunter)", () => {
  const projects = [proj("home", "/home/x"), proj("c", "/home/x/other/c")]
  const tree = buildTree(projects, [{ id: "h", projectID: "home" }, { id: "c1", projectID: "c", parentID: "h" }], env)
  assert.equal(tree.parentOf("c"), undefined)
})

test("Regel 1 geht vor Regel 2", () => {
  const projects = [proj("a", "/home/x/work/a"), proj("b", "/home/x/work/b"), proj("run", "/home/x/work/a/runs/r")]
  const tree = buildTree(projects, [{ id: "sb", projectID: "b" }, { id: "r1", projectID: "run", parentID: "sb" }], env)
  assert.equal(tree.parentOf("run"), "a")
  assert.equal(tree.ruleOf("run"), "folder")
})

test("Regel 3 (Hilfsläufe): Temp-Ordner ohne Bezug; mit Elternsitzung werden sie zu Kindern", () => {
  const projects = [proj("main", "/home/x/work/shop"), proj("t1", "/var/folders/ab/cd/T/opencode/p1"), proj("t2", "/tmp/probe"), proj("t3", "/var/folders/ab/cd/T/opencode/p3")]
  const tree = buildTree(projects, [{ id: "s", projectID: "main" }, { id: "x", projectID: "t3", parentID: "s" }], env)
  assert.equal(tree.isHelper("t1"), true)
  assert.equal(tree.isHelper("t2"), true)
  assert.equal(tree.ruleOf("t1"), "helper")
  assert.equal(tree.isHelper("t3"), false, "von einer Sitzung des Hauptprojekts gestartet: Kind")
  assert.equal(tree.parentOf("t3"), "main")
  assert.deepEqual(tree.helpers(), ["t1", "t2"])
  assert.deepEqual(tree.roots(), ["main"])
})

test("Zyklen: Elternsitzungen im Kreis lassen niemanden verschwinden", () => {
  const projects = [proj("a", "/srv/x/a/p"), proj("b", "/srv/y/b/p")]
  const sessions: SessionRef[] = [
    { id: "sa", projectID: "a", parentID: "sb" },
    { id: "sb", projectID: "b", parentID: "sa" },
  ]
  const tree = buildTree(projects, sessions, {})
  assert.deepEqual(tree.roots().sort(), ["a", "b"])
  assert.equal(tree.parentOf("a"), undefined)
  assert.equal(tree.parentOf("b"), undefined)
  assert.equal(tree.ruleOf("a"), undefined)
})

test("Ohne Umgebung (Home unbekannt): die Mindesttiefe schützt Home und „/“", () => {
  const projects = [proj("home", "/Users/x"), proj("root", "/"), proj("main", "/Users/x/work/shop"), proj("run", "/Users/x/work/shop/runs/r")]
  const tree = buildTree(projects, [], {})
  assert.equal(tree.parentOf("main"), undefined)
  assert.equal(tree.parentOf("run"), "main")
})

test("Leere Eingaben und unbekannte Ids", () => {
  const tree = buildTree([], [], env)
  assert.deepEqual(tree.roots(), [])
  assert.equal(tree.parentOf("nix"), undefined)
  assert.deepEqual(tree.childrenOf("nix"), [])
  assert.equal(tree.isHelper("nix"), false)
  assert.equal(tree.mainOf("nix"), "nix")
})

test("Ausblendbare Namen: nur eindeutige Namen von Kindern und Hilfsläufen", () => {
  const projects = [
    proj("main", "/home/x/work/shop"),
    proj("r1", "/home/x/work/shop/runs/lauf-1"),
    proj("r2", "/home/x/work/shop/runs/shared"),
    proj("blog", "/home/x/work/shared"), // Hauptprojekt mit gleichem Anzeigenamen wie r2
    proj("named", "/home/x/work/shop/runs/zz", "Mein Lauf"),
    proj("t", "/tmp/probe"),
  ]
  const tree = buildTree(projects, [], env)
  assert.deepEqual([...hideableNames(projects, tree)].sort(), ["Mein Lauf", "lauf-1", "probe"])
  assert.equal(displayName(proj("x", "/a/b/c/")), "c")
  assert.equal(displayName(proj("x", "/a/b", "Anzeige")), "Anzeige")
})

test("Home ableiten: Projektpfad mit 2 Segmenten unter /Users oder /home, der andere Projekte enthält", () => {
  assert.equal(inferHome([proj("h", "/home/x"), proj("a", "/home/x/work/a")]), "/home/x")
  assert.equal(inferHome([proj("h", "/Users/anna"), proj("a", "/Users/anna/p/a")]), "/Users/anna")
  assert.equal(inferHome([proj("a", "/home/x/work/a")]), undefined)
  assert.equal(inferHome([proj("h", "/srv/data"), proj("a", "/srv/data/a/b")]), undefined) // kein Benutzerordner
  assert.equal(inferHome([proj("h", "/home/x")]), undefined) // enthält nichts
})

test("Kachelbeschriftung: „Hauptprojekt › Unterprojekt“ nur bei Kindern", () => {
  assert.equal(tileLabel("shop", "lauf-1"), "shop › lauf-1")
  assert.equal(tileLabel("shop", "shop"), "shop")
  assert.equal(tileLabel("shop", undefined), "shop")
  assert.equal(tileLabel(undefined, "lauf-1"), "lauf-1")
  assert.equal(tileLabel(undefined, undefined), undefined)
})
