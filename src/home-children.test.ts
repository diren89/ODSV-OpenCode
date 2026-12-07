import assert from "node:assert/strict"
import { test } from "node:test"
import { pickHidden } from "./gui/home-children.ts"
import { css } from "./gui/style.ts"

// Namen sind erfunden.
test("Startseite: markiert genau die Zeilen, deren Beschriftung ein ausblendbarer Name ist", () => {
  const hide = new Set(["lauf-1", "probe"])
  assert.deepEqual(pickHidden(["shop", "lauf-1", " probe ", "blog", "lauf-10"], hide, true), [false, true, true, false, false])
})

test("Startseite: Schalter „Unterprojekte anzeigen“ blendet nichts aus; leere Menge ebenso", () => {
  assert.deepEqual(pickHidden(["lauf-1"], new Set(["lauf-1"]), false), [false])
  assert.deepEqual(pickHidden(["lauf-1"], new Set(), true), [false])
  assert.deepEqual(pickHidden([], new Set(["x"]), true), [])
})

test("Startseite: CSS blendet markierte Zeilen im Viewport aus und setzt den Hinweis per ::after (nur mit Zahl > 0)", () => {
  assert.match(css, /\[data-slot=home-projects-viewport\] \[data-home-row\]\[data-ueb-child\] \{ display: none; \}/)
  assert.match(css, /::after \{ content: var\(--ueb-hidden-before, ""\) counter\(ueb-hidden\) var\(--ueb-hidden-after, ""\)/)
  assert.match(css, /:not\(\[style\*="--ueb-hidden-count: 0"\]\)::after/)
})
