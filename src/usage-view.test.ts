import assert from "node:assert/strict"
import { test } from "node:test"
import { weekTexts } from "./usage-view.ts"
import { weekState } from "./usage.ts"
import { groupedProjectRows, HELPERS_ID } from "./usage-view.ts"
import { agentRows, dailySeries, kpis, makeFormat, metricValue, modelLabel, modelRows, projectRows, rank, sessionRows, shareOf, weeklySeries } from "./usage-view.ts"
import { groupWeeks, type StatsLite, type Tokens } from "./usage.ts"

const tokens = (input = 0, output = 0, reasoning = 0, read = 0, write = 0): Tokens => ({ input, output, reasoning, cache: { read, write } })
const stats = (extra: Partial<StatsLite> = {}): StatsLite => ({ sessions: 0, subagents: 0, prompts: 0, steps: 0, tokens: tokens(), cost: 0, models: [], ...extra })

test("Formate: Währung, kompakte Tokens, Prozent (de)", () => {
  const f = makeFormat("de-DE")
  assert.match(f.cost(12.5), /12,50\s*\$/)
  assert.match(f.cost(1234.56), /1\.235\s*\$/)
  assert.match(f.tokens(1_200_000_000), /1,2\s*Mrd/)
  assert.equal(f.int(1234567), "1.234.567")
  assert.equal(f.percent(0.1234).replace(/\s/g, ""), "12,3%")
  assert.match(makeFormat("en-US").cost(3), /\$3\.00/)
})

test("Kennzahlen: Werte, Vorzeitraum, Richtung; Cache-Anteil in Prozentpunkten", () => {
  const current = stats({ cost: 20, steps: 10, sessions: 4, tokens: tokens(10, 20, 30, 900, 40) })
  const previous = stats({ cost: 10, steps: 10, sessions: 0, tokens: tokens(10, 20, 30, 400, 40) })
  const list = kpis(current, previous)
  const by = Object.fromEntries(list.map((k) => [k.id, k]))
  assert.deepEqual(list.map((k) => k.id), ["cost", "tokens", "output", "cache", "steps", "sessions"])
  assert.equal(by.cost!.delta.pct, 100)
  assert.equal(by.cost!.delta.dir, "up")
  assert.equal(by.tokens!.value, 1000)
  assert.equal(by.steps!.delta.dir, "flat")
  assert.equal(by.sessions!.delta.pct, null) // Vorzeitraum 0
  assert.equal(by.cache!.share, true)
  assert.equal(by.cache!.value, 0.9)
  assert.equal(by.cache!.delta.dir, "up")
})

test("Modellzeilen: Variante im Namen, Tokens ohne Cache-Lesen", () => {
  const rows = modelRows([{ model: { id: "m", providerID: "p", variant: "medium" }, steps: 1, tokens: tokens(1, 2, 3, 1000, 4), cost: 5 }])
  assert.equal(rows[0]!.label, "m (medium)")
  assert.equal(rows[0]!.tokens, 10)
  assert.equal(rows[0]!.cacheRead, 1000)
  assert.equal(modelLabel({ id: "x", providerID: "p" }), "x")
})

test("Rangliste: sortiert, Top-N mit Sonstige, Anteile bezogen auf alle, leere Zeilen entfallen", () => {
  const rows = [
    ...[5, 3, 2, 1, 1].map((cost, i) => ({ key: `k${i}`, label: `n${i}`, cost, tokens: 100 - i, cacheRead: 7 })),
    { key: "leer", label: "leer", cost: 0, tokens: 0, cacheRead: 0 },
  ]
  const ranked = rank(rows, "cost", 3, "Sonstige")
  assert.deepEqual(ranked.rows.map((r) => r.label), ["n0", "n1", "n2", "Sonstige"])
  assert.equal(ranked.total, 12)
  const other = ranked.rows[3]!
  assert.equal(other.other, true)
  assert.equal(other.count, 2)
  assert.equal(other.cost, 2)
  assert.equal(other.cacheRead, 14)
  assert.equal(shareOf(ranked.rows[0]!, "cost", ranked.total), 5 / 12)
  assert.equal(ranked.rows.reduce((s, r) => s + metricValue(r, "cost"), 0), ranked.total) // Summe der Zeilen = Gesamt
  const byTokens = rank(rows, "tokens", 10, "Sonstige")
  assert.equal(byTokens.rows.length, 5)
  assert.equal(byTokens.rows.some((r) => r.other), false)
})

test("Sitzungs-, Projekt- und Agentenzeilen", () => {
  const sessions = sessionRows([{ id: "s", projectID: "p", title: undefined, cost: 3, tokens: tokens(1, 1, 1, 50, 1), subagents: 2, updated: 1 }], "Ohne Titel")
  assert.equal(sessions[0]!.label, "Ohne Titel")
  assert.equal(sessions[0]!.sessionId, "s")
  const projects = projectRows([{ id: "a", name: "A", stats: stats({ cost: 2, steps: 1 }) }, { id: "b", name: "B", stats: stats() }])
  assert.deepEqual(projects.map((p) => p.label), ["A"])
  assert.equal(agentRows([{ agent: "coordinator", sessions: 2, cost: 4, tokens: tokens(1) }])[0]!.cost, 4)
})

test("Tagesreihen: Arten getrennt, Cache-Lesen gesondert, Spitzentag", () => {
  const day = (d: number, t: Tokens, cost: number) => ({ date: new Date(2026, 10, d), stats: stats({ tokens: t, cost }) })
  const series = dailySeries([day(1, tokens(1, 2, 3, 1000, 4), 1), day(2, tokens(10, 20, 30, 5000, 40), 2), day(3, tokens(), 0)], (date) => String(date.getDate()))
  assert.deepEqual(series.labels, ["1", "2", "3"])
  assert.deepEqual(series.direct, [10, 100, 0])
  assert.deepEqual(series.cacheRead, [1000, 5000, 0])
  assert.equal(series.peak, 1)
  assert.deepEqual(series.cost, [1, 2, 0])
  assert.equal(dailySeries([day(1, tokens(), 0)], String).peak, -1)
  assert.deepEqual(dailySeries([], String).labels, [])
})

test("Wochenreihen: KW-Beschriftung, unvollständige Wochen, Jahreswechsel", () => {
  const day = (y: number, m: number, d: number, cost: number) => ({ date: new Date(y, m, d), stats: stats({ cost, tokens: tokens(cost) }) })
  const weeks = groupWeeks([day(2026, 10, 23, 1), day(2026, 10, 24, 1), day(2026, 10, 25, 1), day(2026, 10, 26, 1), day(2026, 10, 27, 1), day(2026, 10, 28, 1), day(2026, 10, 29, 1), day(2026, 10, 30, 5)])
  const series = weeklySeries(weeks, "KW")
  assert.deepEqual(series.labels, ["KW 48", "KW 49"])
  assert.deepEqual(series.partial, [false, true])
  assert.equal(series.peakCost, 0)
  const across = weeklySeries(groupWeeks([day(2026, 11, 28, 1), day(2027, 0, 5, 1)]), "KW")
  assert.ok(across.labels.every((label) => label.includes("’")))
  assert.equal(weeklySeries([], "KW").peakCost, -1)
})

test("Format: Vorzeichen und Kosten ohne Währung", () => {
  const f = makeFormat("de-DE")
  assert.equal(f.signed(12.34), "+12,3")
  assert.equal(f.signed(-5), "-5")
  assert.equal(f.costPlain(3), "3,00")
})

const stubT = (key: string, params: Record<string, string | number> = {}) => (key === "week.line" ? `Woche · ${params.spent} von ${params.budget}` : `${key}${Object.keys(params).length ? ` ${JSON.stringify(params)}` : ""}`)

test("Wochenleiste: Text, Prozent, Wort, Tooltip (Budget eingestellt, im Soll)", () => {
  const now = new Date(2026, 11, 2, 12)
  const f = makeFormat("de-DE")
  const texts = weekTexts({ spent: 21, budget: 60, source: "manual", state: weekState(21, 60, now), last: 18, now }, f, stubT, "de-DE")
  assert.match(texts.line, /^Woche · .*21,00.* von .*60,00/)
  assert.equal(texts.percent, "35 %")
  assert.equal(texts.word, "")
  assert.match(texts.valuetext, /week\.valuetext.*"percent":35/)
  const lines = texts.tooltip.split("\n")
  assert.equal(lines[0], "week.title")
  assert.ok(lines.some((l) => l.startsWith("week.tip.budget.manual")))
  assert.ok(lines.some((l) => l.startsWith("week.tip.last")))
  assert.ok(lines.some((l) => l.includes("Mo") && l.includes("So")), "Montag bis Sonntag")
})

test("Wochenleiste: Quelle im Tooltip – LiteLLM exakt, gemischt, geschätzt (mit Zusatz „geschätzt“)", () => {
  const now = new Date(2026, 11, 2, 12)
  const f = makeFormat("de-DE")
  const base = { spent: 21, budget: 60, source: "manual" as const, state: weekState(21, 60, now), now }
  const real = weekTexts({ ...base, cost: "litellm" }, f, stubT, "de-DE")
  assert.ok(real.tooltip.includes("week.src.litellm · week.src.budget.manual"))
  assert.doesNotMatch(real.line, /kpi\.estimated/)
  const mixed = weekTexts({ ...base, cost: "mixed", since: new Date(2026, 11, 1, 14, 10).getTime() }, f, stubT, "de-DE")
  assert.ok(mixed.tooltip.includes("week.src.mixed"))
  assert.match(mixed.line, /kpi\.estimated/)
  const est = weekTexts({ ...base, cost: "estimate" }, f, stubT, "de-DE")
  assert.ok(est.tooltip.includes("week.src.estimate · week.src.budget.manual"))
  assert.match(est.line, /kpi\.estimated/)
})

test("Wochenleiste: über Budget – Wort steht rechts, Präfix links entfällt, Prozent ungekappt", () => {
  const now = new Date(2026, 11, 2, 12)
  const texts = weekTexts({ spent: 78, budget: 60, source: "auto", state: weekState(78, 60, now), now }, makeFormat("de-DE"), stubT, "de-DE")
  assert.equal(texts.percent, "130 % · week.over")
  assert.doesNotMatch(texts.line, /^Woche/)
  assert.equal(texts.word, "week.over")
  assert.ok(texts.tooltip.includes("week.tip.budget.auto"))
  assert.ok(!texts.tooltip.includes("week.tip.last"), "ohne Vorwoche keine Zeile")
})

test("Wochenleiste: ohne Budget nur Betrag und „Budget festlegen“", () => {
  const now = new Date(2026, 11, 2, 12)
  const texts = weekTexts({ spent: 5, budget: undefined, source: "none", state: weekState(5, undefined, now), now }, makeFormat("en-US"), stubT, "en-US")
  assert.match(texts.line, /week\.line\.nobudget/)
  assert.equal(texts.percent, "week.set")
  assert.match(texts.valuetext, /nobudget/)
  assert.ok(texts.tooltip.includes("week.tip.budget.none"))
})

// ── Projektzeilen mit Unterzeilen (erfundene Daten) ────────────────

const usage = (cost: number, input = 1): StatsLite => stats({ steps: 1, cost, tokens: tokens(input, 0, 0, 100, 0) })
const fakeTree = { mainOf: (id: string) => ({ r1: "main", r2: "main", t: "t" })[id] ?? id, isHelper: (id: string) => id === "t" }

test("Projektzeilen: Kinder werden ins Hauptprojekt gerechnet und erscheinen als Unterzeilen", () => {
  const rows = groupedProjectRows(
    [{ id: "main", name: "Shop", stats: usage(10) }, { id: "r1", name: "lauf-1", stats: usage(4) }, { id: "r2", name: "lauf-2", stats: usage(1) }, { id: "other", name: "Blog", stats: usage(3) }],
    fakeTree,
    "Hilfsläufe",
  )
  const main = rows.find((r) => r.key === "main")!
  assert.equal(main.cost, 15)
  assert.equal(main.cacheRead, 300)
  assert.deepEqual(main.children!.map((c) => c.label), ["lauf-1", "lauf-2"]) // nach Kosten
  assert.equal(rows.find((r) => r.key === "other")!.children, undefined)
  assert.equal(rows.some((r) => r.key === "r1"), false, "Kinder erscheinen nicht als eigene Zeile")
  assert.equal(rows.reduce((n, r) => n + r.cost, 0), 18, "Gesamtsumme bleibt gleich")
})

test("Projektzeilen: Hauptprojekt ohne eigenen Verbrauch bekommt trotzdem die Summe seiner Kinder", () => {
  const rows = groupedProjectRows([{ id: "r1", name: "lauf-1", stats: usage(4) }, { id: "r2", name: "lauf-2", stats: usage(2) }], fakeTree, "Hilfsläufe")
  assert.equal(rows.length, 1)
  assert.equal(rows[0]!.key, "main")
  assert.equal(rows[0]!.cost, 6)
  assert.equal(rows[0]!.children!.length, 2)
})

test("Projektzeilen: Hilfsläufe bilden die Sammelzeile; ohne Baum bleibt alles flach; leere Projekte entfallen", () => {
  const rows = groupedProjectRows([{ id: "t", name: "probe", stats: usage(2) }, { id: "x", name: "X", stats: usage(5) }, { id: "leer", name: "Leer", stats: stats() }], fakeTree, "Hilfsläufe")
  assert.deepEqual(rows.map((r) => r.key).sort(), [HELPERS_ID, "x"].sort())
  assert.equal(rows.find((r) => r.key === HELPERS_ID)!.label, "Hilfsläufe")
  assert.equal(rows.find((r) => r.key === HELPERS_ID)!.children![0]!.label, "probe")
  assert.equal(groupedProjectRows([{ id: "r1", name: "a", stats: usage(1) }], undefined, "H").length, 1)
})
