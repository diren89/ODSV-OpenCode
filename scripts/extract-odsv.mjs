// Zieht aus dem ODSV-Systemordner (nur lesen) den Teil, den die Token-Seite braucht, und erzeugt:
//   src/vendor/odsv/odsv-charts.js        Diagramm-Helfer, als Funktion verpackt (kein Zugriff auf `document` beim Laden)
//   src/vendor/odsv/odsv-scoped.css.ts    gescopte CSS: Komponenten-Regeln nur unter `.odsv-scope`, Token-Variablen an `.odsv-scope`
// Aufruf: node scripts/extract-odsv.mjs [ODSV-Ordner]   (Standard: ~/.config/opencode/scripts/odsv)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = process.argv[2] ?? join(homedir(), ".config/opencode/scripts/odsv")
const out = join(dirname(fileURLToPath(import.meta.url)), "../src/vendor/odsv")
const version = JSON.parse(readFileSync(join(root, "catalog/components.json"), "utf8")).version
const source = (file) => readFileSync(join(root, "web", file), "utf8")
mkdirSync(out, { recursive: true })

const header = (file) =>
  `/* ERZEUGT von scripts/extract-odsv.mjs – nicht von Hand ändern.\n   Quelle: ODSV ${version} (https://github.com/diren89/odsv), web/${file}. */\n`

// ── Diagramm-Helfer: Quelltext bis auf EINEN dokumentierten Eingriff unverändert, in eine Funktion verpackt ──
// Eingriff: Die Beschriftung des Tabellen-Buttons ist im Original fest deutsch. Sie kommt hier aus den Attributen
// data-odsv-label-open / data-odsv-label-closed (Rückfall: die deutschen Originaltexte), damit sie der App-Sprache folgt.
const LABEL = "lab.textContent = open ? 'Tabelle ausblenden' : 'Daten als Tabelle';"
let chartsSource = source("odsv-charts.js")
if (!chartsSource.includes(LABEL)) throw new Error("odsv-charts.js: Beschriftungszeile nicht gefunden – ODSV-Version geändert, Eingriff prüfen")
chartsSource = chartsSource.replace(
  LABEL,
  "lab.textContent = open ? (tb.getAttribute('data-odsv-label-open') || 'Tabelle ausblenden') : (tb.getAttribute('data-odsv-label-closed') || 'Daten als Tabelle');",
)
writeFileSync(
  join(out, "odsv-charts.js"),
  `${header("odsv-charts.js")}/* Eingriff gegenüber dem Original: Beschriftung des Tabellen-Buttons aus data-odsv-label-open/-closed (sonst deutscher Originaltext).\n   Der Original-Code ist eine IIFE, die beim Laden auf \`document\` zugreift. Hier verpackt, damit das Laden des Plugin-Bundles\n   (auch im Hauptprozess) nichts anfasst; \`installODSVCharts()\` setzt \`window.ODSVCharts\` erst beim Aufruf. */\nexport function installODSVCharts() {\n  if (typeof window === "undefined" || window.ODSVCharts) return\n${chartsSource}\n}\n`,
)

// ── CSS ────────────────────────────────────────────────────────────
/** Teilt Text in Top-Level-Blöcke `Kopf { Rumpf }` (klammertreu, Kommentare entfernt). */
function blocks(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, "")
  const result = []
  let depth = 0
  let start = 0
  let open = -1
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (c === "{") {
      if (depth === 0) open = i
      depth++
    } else if (c === "}") {
      depth--
      if (depth === 0) {
        result.push({ head: css.slice(start, open).trim(), body: css.slice(open + 1, i).trim() })
        start = i + 1
      }
    }
  }
  return result
}
/** Trennt Selektoren an Kommas außerhalb von Klammern. */
function selectors(head) {
  const list = []
  let depth = 0
  let from = 0
  for (let i = 0; i < head.length; i++) {
    if ("([".includes(head[i])) depth++
    else if (")]".includes(head[i])) depth--
    else if (head[i] === "," && depth === 0) (list.push(head.slice(from, i).trim()), (from = i + 1))
  }
  list.push(head.slice(from).trim())
  return list.filter(Boolean)
}

// Erlaubte Komponenten (catalog/components.json: chart, kpi, segmented, table, badge, tabs) plus die Hilfsklassen, die sie brauchen.
const ALLOWED = /^(?:button|th|td|a|li|span|div)?\.(?:odsv-(?:chart|dv-|legend|table|kpi|trend|segmented|badge|tabs|tab\b|axis-|grid-line|data-|cursor-line|swatch|stackbar|sr-only|eyebrow|label\b|icon\b|icon--|btn)|odsv-tab(?=[\s.:\[,>]|$))/
const SKIP_AT = /^@(?:media[^{]*(?:print|forced-colors)|keyframes|font-face|page)/

const scope = ".odsv-scope"
const rules = []
let kept = 0
let dropped = 0
function keep(head, body, wrap) {
  const sel = selectors(head).filter((s) => ALLOWED.test(s))
  dropped += selectors(head).length - sel.length
  if (!sel.length) return
  kept += sel.length
  const rule = `${sel.map((s) => `${scope} ${s}`).join(",\n")} { ${body.replace(/\s+/g, " ")} }`
  wrap ? wrap.push(rule) : rules.push(rule)
}
for (const block of blocks(source("odsv.css"))) {
  if (block.head.startsWith("@")) {
    if (SKIP_AT.test(block.head)) continue
    if (!block.head.startsWith("@media")) continue
    const inner = []
    for (const rule of blocks(block.body)) keep(rule.head, rule.body, inner)
    if (inner.length) rules.push(`${block.head} {\n${inner.join("\n")}\n}`)
    continue
  }
  keep(block.head, block.body)
}

// Token-Variablen: dunkel (Standard) an .odsv-scope, hell nur bei hellem App-Schema. Kein :root, kein @media print.
const tokenRules = []
for (const block of blocks(source("tokens.css"))) {
  const body = block.body.replace(/^\s*color-scheme:[^;]*;/m, "")
  if (/^:root\s*,\s*\[data-theme="dark"\]$/.test(block.head)) tokenRules.push(`${scope} {\n${body}\n}`)
  else if (block.head === '[data-theme="light"]') tokenRules.push(`:root[data-color-scheme=light] ${scope} {\n${body}\n}`)
}
// Reduced-Motion der Tokens (Dauern auf ~0): ebenfalls nur für .odsv-scope.
for (const block of blocks(source("tokens.css"))) {
  if (!block.head.startsWith("@media (prefers-reduced-motion")) continue
  const inner = blocks(block.body).filter((rule) => /^:root\s*,\s*\[data-theme\]$/.test(rule.head))
  if (inner.length) tokenRules.push(`${block.head} {\n${scope} {\n${inner.map((rule) => rule.body).join("\n")}\n}\n}`)
}
if (tokenRules.length < 2) throw new Error(`Erwartet mindestens 2 Token-Blöcke (dunkel, hell), gefunden ${tokenRules.length}`)

const base = `/* Eigene Grundregeln des Bereichs (nicht aus ODSV). Sie greifen nur auf ODSV-Elemente (Klassen .odsv-*), nie auf App-Komponenten im selben Bereich. */
${scope} :is(.odsv-kpi, .odsv-chart, .odsv-table-wrap, .odsv-segmented, .odsv-tabs, .odsv-badge) { color: var(--odsv-color-text-body); font-family: var(--odsv-font-family-text); font-size: 14px; line-height: 1.45; }
${scope} [class*="odsv-"], ${scope} [class*="odsv-"]::before, ${scope} [class*="odsv-"]::after { box-sizing: border-box; }
${scope} button[class*="odsv-"] { font: inherit; margin: 0; }
${scope} :is(dl, dd, dt, figure, p, ul, ol)[class*="odsv-"], ${scope} :is(dl, dd, dt, figure, p, ul, ol):has(> [class*="odsv-"]) { margin: 0; }
${scope} :is(ul, ol)[class*="odsv-"] { list-style: none; padding: 0; }
${scope} table[class*="odsv-"] { border-collapse: collapse; }
${scope} .odsv-chart svg { display: block; max-width: 100%; }
${scope} [class*="odsv-"][hidden] { display: none !important; }`

const css = [`/* Token-Variablen */`, ...tokenRules, base, `/* Komponenten (gescopt) */`, ...rules].join("\n")
writeFileSync(
  join(out, "odsv-scoped.css.ts"),
  `${header("odsv.css, tokens.css")}// ${kept} Selektoren übernommen, ${dropped} verworfen. Jede Regel beginnt mit \`.odsv-scope\` oder \`:root[data-color-scheme=light] .odsv-scope\`.\n// Variablen stehen nicht an :root; dunkel ist Standard, hell greift über das Attribut, das die App am <html> setzt.\nexport const odsvScopedCss = ${JSON.stringify(css)}\n`,
)
console.log(`ODSV ${version}: ${kept} Selektoren, ${dropped} verworfen, ${css.length} Zeichen CSS`)
