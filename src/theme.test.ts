import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { test } from "node:test"
import { contrast } from "./gui/themes/contrast.ts"

const theme = JSON.parse(readFileSync(new URL("./gui/themes/odsv.json", import.meta.url), "utf8"))
const tokensPath = process.env.ODSV_TOKENS ?? `${homedir()}/.config/opencode/scripts/odsv/catalog/tokens.flat.json`
const hasTokens = existsSync(tokensPath)
const tokens: Record<string, { dark?: string; light?: string }> = hasTokens ? JSON.parse(readFileSync(tokensPath, "utf8")).tokens : {}

const hex = (value: string) => /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value)
const variants = { dark: theme.dark, light: theme.light } as const
const values = (mode: "dark" | "light") => {
  const variant = variants[mode]
  return [...Object.entries(variant.palette), ...Object.entries(variant.v2Overrides)] as [string, string][]
}

test("Theme: Name, Id und beide Varianten", () => {
  assert.equal(theme.name, "ODSV")
  assert.equal(theme.id, "odsv")
  for (const mode of ["dark", "light"] as const) {
    assert.ok(variants[mode].palette && !("seeds" in variants[mode]), `${mode}: nur palette`)
    assert.ok(variants[mode].v2Overrides)
  }
})

test("Theme: v2-background-bg-base wird nicht überschrieben (sonst entfällt das Legacy-Mapping der App)", () => {
  for (const mode of ["dark", "light"] as const) assert.equal("v2-background-bg-base" in variants[mode].v2Overrides, false)
})

for (const mode of ["dark", "light"] as const) {
  test(`Theme ${mode}: jeder Farbwert steht in tokens.flat.json (Spalte ${mode})`, { skip: hasTokens ? false : `tokens.flat.json fehlt: ${tokensPath}` }, () => {
    const allowed = new Set(Object.values(tokens).map((token) => token[mode]).filter((value): value is string => typeof value === "string").map((value) => value.toLowerCase()))
    for (const [key, value] of values(mode)) {
      assert.ok(hex(value), `${mode}.${key} ist keine Hex-Farbe: ${value}`)
      assert.ok(allowed.has(value.toLowerCase()), `${mode}.${key} = ${value} kommt nicht in tokens.flat.json (${mode}) vor`)
    }
  })
}

for (const mode of ["dark", "light"] as const) {
  test(`Theme ${mode}: Text auf bg-base und layer-01 ≥ 4,5:1 (faint ebenso); Akzenttext ≥ 4,5:1`, () => {
    const { palette, v2Overrides: o } = variants[mode]
    const grounds = { "bg-base": palette.neutral, "layer-01": o["v2-background-bg-layer-01"] }
    for (const [ground, background] of Object.entries(grounds)) {
      for (const key of ["v2-text-text-base", "v2-text-text-muted", "v2-text-text-faint", "v2-text-text-accent", "v2-state-fg-success", "v2-state-fg-warning", "v2-state-fg-danger", "v2-state-fg-info"]) {
        const ratio = contrast(o[key], background)
        assert.ok(ratio >= 4.5, `${mode} ${key} auf ${ground}: ${ratio.toFixed(2)}`)
      }
    }
  })

  test(`Theme ${mode}: Schrift auf Akzent-/Kontrastfläche ≥ 4,5:1, Fokus und Linie ≥ 3:1`, () => {
    const { palette, v2Overrides: o } = variants[mode]
    const text = mode === "dark" ? o["v2-text-text-contrast"] : "#FFFFFF"
    assert.ok(contrast(text, o["v2-background-bg-accent"]) >= 4.5, "text-contrast auf bg-accent")
    assert.ok(contrast(text, o["v2-background-bg-contrast"]) >= 4.5, "text-contrast auf bg-contrast")
    assert.ok(contrast(o["v2-border-border-focus"], palette.neutral) >= 3, "Fokus auf bg-base")
    assert.ok(contrast(o["v2-icon-icon-accent"], palette.neutral) >= 3, "Akzent-Icon auf bg-base")
  })
}

test("Theme: genau ein gelber Akzent; hell nur dunkles Gelb (Text #6B5800, Linie #8A7200)", () => {
  const yellow = (value: string) => /^#(ffe94d|fff07a|f5d400|e6c800)/i.test(value)
  const light = values("light").filter(([, value]) => yellow(value))
  assert.deepEqual(light, [], "im hellen Theme kein helles Gelb")
  assert.equal(theme.light.v2Overrides["v2-text-text-accent"], "#6B5800")
  assert.equal(theme.light.v2Overrides["v2-icon-icon-accent"], "#8A7200")
  assert.equal(theme.dark.v2Overrides["v2-text-text-accent"], "#FFE94D")
  const dark = new Set(values("dark").filter(([, value]) => value.toLowerCase().startsWith("#ff")).filter(([, value]) => yellow(value)).map(([, value]) => value.toUpperCase()))
  assert.ok(dark.size <= 2, `Dunkel: ein Gelb plus Hover, gefunden: ${[...dark].join(", ")}`)
})

test("contrast(): Referenzwerte", () => {
  assert.equal(contrast("#FFFFFF", "#000000").toFixed(2), "21.00")
  assert.equal(contrast("#FFE94D", "#000000").toFixed(2), "17.01") // SPEC 3.3
  assert.equal(contrast("#8E8E93", "#000000").toFixed(2), "6.44") // SPEC 3.3
  assert.equal(contrast("#6B5800", "#FFFFFF").toFixed(2), "6.95") // SPEC 3.3
})
