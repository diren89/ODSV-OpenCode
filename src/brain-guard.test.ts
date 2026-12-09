import assert from "node:assert/strict"
import { test } from "node:test"
import { dirname, resolve } from "node:path"
import {
  checkCall,
  cleanClarify,
  toClarify,
  LockTimeoutError,
  lockKeys,
  parseConfig,
  parsePatch,
  vaultOf,
  WriteQueue,
  type CheckContext,
  type GuardConfig,
  type GuardFs,
} from "./brain-guard.ts"

// Nur erfundene Pfade. Das Dateisystem ist eine Attrappe: Ordner, Dateien (Inhalt) und Symlinks.
const VAULT = "/home/x/vault"
const big = "Eine Zeile mit genug Inhalt für die Größenprüfung.\n".repeat(10)

function makeFs(files: Record<string, string>, dirs: string[], links: Record<string, string> = {}): GuardFs {
  const dirSet = new Set(dirs.map((d) => resolve(d)))
  const real = (p: string): string | undefined => {
    const abs = resolve(p)
    for (const [from, to] of Object.entries(links)) {
      if (abs === from || abs.startsWith(from + "/")) return real(to + abs.slice(from.length))
    }
    return dirSet.has(abs) || abs in files ? abs : undefined
  }
  return {
    realpath: real,
    stat: (p) => {
      const r = real(p)
      if (r === undefined) return undefined
      return r in files ? { kind: "file", size: Buffer.byteLength(files[r]!) } : { kind: "dir", size: 0 }
    },
    read: (p) => {
      const r = real(p)
      return r === undefined ? undefined : files[r]
    },
  }
}

const dirs = [VAULT, `${VAULT}/wiki`, `${VAULT}/wiki/tasks`, `${VAULT}/Logs`, `${VAULT}/raw`, `${VAULT}/.obsidian`, `${VAULT}/Bases`, `${VAULT}/.agents`, "/home/x/outside"]
const files: Record<string, string> = {
  [`${VAULT}/wiki/offene-fragen.md`]: big,
  [`${VAULT}/wiki/note.md`]: big,
  [`${VAULT}/Logs/2026-12-09.md`]: "**10:00** - erste Zeile\n" + big,
  [`${VAULT}/raw/alt.md`]: big,
  [`${VAULT}/_CLAUDE.md`]: big,
  [`${VAULT}/.obsidian/app.json`]: "{}",
  [`${VAULT}/wiki/klein.md`]: "kurz",
  "/home/x/outside/secret.md": big,
}
const fs = makeFs(files, dirs, { [`${VAULT}/wiki/ausweg`]: "/home/x/outside", [`${VAULT}/wiki/linkfile.md`]: "/home/x/outside/secret.md" })
const ctx: CheckContext = { vault: { lexical: VAULT, real: VAULT }, sessionDir: VAULT }
const ctxClarify: CheckContext = { ...ctx, clarify: "wiki/offene-fragen.md" }
const call = (tool: string, input: unknown) => checkCall({ tool, input }, ctx, fs)
const callWith = (tool: string, input: unknown) => checkCall({ tool, input }, ctxClarify, fs)
const msg = (d: ReturnType<typeof call>) => (d.action === "deny" ? d.message : "")
const code = (d: ReturnType<typeof call>) => (d.action === "deny" ? d.code : d.action)

test("Konfiguration: ohne Vault ist der Wächter aus", () => {
  assert.equal(parseConfig(undefined), undefined)
  assert.equal(parseConfig({}), undefined)
  assert.equal(parseConfig({ brainGuard: {} }), undefined)
  assert.equal(parseConfig({ brainGuard: { vaults: ["relativ/pfad"] } }), undefined)
  assert.equal(parseConfig({ brainGuard: { vaults: [VAULT], enabled: false } }), undefined)
})

test("Konfiguration: ein oder mehrere Vaults, Standard-Agenten", () => {
  assert.deepEqual(parseConfig({ brainGuard: { vault: VAULT } }), { vaults: [VAULT], agents: ["brain-chat", "brain-routine"] })
  assert.deepEqual(parseConfig({ brainGuard: { vaults: [VAULT, "/home/y/v2"], agents: ["a"] } }), { vaults: [VAULT, "/home/y/v2"], agents: ["a"] })
})

test("Zuständigkeit: anderer Agent oder anderer Ordner wird durchgereicht", () => {
  const cfg: GuardConfig = { vaults: [VAULT], agents: ["brain-chat", "brain-routine"] }
  assert.ok(vaultOf(cfg, "brain-chat", VAULT, fs))
  assert.ok(vaultOf(cfg, "brain-routine", `${VAULT}/wiki`, fs))
  assert.equal(vaultOf(cfg, "coordinator", VAULT, fs), undefined)
  assert.equal(vaultOf(cfg, "brain-chat", "/home/x/outside", fs), undefined)
  assert.equal(vaultOf(cfg, "brain-chat", "/home/x/vault-zwei", fs), undefined)
  assert.equal(vaultOf(cfg, "brain-chat", undefined, fs), undefined)
})

test("Zuständigkeit: Sitzungsordner über Symlink in den Vault zählt", () => {
  const cfg: GuardConfig = { vaults: [VAULT], agents: ["brain-chat"] }
  const linked = makeFs({}, [VAULT, "/home/x/alias"], { "/home/x/alias": VAULT })
  assert.ok(vaultOf(cfg, "brain-chat", "/home/x/alias", linked))
})

test("write in bestehenden Ordner: erlaubt", () => {
  assert.equal(code(call("write", { path: "wiki/neu.md", content: "Inhalt" })), "allow")
  assert.equal(code(call("write", { path: `${VAULT}/wiki/neu.md`, content: "Inhalt" })), "allow")
})

test("neuer Ordner wird abgelehnt, mit Hinweis auf die Ordnerkarte", () => {
  const d = call("write", { path: "wiki/neu/x.md", content: "x" })
  assert.equal(code(d), "NEW_DIR")
  assert.match(d.action === "deny" ? d.message : "", /Ordnerkarte/)
  assert.equal(code(call("write", { path: "Logs/neu/x.md", content: "x" })), "NEW_DIR")
  assert.equal(code(call("write", { path: "raw/a/b/c.md", content: "x" })), "NEW_DIR")
})

test("Pfad außerhalb: ../ und absolut", () => {
  assert.equal(code(call("write", { path: "../outside.md", content: "x" })), "OUTSIDE")
  assert.equal(code(call("write", { path: "/home/x/outside/a.md", content: "x" })), "OUTSIDE")
  assert.equal(code(call("write", { path: "wiki/../../x.md", content: "x" })), "OUTSIDE")
  assert.equal(code(call("write", { path: "/home/x/vault-zwei/a.md", content: "x" })), "OUTSIDE")
})

test("Symlink-Ordner und Symlink-Datei führen nicht hinaus", () => {
  assert.equal(code(call("write", { path: "wiki/ausweg/neu.md", content: "x" })), "OUTSIDE")
  assert.equal(code(call("write", { path: "wiki/linkfile.md", content: "x" })), "OUTSIDE")
  assert.equal(code(call("edit", { path: "wiki/linkfile.md", oldString: "Eine", newString: "Zwei" })), "OUTSIDE")
})

test("Sperrbereiche: .obsidian, .agents, Bases, _CLAUDE.md (auch andere Schreibweise)", () => {
  assert.equal(code(call("write", { path: ".obsidian/app.json", content: "{}" })), "PROTECTED")
  assert.equal(code(call("write", { path: ".agents/x.py", content: "x" })), "PROTECTED")
  assert.equal(code(call("write", { path: "Bases/b.base", content: "x" })), "PROTECTED")
  assert.equal(code(call("edit", { path: "_CLAUDE.md", oldString: "Eine", newString: "Zwei" })), "PROTECTED")
  assert.equal(code(call("write", { path: "_claude.md", content: "x" })), "PROTECTED")
  assert.equal(code(call("write", { path: "./wiki/../.OBSIDIAN/x.json", content: "x" })), "PROTECTED")
})

test("raw: neue Datei ja, bestehende nein", () => {
  assert.equal(code(call("write", { path: "raw/neu.md", content: "x" })), "allow")
  assert.equal(code(call("write", { path: "raw/alt.md", content: "neu" + big })), "RAW_EXISTS")
  assert.equal(code(call("edit", { path: "raw/alt.md", oldString: "Eine Zeile mit genug Inhalt für die Größenprüfung.\nEine Zeile", newString: "X" })), "RAW_EXISTS")
})

test("Logs: Anhängen per write und edit erlaubt, Umschreiben nicht", () => {
  const log = files[`${VAULT}/Logs/2026-12-09.md`]!
  assert.equal(code(call("write", { path: "Logs/2026-12-09.md", content: log + "**11:00** - neu\n" })), "allow")
  assert.equal(code(call("write", { path: "Logs/2026-12-09.md", content: "ganz neu" + big })), "LOG_REWRITE")
  const lastLine = "Eine Zeile mit genug Inhalt für die Größenprüfung.\n"
  // oldString ist mehrfach vorhanden: nicht eindeutig, deshalb abgelehnt
  assert.equal(code(call("edit", { path: "Logs/2026-12-09.md", oldString: lastLine, newString: lastLine + "neu\n" })), "LOG_REWRITE")
  assert.equal(code(call("edit", { path: "Logs/2026-12-09.md", oldString: "**10:00** - erste Zeile", newString: "**10:00** - geändert" })), "LOG_REWRITE")
  assert.equal(code(call("edit", { path: "Logs/2026-12-09.md", oldString: "**10:00** - erste Zeile\n", newString: "neue Zeile vorn\n**10:00** - erste Zeile\n" })), "LOG_REWRITE")
  assert.equal(code(call("edit", { path: "Logs/2026-12-09.md", oldString: "gibt es nicht", newString: "x" })), "LOG_REWRITE")
})

test("Logs: edit hängt an das Dateiende an (genau am Ende, eindeutiger Text)", () => {
  const f = makeFs({ [`${VAULT}/Logs/t.md`]: "a\n**11:00** - letzte\n" }, dirs)
  const c = (input: unknown) => checkCall({ tool: "edit", input }, ctx, f)
  assert.equal(c({ path: "Logs/t.md", oldString: "**11:00** - letzte\n", newString: "**11:00** - letzte\n**12:00** - neu\n" }).action, "allow")
  assert.equal(c({ path: "Logs/t.md", oldString: "a\n", newString: "a\nvorn\n" }).action, "deny")
})

test("Leeren: große Datei nicht auf leer oder fast leer", () => {
  assert.equal(code(call("write", { path: "wiki/note.md", content: "" })), "EMPTYING")
  assert.equal(code(call("write", { path: "wiki/note.md", content: "  \n" })), "EMPTYING")
  assert.equal(code(call("write", { path: "wiki/note.md", content: "x" })), "EMPTYING")
  assert.equal(code(call("edit", { path: "wiki/note.md", oldString: big, newString: "" })), "EMPTYING")
})

test("Leeren: kleine Datei darf überschrieben werden, große mit echtem Inhalt auch", () => {
  assert.equal(code(call("write", { path: "wiki/klein.md", content: "" })), "allow")
  assert.equal(code(call("write", { path: "wiki/note.md", content: "# Neuer Inhalt der Notiz mit Text\n" })), "allow")
})

test("edit: normale Änderung in wiki erlaubt, fehlende Datei geht ans Werkzeug", () => {
  assert.equal(code(call("edit", { path: "wiki/note.md", oldString: "Eine Zeile mit genug Inhalt für die Größenprüfung.\nEine", newString: "Zwei\nEine" })), "allow")
  assert.equal(code(call("edit", { path: "wiki/fehlt.md", oldString: "a", newString: "b" })), "allow")
  assert.equal(code(call("edit", { path: "wiki/neu/fehlt.md", oldString: "a", newString: "b" })), "NEW_DIR")
})

test("Eingabe fehlt oder ist ungültig", () => {
  assert.equal(code(call("write", { content: "x" })), "INVALID")
  assert.equal(code(call("write", { path: "", content: "x" })), "INVALID")
  assert.equal(code(call("write", { path: "wiki/a.md" })), "INVALID")
  assert.equal(code(call("edit", { path: "wiki/note.md", oldString: 1, newString: "x" })), "INVALID")
  assert.equal(code(call("write", undefined)), "INVALID")
  assert.equal(code(call("write", { path: "wiki/a\0.md", content: "x" })), "INVALID")
})

test("patch: Add erlaubt, neuer Ordner, Delete, Move, raw/Logs-Update abgelehnt", () => {
  const patch = (text: string) => code(call("patch", { patchText: text }))
  assert.equal(patch("*** Begin Patch\n*** Add File: wiki/p.md\n+Zeile\n*** End Patch\n"), "allow")
  assert.equal(patch("*** Begin Patch\n*** Add File: wiki/neu/p.md\n+Zeile\n*** End Patch\n"), "NEW_DIR")
  assert.equal(patch("*** Begin Patch\n*** Delete File: wiki/note.md\n*** End Patch\n"), "DELETE")
  assert.equal(patch("*** Begin Patch\n*** Update File: wiki/note.md\n*** Move to: wiki/anders.md\n@@\n-a\n+b\n*** End Patch\n"), "RENAME")
  assert.equal(patch("*** Begin Patch\n*** Update File: Logs/2026-12-09.md\n@@\n-a\n+b\n*** End Patch\n"), "LOG_REWRITE")
  assert.equal(patch("*** Begin Patch\n*** Update File: _CLAUDE.md\n@@\n-a\n+b\n*** End Patch\n"), "PROTECTED")
  assert.equal(patch("*** Begin Patch\n*** Update File: wiki/note.md\n@@\n-a\n+b\n*** End Patch\n"), "allow")
  assert.equal(patch("kein Patch"), "INVALID")
  assert.equal(code(call("patch", {})), "INVALID")
})

test("parsePatch liest Operationen und Add-Inhalt", () => {
  assert.deepEqual(parsePatch("*** Begin Patch\n*** Add File: a.md\n+x\n+y\n*** Delete File: b.md\n*** End Patch\n"), [
    { kind: "add", path: "a.md", content: "x\ny" },
    { kind: "delete", path: "b.md" },
  ])
})

test("shell: nur brain_tools.py ohne Verkettung", () => {
  const sh = (command: string, workdir?: string) => code(call("shell", { command, ...(workdir ? { workdir } : {}) }))
  assert.equal(sh("python3 .agents/brain_tools.py --help"), "allow")
  assert.equal(sh("python3 .agents/brain_tools.py calendar 2026-12-09"), "allow")
  assert.equal(sh("python3 .agents/brain_tools.py"), "allow")
  assert.equal(sh("rm wiki/note.md"), "SHELL")
  assert.equal(sh("python3 .agents/brain_tools.py --help; touch wiki/x"), "SHELL")
  assert.equal(sh("python3 .agents/brain_tools.py x && rm y"), "SHELL")
  assert.equal(sh("python3 .agents/brain_tools.py x > wiki/note.md"), "SHELL")
  assert.equal(sh("python3 .agents/brain_tools.py $(rm x)"), "SHELL")
  assert.equal(sh("python3 .agents/brain_tools.py `id`"), "SHELL")
  assert.equal(sh("python3 /usr/bin/env"), "SHELL")
  assert.equal(sh("python3 .agents/brain_tools.py --help", "/home/x/outside"), "SHELL")
  assert.equal(sh("python3 .agents/brain_tools.py --help", `${VAULT}/wiki`), "SHELL")
  assert.equal(sh("python3 .agents/brain_tools.py --help", VAULT), "allow")
})

test("Worktree-Werkzeuge sind gesperrt, lesende Werkzeuge werden durchgereicht", () => {
  assert.equal(code(call("opencode_worktree_remove", { directory: "/x" })), "TOOL")
  assert.equal(code(call("read", { path: "wiki/note.md" })), "pass")
  assert.equal(code(call("grep", { pattern: "x" })), "pass")
})

test("lockKeys: ein Schlüssel je Datei, Patch sortiert", () => {
  assert.deepEqual(lockKeys({ tool: "write", input: { path: "wiki/A.md" } }, VAULT), [`${VAULT}/wiki/a.md`])
  assert.deepEqual(lockKeys({ tool: "edit", input: { path: `${VAULT}/wiki/a.md` } }, VAULT), [`${VAULT}/wiki/a.md`])
  assert.deepEqual(lockKeys({ tool: "patch", input: { patchText: "*** Add File: z.md\n+x\n*** Add File: a.md\n+y\n" } }, VAULT), [`${VAULT}/a.md`, `${VAULT}/z.md`])
  assert.deepEqual(lockKeys({ tool: "read", input: { path: "x" } }, VAULT), [])
})

test("Warteschlange: zweiter Zugriff wartet auf den ersten, andere Dateien nicht", async () => {
  const q = new WriteQueue()
  const order: string[] = []
  const r1 = await q.acquire("a")
  const second = q.acquire("a").then((release) => {
    order.push("zweiter")
    release()
  })
  const other = await q.acquire("b", 50)
  order.push("andere Datei")
  other()
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(order, ["andere Datei"])
  order.push("erster fertig")
  r1()
  await second
  assert.deepEqual(order, ["andere Datei", "erster fertig", "zweiter"])
})

test("Warteschlange: Reihenfolge bei drei Zugriffen", async () => {
  const q = new WriteQueue()
  const order: number[] = []
  const run = async (n: number) => {
    const release = await q.acquire("k", 1000)
    order.push(n)
    await new Promise((r) => setTimeout(r, 5))
    release()
  }
  await Promise.all([run(1), run(2), run(3)])
  assert.deepEqual(order, [1, 2, 3])
})

test("Warteschlange: Zeitlimit beim Warten wirft, danach geht es weiter", async () => {
  const q = new WriteQueue()
  const hold = await q.acquire("k", 1000)
  await assert.rejects(q.acquire("k", 30), LockTimeoutError)
  hold()
  const again = await q.acquire("k", 30)
  again()
})

test("Warteschlange: vergessene Freigabe löst sich nach dem Zeitlimit selbst", async () => {
  const q = new WriteQueue()
  await q.acquire("k", 100, 30) // nie freigegeben
  const next = await q.acquire("k", 200)
  next()
})

test("Warteschlange: doppelte Freigabe schadet nicht", async () => {
  const q = new WriteQueue()
  const r = await q.acquire("k", 100)
  r()
  r()
  const n = await q.acquire("k", 100)
  n()
})

test("dirname-Import bleibt genutzt (Attrappe löst Elternordner auf)", () => {
  assert.equal(dirname(`${VAULT}/wiki/a.md`), `${VAULT}/wiki`)
})

test("Offene Fragen: ohne Feld ein neutraler Verweis auf _CLAUDE.md, kein fester Pfad", () => {
  const messages = [
    msg(call("write", { path: "wiki/neu/x.md", content: "x" })),
    msg(call("write", { path: ".obsidian/app.json", content: "{}" })),
    msg(call("write", { path: "wiki/note.md", content: "" })),
    msg(call("patch", { patchText: "*** Begin Patch\n*** Delete File: wiki/note.md\n*** End Patch\n" })),
    msg(call("patch", { patchText: "*** Begin Patch\n*** Update File: wiki/note.md\n*** Move to: wiki/b.md\n@@\n-a\n+b\n*** End Patch\n" })),
  ]
  for (const text of messages) {
    assert.match(text, /dort ein, wo `_CLAUDE\.md` offene Fragen vorsieht/, text)
    assert.doesNotMatch(text, /\.md` ein\./)
  }
})

test("Offene Fragen: mit Feld nennen alle Meldungen genau diesen Pfad", () => {
  const messages = [
    msg(callWith("write", { path: "wiki/neu/x.md", content: "x" })),
    msg(callWith("write", { path: ".obsidian/app.json", content: "{}" })),
    msg(callWith("write", { path: "wiki/note.md", content: "" })),
    msg(callWith("patch", { patchText: "*** Begin Patch\n*** Delete File: wiki/note.md\n*** End Patch\n" })),
    msg(callWith("patch", { patchText: "*** Begin Patch\n*** Update File: wiki/note.md\n*** Move to: wiki/b.md\n@@\n-a\n+b\n*** End Patch\n" })),
  ]
  for (const text of messages) assert.match(text, /`wiki\/offene-fragen\.md`/, text)
})

test("INVALID-Meldung nennt ein neutrales Beispiel", () => {
  assert.match(msg(call("write", { content: "x" })), /`wiki\/beispiel\.md`/)
})

test("Feld clarifyFile: nur einfache relative Pfade", () => {
  assert.equal(cleanClarify("wiki/offene-fragen.md"), "wiki/offene-fragen.md")
  assert.equal(cleanClarify("  wiki\\fragen.md "), "wiki/fragen.md")
  for (const bad of [undefined, 5, "", "  ", "/abs/pfad.md", "../aus.md", "wiki/../../x.md", "a`b.md", "a\nb.md"]) assert.equal(cleanClarify(bad), undefined, String(bad))
  assert.equal(toClarify(undefined, "es"), "trage es dort ein, wo `_CLAUDE.md` offene Fragen vorsieht")
  assert.equal(toClarify("wiki/x.md", "es"), "trage es in `wiki/x.md` ein")
})

test("Konfiguration: clarifyFile wird übernommen, ungültige Werte ignoriert", () => {
  assert.equal(parseConfig({ brainGuard: { vault: VAULT, clarifyFile: "wiki/offene-fragen.md" } })?.clarify, "wiki/offene-fragen.md")
  assert.equal(parseConfig({ brainGuard: { vault: VAULT } })?.clarify, undefined)
  assert.equal(parseConfig({ brainGuard: { vault: VAULT, clarifyFile: "../x.md" } })?.clarify, undefined)
})
