import assert from "node:assert/strict"
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { configReader } from "./server.ts"

test("Konfiguration wird neu gelesen, wenn sich die Datei ändert; ohne Datei ist der Wächter aus", () => {
  const dir = mkdtempSync(join(tmpdir(), "odsv-guard-"))
  try {
    const file = join(dir, "odsv-opencode.json")
    const read = configReader(file)
    assert.equal(read(), undefined)
    writeFileSync(file, JSON.stringify({ brainGuard: { vault: "/home/x/vault" } }))
    assert.deepEqual(read()?.vaults, ["/home/x/vault"])
    writeFileSync(file, JSON.stringify({ brainGuard: { enabled: false, vault: "/home/x/vault" } }))
    utimesSync(file, new Date(), new Date(Date.now() + 5000))
    assert.equal(read(), undefined)
    writeFileSync(file, "{ kaputt")
    utimesSync(file, new Date(), new Date(Date.now() + 10000))
    assert.equal(read(), undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("Plugin-Optionen dienen als Rückfall, wenn keine Datei existiert", () => {
  const read = configReader("/home/x/gibt-es-nicht.json", { vault: "/home/x/v" })
  assert.deepEqual(read()?.vaults, ["/home/x/v"])
})

test("Die Server-ID bleibt `uebersicht`", async () => {
  const mod = await import("./server.ts")
  assert.equal(mod.default.id, "uebersicht")
})
