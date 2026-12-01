import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { inboxCss } from "./gui/inbox-style.ts"

const css = inboxCss("Aktuell", "Suche")
const nav = readFileSync(new URL("./gui/nav-menu.ts", import.meta.url), "utf8")
const ORCH = 'button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"]'

test("Seitenleiste: Raster hat zehn Zeilen, Orchestrierung steht in Zeile 4 über Token-Verbrauch (5)", () => {
  assert.match(css, /grid-template-rows: auto auto minmax\(0, 1fr\) auto auto auto auto auto auto auto;/)
  assert.match(css, new RegExp(`:is\\(${ORCH.replace(/[[\]^().]/g, "\\$&")}\\)\\) \\{ grid-row: 4; \\}`))
  assert.match(css, /Token-Verbrauch"\], button\[aria-label\^="Token usage"\]\)\) \{ grid-row: 5; \}/)
  assert.match(css, /\[data-action=vertical-tabs-home\] \{ grid-row: 6; \}/)
  assert.match(css, /\[data-action=vertical-tabs-automations\] \{ grid-row: 7; \}/)
  assert.match(css, /\[data-action=vertical-tabs-settings\] \{ grid-row: 8; \}/)
  assert.match(css, /grid-column: 1; grid-row: 9; width: 28px/) // Menü-Icon ganz unten
})

test("Seitenleiste: Orchestrierung ist geschlossen ausgeblendet und trägt im Menü die Trennlinie", () => {
  assert.match(css, /:root:not\(\[data-ueb-nav-open\]\) \[data-slot=vertical-tabs-footer\] > \[data-slot=titlebar-update\]:has\(> :is\(button\[aria-label\^="Orchestrierung"\]/)
  assert.match(css, /data-ueb-nav-open\][^{]*Orchestrierung[^{]*\{\s*margin-top: 8px; border-top/)
})

test("Menü: Orchestrierung ist in der Liste der Einträge (Fokus beim Öffnen per Tastatur)", () => {
  assert.match(nav, /button\[aria-label\^="Orchestrierung"\], button\[aria-label\^="Orchestration"\]/)
  assert.ok(nav.indexOf("Orchestrierung") < nav.indexOf("Token-Verbrauch"), "Orchestrierung steht vor Token-Verbrauch")
})

test("Wochenverbrauch liegt in Zeile 10 über die volle Breite", () => {
  assert.match(css, /\[data-slot=vertical-tabs-footer\] > \[data-ueb-week\] \{ grid-column: 1 \/ -1; grid-row: 10;/)
})

test("Zeilen 4–9 sind je genau einmal vergeben (keine Doppelbelegung im Raster)", () => {
  const rows = [...css.matchAll(/grid-row: (\d+)/g)].map((m) => Number(m[1]))
  for (const row of [4, 5, 6, 7, 8, 9, 10]) assert.equal(rows.filter((r) => r === row).length, 1, `Zeile ${row}`)
})
