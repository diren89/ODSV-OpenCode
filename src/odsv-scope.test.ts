import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { odsvScopedCss } from "./vendor/odsv/odsv-scoped.css.ts"

/** Alle Regel-Selektoren (auch in @media), ohne Kommentare. */
function selectors(css: string): string[] {
  css = css.replace(/\/\*[\s\S]*?\*\//g, "")
  const list: string[] = []
  let buf = ""
  for (const ch of css) {
    if (ch === "{") {
      const head = buf.trim()
      if (!head.startsWith("@")) {
        let depth = 0
        let from = 0
        for (let i = 0; i < head.length; i++) {
          if ("([".includes(head[i]!)) depth++
          else if (")]".includes(head[i]!)) depth--
          else if (head[i] === "," && depth === 0) (list.push(head.slice(from, i).trim()), (from = i + 1))
        }
        list.push(head.slice(from).trim())
      }
      buf = ""
    } else if (ch === "}" || ch === ";") buf = ""
    else buf += ch
  }
  return list.filter(Boolean)
}

test("ODSV-CSS: jede Regel beginnt mit .odsv-scope oder :root[data-color-scheme=light] .odsv-scope", () => {
  const ok = /^(\.odsv-scope|:root\[data-color-scheme=light\] \.odsv-scope)(\s|$|\.|:|\[)/
  const all = selectors(odsvScopedCss)
  assert.ok(all.length > 150, `zu wenige Selektoren: ${all.length}`)
  assert.deepEqual(all.filter((selector) => !ok.test(selector)), [])
})

test("ODSV-CSS: kein globales :root, keine Element-Selektoren auf App-Ebene, kein Druck/@font-face", () => {
  assert.doesNotMatch(odsvScopedCss, /(^|[}\n])\s*:root\s*[,{]/)
  assert.doesNotMatch(odsvScopedCss, /@font-face|@page|@media print|@keyframes/)
  for (const selector of selectors(odsvScopedCss)) assert.doesNotMatch(selector, /^(\.odsv-scope\s+)?(body|html|\*|a|button|h[1-6]|svg|table|input)(\s|$|,)/, selector)
})

test("ODSV-CSS: Variablen hell und dunkel vorhanden, hell nur über das App-Attribut", () => {
  assert.match(odsvScopedCss, /\.odsv-scope \{[^}]*--odsv-color-bg-base: #000000/)
  assert.match(odsvScopedCss, /:root\[data-color-scheme=light\] \.odsv-scope \{[^}]*--odsv-color-bg-base: #FFFFFF/)
})

test("odsv-charts.js: Laden greift nicht auf document zu (IIFE nur in installODSVCharts)", () => {
  const source = readFileSync(new URL("./vendor/odsv/odsv-charts.js", import.meta.url), "utf8")
  const before = source.slice(0, source.indexOf("export function installODSVCharts"))
  assert.doesNotMatch(before.replace(/\/\*[\s\S]*?\*\//g, ""), /document|window/)
  assert.match(source, /data-odsv-label-open/)
})
