import assert from "node:assert/strict"
import { test } from "node:test"
import { createGuard, type LogLine } from "./brain-guard-hook.ts"
import type { GuardConfig, GuardFs } from "./brain-guard.ts"

// Nur erfundene Pfade. Attrappen-Dateisystem: Ordner und Dateien.
const VAULT = "/home/x/vault"
const dirs = new Set([VAULT, `${VAULT}/wiki`, "/home/x/other"])
const files = new Map<string, string>([[`${VAULT}/wiki/a.md`, "alt\n".repeat(100)]])
const fs: GuardFs = {
  realpath: (p) => (dirs.has(p) || files.has(p) ? p : undefined),
  stat: (p) => (files.has(p) ? { kind: "file", size: files.get(p)!.length } : dirs.has(p) ? { kind: "dir", size: 0 } : undefined),
  read: (p) => files.get(p),
}
const cfg: GuardConfig = { vaults: [VAULT], agents: ["brain-chat", "brain-routine"] }
const cfgClarify: GuardConfig = { ...cfg, clarify: "wiki/offene-fragen.md" }
const make = (config: GuardConfig | null | "default" = "default", dirOf: Record<string, string> = {}, extra: { lockTimeoutMs?: number } = {}) => {
  const lines: LogLine[] = []
  const guard = createGuard({ fs, config: () => (config === "default" ? cfg : config ?? undefined), sessionDir: async (id) => dirOf[id] ?? VAULT, log: (l) => lines.push(l), now: () => 0, ...extra })
  return { guard, lines }
}
const ev = (over: Partial<Parameters<ReturnType<typeof make>["guard"]["before"]>[0]> = {}) => ({ tool: "write", input: { path: "wiki/neu.md", content: "x" }, sessionID: "s1", agent: "brain-chat", id: "c1", ...over })

test("zuständig und erlaubt: kein Fehler, Log-Zeile allow", async () => {
  const { guard, lines } = make()
  await guard.before(ev())
  assert.equal(lines.length, 1)
  assert.equal(lines[0]!.decision, "allow")
  assert.deepEqual(lines[0]!.paths, ["wiki/neu.md"])
  guard.after({ id: "c1" })
  assert.equal(guard.pending(), 0)
})

test("Ablehnung wirft die deutsche Meldung und loggt den Code", async () => {
  const { guard, lines } = make()
  await assert.rejects(guard.before(ev({ input: { path: "wiki/neu/x.md", content: "x" } })), /Ordner existiert nicht/)
  assert.equal(lines[0]!.decision, "deny")
  assert.equal(lines[0]!.code, "NEW_DIR")
  assert.equal(guard.pending(), 0)
})

test("anderer Agent: durchgereicht, kein Log, keine Sperre", async () => {
  const { guard, lines } = make()
  await guard.before(ev({ agent: "coordinator", input: { path: "wiki/neu/x.md", content: "x" } }))
  assert.equal(lines.length, 0)
  assert.equal(guard.pending(), 0)
})

test("anderer Ordner: durchgereicht, kein Log", async () => {
  const { guard, lines } = make("default", { s1: "/home/x/other" })
  await guard.before(ev({ input: { path: "wiki/neu/x.md", content: "x" } }))
  assert.equal(lines.length, 0)
})

test("ohne Konfiguration ist der Wächter aus", async () => {
  const { guard, lines } = make(null)
  await guard.before(ev({ input: { path: "../x.md", content: "x" } }))
  assert.equal(lines.length, 0)
})

test("nicht schreibende Werkzeuge: kein Log, keine Sperre", async () => {
  const { guard, lines } = make()
  await guard.before(ev({ tool: "read", input: { path: "wiki/a.md" } }))
  assert.equal(lines.length, 0)
  assert.equal(guard.pending(), 0)
})

test("Warteschlange: zweiter Schreibzugriff wartet bis execute.after des ersten", async () => {
  const { guard } = make()
  await guard.before(ev({ id: "c1" }))
  let second = false
  const p = guard.before(ev({ id: "c2" })).then(() => (second = true))
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(second, false)
  guard.after({ id: "c1" })
  await p
  assert.equal(second, true)
  guard.after({ id: "c2" })
  assert.equal(guard.pending(), 0)
})

test("Warteschlange: andere Datei wartet nicht", async () => {
  const { guard } = make()
  await guard.before(ev({ id: "c1" }))
  await guard.before(ev({ id: "c2", input: { path: "wiki/zwei.md", content: "x" } }))
  guard.after({ id: "c1" })
  guard.after({ id: "c2" })
})

test("Warteschlange: Zeitlimit lehnt mit Meldung ab und loggt LOCK_TIMEOUT", async () => {
  const { guard, lines } = make("default", {}, { lockTimeoutMs: 30 })
  await guard.before(ev({ id: "c1" }))
  await assert.rejects(guard.before(ev({ id: "c2" })), /anderen Schreibzugriff/)
  assert.equal(lines.at(-1)!.code, "LOCK_TIMEOUT")
})

test("Ablehnung gibt die Sperre sofort frei", async () => {
  const { guard } = make()
  await assert.rejects(guard.before(ev({ id: "c1", input: { path: "wiki/neu/x.md", content: "x" } })))
  await guard.before(ev({ id: "c2", input: { path: "wiki/neu/x.md", content: "x" } })).catch(() => undefined)
  await guard.before(ev({ id: "c3" }))
  guard.after({ id: "c3" })
})

test("Fehler beim Ermitteln des Sitzungsordners: nicht zuständig, kein Absturz", async () => {
  const lines: LogLine[] = []
  const guard = createGuard({ fs, config: () => cfg, sessionDir: async () => undefined, log: (l) => lines.push(l) })
  await guard.before(ev())
  assert.equal(lines.length, 0)
})

test("unerwarteter Fehler in der Prüfung bei Schreibzugriff: ablehnen", async () => {
  const broken: GuardFs = { ...fs, stat: () => { throw new Error("kaputt") } }
  const lines: LogLine[] = []
  const guard = createGuard({ fs: broken, config: () => cfg, sessionDir: async () => VAULT, log: (l) => lines.push(l) })
  await assert.rejects(guard.before(ev()), /konnte den Zugriff nicht prüfen/)
  assert.equal(lines.at(-1)!.code, "INTERNAL")
})

test("Meldung bei unerwartetem Fehler: neutral ohne Feld, mit Pfad bei gesetztem Feld", async () => {
  const broken: GuardFs = { ...fs, stat: () => { throw new Error("kaputt") } }
  const run = async (config: GuardConfig) => {
    const guard = createGuard({ fs: broken, config: () => config, sessionDir: async () => VAULT, log: () => undefined })
    return guard.before(ev()).then(() => "", (error: Error) => error.message)
  }
  assert.match(await run(cfg), /dort ein, wo `_CLAUDE\.md` offene Fragen vorsieht/)
  assert.match(await run(cfgClarify), /`wiki\/offene-fragen\.md`/)
})

test("Hook reicht das Feld an die Regeln weiter (Ablehnung nennt den Pfad)", async () => {
  const guard = createGuard({ fs, config: () => cfgClarify, sessionDir: async () => VAULT, log: () => undefined })
  await assert.rejects(guard.before(ev({ input: { path: "wiki/neu/x.md", content: "x" } })), /`wiki\/offene-fragen\.md`/)
})
