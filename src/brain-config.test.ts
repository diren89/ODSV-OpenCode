import assert from "node:assert/strict"
import { test } from "node:test"
import { checkVault, cleanPrefixes, mergeSettings, readSettings, saveGuardOnly, saveSettings, type ConfigFs } from "./brain-config.ts"

// Nur erfundene Pfade. Dateisystem-Attrappe: Ordner, Dateien (mit Inhalt), Schreibfehler abschaltbar.
function fake(files: Record<string, string> = {}, dirs: string[] = [], failWrite = false): ConfigFs & { files: Record<string, string> } {
  const dirSet = new Set(dirs)
  return {
    files,
    exists: (p) => p in files || dirSet.has(p),
    isDir: (p) => dirSet.has(p),
    read: (p) => files[p],
    write: (p, t) => {
      if (failWrite) throw new Error("kein Zugriff")
      files[p] = t
    },
  }
}
const CFG = "/home/x/.config/opencode/odsv-opencode.json"
const VAULT = "/home/x/vault"
const okFs = (files: Record<string, string> = {}) => fake({ [`${VAULT}/_CLAUDE.md`]: "x", ...files }, [VAULT])

test("Lesen: fehlende, kaputte oder leere Datei ist nicht konfiguriert", () => {
  assert.deepEqual(readSettings(CFG, fake()), { vault: "", guard: true, configured: false, clarifyFile: "", routinePrefixes: ["Brain:"] })
  assert.equal(readSettings(CFG, fake({ [CFG]: "{ kaputt" })).configured, false)
  assert.equal(readSettings(CFG, fake({ [CFG]: "{}" })).configured, false)
  assert.equal(readSettings(CFG, fake({ [CFG]: JSON.stringify({ brainGuard: { vault: "relativ" } }) })).configured, false)
})

test("Lesen: Vault, Schalter, Liste und JSONC", () => {
  assert.deepEqual(readSettings(CFG, fake({ [CFG]: JSON.stringify({ brainGuard: { vault: VAULT } }) })), { vault: VAULT, guard: true, configured: true, clarifyFile: "", routinePrefixes: ["Brain:"] })
  assert.equal(readSettings(CFG, fake({ [CFG]: JSON.stringify({ brainGuard: { vaults: [VAULT, "/home/x/zwei"], enabled: false } }) })).guard, false)
  assert.equal(readSettings(CFG, fake({ [CFG]: JSON.stringify({ brainGuard: { vaults: [VAULT] } }) })).vault, VAULT)
  assert.equal(readSettings(CFG, fake({ [CFG]: `{ // Kommentar\n "brainGuard": { "vault": "${VAULT}" } }` })).vault, VAULT)
})

test("Prüfung: leer, relativ, fehlt, kein Ordner, ohne _CLAUDE.md, gültig", () => {
  const code = (path: string, fs: ConfigFs) => {
    const r = checkVault(path, fs)
    return r.ok ? "ok" : r.error
  }
  assert.equal(code("  ", okFs()), "EMPTY")
  assert.equal(code("relativ/pfad", okFs()), "NOT_ABSOLUTE")
  assert.equal(code("/home/x/fehlt", okFs()), "NOT_FOUND")
  assert.equal(code(`${VAULT}/_CLAUDE.md`, okFs()), "NOT_A_DIR")
  assert.equal(code(VAULT, fake({}, [VAULT])), "NO_CLAUDE_MD")
  assert.equal(code(VAULT, okFs()), "ok")
  assert.equal(code(`  ${VAULT}/  `, okFs()), "ok")
})

test("Speichern: nur bei gültigem Ordner; andere Schlüssel der Datei bleiben", () => {
  const fs = okFs({ [CFG]: JSON.stringify({ andere: { a: 1 }, brainGuard: { agents: ["brain-chat"], vault: "/alt" } }) })
  assert.deepEqual(saveSettings(VAULT, false, CFG, fs), { ok: true })
  const saved = JSON.parse(fs.files[CFG]!)
  assert.deepEqual(saved.andere, { a: 1 })
  assert.deepEqual(saved.brainGuard, { agents: ["brain-chat"], vault: VAULT, enabled: false })
  const bad = okFs({ [CFG]: "unverändert" })
  assert.deepEqual(saveSettings("/home/x/fehlt", true, CFG, bad), { ok: false, error: "NOT_FOUND" })
  assert.equal(bad.files[CFG], "unverändert")
})

test("Speichern: kaputte Datei wird ersetzt, Schreibfehler wird gemeldet", () => {
  const fs = okFs({ [CFG]: "{ kaputt" })
  assert.deepEqual(saveSettings(VAULT, true, CFG, fs), { ok: true })
  assert.equal(JSON.parse(fs.files[CFG]!).brainGuard.vault, VAULT)
  assert.deepEqual(saveSettings(VAULT, true, CFG, fake({ [`${VAULT}/_CLAUDE.md`]: "x" }, [VAULT], true)), { ok: false, error: "WRITE" })
})

test("Wächter-Schalter: ändert nur enabled, ohne Vault nichts zu schalten", () => {
  const fs = okFs({ [CFG]: JSON.stringify({ brainGuard: { vault: VAULT } }) })
  assert.deepEqual(saveGuardOnly(false, CFG, fs), { ok: true })
  assert.deepEqual(readSettings(CFG, fs), { vault: VAULT, guard: false, configured: true, clarifyFile: "", routinePrefixes: ["Brain:"] })
  assert.deepEqual(saveGuardOnly(true, CFG, fake()), { ok: false, error: "EMPTY" })
})

test("Zusammenführen: Liste `vaults` wird durch `vault` ersetzt", () => {
  const merged = mergeSettings({ brainGuard: { vaults: ["/a", "/b"], enabled: true } }, VAULT, true) as { brainGuard: Record<string, unknown> }
  assert.equal("vaults" in merged.brainGuard, false)
  assert.equal(merged.brainGuard.vault, VAULT)
})

test("Lesen: clarifyFile und routinePrefixes aus der Datei, ungültige Werte fallen auf den Standard", () => {
  const read = (guard: object) => readSettings(CFG, fake({ [CFG]: JSON.stringify({ brainGuard: { vault: VAULT, ...guard } }) }))
  const set = read({ clarifyFile: "wiki/offene-fragen.md", routinePrefixes: ["Brain:", "Team Brain:"] })
  assert.equal(set.clarifyFile, "wiki/offene-fragen.md")
  assert.deepEqual(set.routinePrefixes, ["Brain:", "Team Brain:"])
  assert.equal(read({ clarifyFile: "../x.md" }).clarifyFile, "")
  assert.deepEqual(read({ routinePrefixes: [] }).routinePrefixes, ["Brain:"])
  assert.deepEqual(read({ routinePrefixes: "Brain:" }).routinePrefixes, ["Brain:"])
  assert.deepEqual(cleanPrefixes([" A: ", "A:", "", 5, "B:"]), ["A:", "B:"])
})

test("Speichern: Zusatzfelder setzen, leer entfernt sie, ohne Angabe bleiben sie", () => {
  const fs = okFs({ [CFG]: JSON.stringify({ brainGuard: { vault: VAULT, clarifyFile: "wiki/alt.md", routinePrefixes: ["X:"] } }) })
  assert.deepEqual(saveSettings(VAULT, true, CFG, fs), { ok: true })
  assert.equal(JSON.parse(fs.files[CFG]!).brainGuard.clarifyFile, "wiki/alt.md")
  assert.deepEqual(saveSettings(VAULT, true, CFG, fs, { clarifyFile: "wiki/offene-fragen.md", routinePrefixes: ["Brain:", "Team Brain:"] }), { ok: true })
  assert.deepEqual(JSON.parse(fs.files[CFG]!).brainGuard, { vault: VAULT, enabled: true, clarifyFile: "wiki/offene-fragen.md", routinePrefixes: ["Brain:", "Team Brain:"] })
  assert.deepEqual(saveSettings(VAULT, true, CFG, fs, { clarifyFile: "", routinePrefixes: [] }), { ok: true })
  assert.deepEqual(JSON.parse(fs.files[CFG]!).brainGuard, { vault: VAULT, enabled: true })
  assert.equal(readSettings(CFG, fs).clarifyFile, "")
  const ws = saveGuardOnly(false, CFG, okFs({ [CFG]: JSON.stringify({ brainGuard: { vault: VAULT, clarifyFile: "wiki/x.md" } }) }))
  assert.equal(ws.ok, true)
})
