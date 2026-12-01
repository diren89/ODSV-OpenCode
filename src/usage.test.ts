import assert from "node:assert/strict"
import { test } from "node:test"
import {
  addDays,
  byAgent,
  cacheShare,
  comparisonDays,
  emptyStats,
  dateKey,
  isFuture,
  dayRange,
  delta,
  directTokens,
  groupWeeks,
  isoWeek,
  mergeModels,
  periodDays,
  pointsDelta,
  previousDays,
  rangeOf,
  rootUsage,
  sumStats,
  topN,
  totalTokens,
  weekKey,
  weekStart,
  type SessionUsage,
  type StatsLite,
  type Tokens,
} from "./usage.ts"

const tokens = (input = 0, output = 0, reasoning = 0, read = 0, write = 0): Tokens => ({ input, output, reasoning, cache: { read, write } })
const stats = (extra: Partial<StatsLite> = {}): StatsLite => ({ sessions: 0, subagents: 0, prompts: 0, steps: 0, tokens: tokens(), cost: 0, models: [], ...extra })

test("Tagesbereiche: lokale Mitternacht bis eine Millisekunde vor der nächsten", () => {
  const range = dayRange(new Date(2026, 10, 30, 15, 30))
  assert.equal(range.from, new Date(2026, 10, 30).getTime())
  assert.equal(range.to, new Date(2026, 11, 1).getTime() - 1)
  assert.equal(dateKey(new Date(2026, 0, 5)), "2026-01-05")
})

test("Tagesbereiche überlappen nicht und schließen lückenlos an (auch über die Zeitumstellung)", () => {
  for (const start of [new Date(2026, 2, 28), new Date(2026, 9, 24)]) {
    const a = dayRange(start)
    const b = dayRange(addDays(start, 1))
    const c = dayRange(addDays(start, 2))
    assert.equal(a.to + 1, b.from)
    assert.equal(b.to + 1, c.from)
  }
})

test("Zeiträume: 7/30/90 Tage enden heute, Monat beginnt am Ersten", () => {
  const now = new Date(2026, 10, 30, 9)
  const seven = periodDays("7", now)
  assert.equal(seven.length, 7)
  assert.equal(dateKey(seven[0]!), "2026-11-24")
  assert.equal(dateKey(seven[6]!), "2026-11-30")
  assert.equal(periodDays("90", now).length, 90)
  const month = periodDays("month", new Date(2026, 1, 11))
  assert.equal(month.length, 11)
  assert.equal(dateKey(month[0]!), "2026-02-01")
})

test("Vorzeitraum: gleich lang, unmittelbar davor", () => {
  const days = periodDays("7", new Date(2026, 10, 30))
  const previous = previousDays(days)
  assert.equal(previous.length, 7)
  assert.equal(dateKey(previous[0]!), "2026-11-17")
  assert.equal(dateKey(previous[6]!), "2026-11-23")
  assert.equal(dayRange(previous[6]!).to + 1, rangeOf(days).from)
  assert.deepEqual(previousDays([]), [])
  assert.deepEqual(rangeOf([]), { from: 0, to: 0 })
})

test("ISO-Wochen: Jahreswechsel und KW 53", () => {
  assert.deepEqual(isoWeek(new Date(2026, 0, 1)), { year: 2026, week: 1 }) // Donnerstag
  assert.deepEqual(isoWeek(new Date(2024, 11, 30)), { year: 2025, week: 1 }) // Montag gehört zu KW 1/2025
  assert.deepEqual(isoWeek(new Date(2021, 0, 3)), { year: 2020, week: 53 })
  assert.deepEqual(isoWeek(new Date(2026, 10, 30)), { year: 2026, week: 49 })
  assert.equal(weekKey({ year: 2026, week: 5 }), "2026-KW05")
  assert.equal(dateKey(weekStart(new Date(2026, 10, 29))), "2026-11-23") // Sonntag → Montag davor
})

test("Summen, Cache-Anteil, direkte Tokens", () => {
  const t = tokens(10, 20, 30, 900, 40)
  assert.equal(totalTokens(t), 1000)
  assert.equal(directTokens(t), 100)
  assert.equal(cacheShare(t), 0.9)
  assert.equal(cacheShare(tokens()), 0)
  const sum = sumStats([stats({ steps: 2, cost: 1.5, tokens: t }), stats({ steps: 3, cost: 0.5, tokens: t, sessions: 4 })])
  assert.equal(sum.steps, 5)
  assert.equal(sum.cost, 2)
  assert.equal(sum.sessions, 4)
  assert.equal(sum.tokens.cache.read, 1800)
})

test("Modelle: gleiche Modelle inkl. Variante addieren, andere Variante bleibt getrennt, sortiert nach Kosten", () => {
  const m = (id: string, variant: string | undefined, cost: number, steps = 1) => ({ model: { id, providerID: "p", variant }, steps, tokens: tokens(1), cost })
  const merged = mergeModels([[m("a", "x", 1), m("b", undefined, 5)], [m("a", "x", 2, 3), m("a", "y", 0.5)]])
  assert.deepEqual(merged.map((i) => [i.model.id, i.model.variant, i.cost, i.steps]), [["b", undefined, 5, 1], ["a", "x", 3, 4], ["a", "y", 0.5, 1]])
})

test("Delta: Prozent, Richtung, Vorzeitraum 0, ±0,5 % = unverändert", () => {
  assert.deepEqual(delta(150, 100), { pct: 50, dir: "up" })
  assert.deepEqual(delta(50, 100), { pct: -50, dir: "down" })
  assert.equal(delta(100.2, 100).dir, "flat")
  assert.deepEqual(delta(5, 0), { pct: null, dir: "up" })
  assert.deepEqual(delta(0, 0), { pct: null, dir: "flat" })
  assert.equal(pointsDelta(0.9, 0.8).dir, "up")
  assert.ok(Math.abs(pointsDelta(0.9, 0.8).pct! - 10) < 1e-9)
})

test("Top-N mit Sonstige: Rest wird zusammengefasst, kein Rest = keine Sonstige", () => {
  const items = [{ n: "a", v: 5 }, { n: "b", v: 9 }, { n: "c", v: 1 }, { n: "d", v: 2 }]
  const other = (rest: typeof items) => ({ n: "Sonstige", v: rest.reduce((s, i) => s + i.v, 0) })
  assert.deepEqual(topN(items, 2, (i) => i.v, other), [{ n: "b", v: 9 }, { n: "a", v: 5 }, { n: "Sonstige", v: 3 }])
  assert.equal(topN(items, 4, (i) => i.v, other).length, 4)
  assert.equal(topN(items, 10, (i) => i.v, other).some((i) => i.n === "Sonstige"), false)
})

test("Wochen: nach ISO-KW gruppiert, unvollständige Woche trägt die Zahl ihrer Tage", () => {
  const day = (y: number, m: number, d: number, steps: number, cost: number) => ({ date: new Date(y, m, d), stats: stats({ steps, cost }) })
  const weeks = groupWeeks([day(2026, 10, 30, 1, 1), day(2026, 10, 23, 2, 2), day(2026, 10, 29, 4, 4), day(2026, 10, 24, 8, 8)])
  assert.deepEqual(weeks.map((w) => [w.key, w.days, w.stats.steps, w.stats.cost]), [["2026-KW48", 3, 14, 14], ["2026-KW49", 1, 1, 1]])
  const sumDays = weeks.reduce((n, w) => n + w.stats.steps, 0)
  assert.equal(sumDays, 15)
  assert.equal(weeks[0]!.days, 3)
})

const session = (id: string, extra: Partial<SessionUsage> = {}): SessionUsage => ({
  id,
  projectID: "p1",
  cost: 1,
  tokens: tokens(1, 1, 1, 10, 1),
  time: { created: 1, updated: 100 },
  ...extra,
})
const all = { from: 0, to: 1000 }

test("Wurzelsitzungen enthalten die Kosten ihrer Subagenten; Subagenten erscheinen nicht einzeln", () => {
  const rows = rootUsage([session("a", { cost: 10 }), session("b", { parentID: "a", cost: 2 }), session("c", { parentID: "b", cost: 3 })], all)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]!.id, "a")
  assert.equal(rows[0]!.cost, 15)
  assert.equal(rows[0]!.subagents, 2)
  assert.equal(rows[0]!.tokens.cache.read, 30)
})

test("Wurzelsitzungen: Zeitraum (Aktivität der Wurzel oder eines Subagenten) und Projektfilter", () => {
  const sessions = [
    session("old", { time: { created: 1, updated: 10 } }),
    session("r", { time: { created: 1, updated: 50 } }),
    session("s", { parentID: "r", time: { created: 1, updated: 600 } }),
    session("other", { projectID: "p2", time: { created: 1, updated: 600 } }),
  ]
  assert.deepEqual(rootUsage(sessions, { from: 500, to: 700 }).map((r) => r.id).sort(), ["other", "r"])
  assert.deepEqual(rootUsage(sessions, { from: 500, to: 700 }, "p1").map((r) => r.id), ["r"])
})

test("Wurzelsitzungen: fehlender oder kreisender Elternverweis bricht nicht ab", () => {
  const rows = rootUsage([session("x", { parentID: "fehlt", cost: 1 }), session("y", { parentID: "z" }), session("z", { parentID: "y" })], all)
  assert.ok(rows.some((r) => r.id === "x"))
  assert.ok(rows.length >= 2)
})

test("Agenten: Summe je Agent, ohne Agent unter „–“, im Zeitraum und je Projekt", () => {
  const rows = byAgent(
    [session("a", { agent: "coordinator", cost: 5 }), session("b", { agent: "coordinator", cost: 1 }), session("c", { cost: 2 }), session("d", { agent: "x", time: { created: 1, updated: 9999 } }), session("e", { agent: "y", projectID: "p2" })],
    all,
    "p1",
  )
  assert.deepEqual(rows.map((r) => [r.agent, r.sessions, r.cost]), [["coordinator", 2, 6], ["–", 1, 2]])
})

test("laufende Woche: Montag bis Sonntag, Vergleich mit denselben Wochentagen der Vorwoche", () => {
  // Mittwoch, 2. Dezember 2026
  const now = new Date(2026, 11, 2, 15, 0)
  const days = periodDays("week", now)
  assert.equal(days.length, 7)
  assert.equal(days[0]!.getDay(), 1) // Montag
  assert.equal(days[6]!.getDay(), 0) // Sonntag
  assert.equal(dateKey(days[0]!), "2026-11-30")
  assert.equal(dateKey(days[6]!), "2026-12-06")
  const compare = comparisonDays("week", days, now)
  assert.deepEqual(compare.map(dateKey), ["2026-11-23", "2026-11-24", "2026-11-25"])
  assert.equal(isFuture(days[3]!, now), true)
  assert.equal(isFuture(days[2]!, now), false)
  // Sonntag gehört noch zur laufenden Woche
  const sunday = periodDays("week", new Date(2026, 11, 6, 23, 0))
  assert.equal(dateKey(sunday[0]!), "2026-11-30")
  // andere Zeiträume unverändert
  assert.deepEqual(comparisonDays("7", periodDays("7", now), now).length, 7)
})

test("groupWeeks: künftige Tage der laufenden Woche machen sie nicht vollständig", () => {
  const now = new Date(2026, 11, 2, 12)
  const days = periodDays("week", now).map((date) => ({ date, stats: emptyStats() }))
  assert.equal(groupWeeks(days, now)[0]!.days, 3)
  assert.equal(groupWeeks(days)[0]!.days, 7)
})

test("delta: fast leerer Vorzeitraum gilt als neu statt riesiger Prozentwerte", () => {
  assert.deepEqual(delta(407.57, 2.37), { pct: null, dir: "up" })
  const normal = delta(110, 100)
  assert.equal(normal.dir, "up")
  assert.ok(Math.abs((normal.pct ?? 0) - 10) < 1e-9)
  assert.equal(delta(100, 5).pct, 1900) // genau 5 %: noch Prozent
  assert.deepEqual(delta(0, 0), { pct: null, dir: "flat" })
  assert.equal(delta(1, 100).dir, "down")
})

import { averageBudget, lastFullWeeks, normalizeBudget, resolveBudget, sameTimeLastWeek, weekPace, weekState } from "./usage.ts"

test("Wochenbudget: letzte 4 volle Wochen Mo–So, lückenlos, jüngste zuerst", () => {
  const weeks = lastFullWeeks(new Date(2026, 11, 2, 10)) // Mi 2.12.2026 (KW 49)
  assert.equal(weeks.length, 4)
  assert.equal(dateKey(new Date(weeks[0]!.from)), "2026-11-23")
  assert.equal(dateKey(new Date(weeks[0]!.to)), "2026-11-29")
  assert.equal(dateKey(new Date(weeks[3]!.from)), "2026-11-02")
  for (let i = 0; i < 3; i++) assert.equal(dateKey(new Date(weeks[i + 1]!.to + 1)), dateKey(new Date(weeks[i]!.from)), "Wochen schließen lückenlos an") // Sonntag-Ende +1 ms = Montag der Folgewoche
  assert.ok(weeks[0]!.to < new Date(2026, 10, 30).getTime()) // endet vor dem Montag der laufenden Woche
  // am Montag selbst: Vorwoche endet gestern
  assert.equal(dateKey(new Date(lastFullWeeks(new Date(2026, 10, 30, 8))[0]!.to)), "2026-11-29")
  // über Zeitumstellung (letzter Sonntag im Oktober)
  const dst = lastFullWeeks(new Date(2026, 10, 4))
  assert.equal(dateKey(new Date(dst[0]!.from)), "2026-10-26")
  assert.equal(dateKey(new Date(dst[0]!.to)), "2026-11-01")
})

test("Budget: Durchschnitt nur über Wochen mit Verbrauch; keine Wochen = kein Budget", () => {
  assert.equal(averageBudget([100, 0, 50, 0]), 75)
  assert.equal(averageBudget([10, 20, 30, 40]), 25)
  assert.equal(averageBudget([0, 0, 0, 0]), undefined)
  assert.equal(averageBudget([]), undefined)
  assert.equal(averageBudget([Number.NaN, -5, 8]), 8)
})

test("Budget: eingestelltes Budget gewinnt; 0, Müll und negativ heißen automatisch", () => {
  assert.deepEqual(resolveBudget(60, 25), { value: 60, source: "manual" })
  assert.deepEqual(resolveBudget(0, 25), { value: 25, source: "auto" })
  assert.deepEqual(resolveBudget(-3, undefined), { value: undefined, source: "none" })
  assert.deepEqual(resolveBudget("x", 25), { value: 25, source: "auto" })
  assert.equal(normalizeBudget(Number.NaN), 0)
  assert.equal(normalizeBudget(12.5), 12.5)
})

test("Soll-Stand: vergangene Tage plus heutiger anteilig nach Uhrzeit, durch 7", () => {
  assert.equal(weekPace(new Date(2026, 10, 30, 0, 0)), 0) // Montag 00:00
  assert.ok(Math.abs(weekPace(new Date(2026, 10, 30, 12)) - 0.5 / 7) < 1e-9) // Montag Mittag
  assert.ok(Math.abs(weekPace(new Date(2026, 11, 2, 18)) - (2 + 0.75) / 7) < 1e-9) // Mittwoch 18 Uhr
  assert.ok(weekPace(new Date(2026, 11, 6, 23, 59)) > 0.99) // Sonntag spät
  assert.ok(weekPace(new Date(2026, 11, 6, 23, 59)) < 1)
})

test("Wochenstatus: ok, ahead, near, over, none; Füllung bei 100 % gekappt, Prozent echt", () => {
  const wed = new Date(2026, 11, 2, 12) // Soll = 2,5/7 ≈ 35,7 %
  assert.equal(weekState(10, 100, wed).status, "ok")
  assert.equal(weekState(40, 100, wed).status, "ahead")
  assert.equal(weekState(95, 100, wed).status, "near")
  assert.equal(weekState(100, 100, wed).status, "near") // genau 100 % ist „erreicht“, nicht „über“
  assert.equal(weekState(130, 100, wed).status, "over")
  const over = weekState(130, 100, wed)
  assert.equal(over.fill, 1)
  assert.equal(over.percent, 130)
  assert.equal(weekState(5, undefined, wed).status, "none")
  assert.equal(weekState(5, 0, wed).fill, 0)
  assert.equal(weekState(-1, 100, wed).percent, 0)
  assert.ok(Math.abs(weekState(10, 100, wed).pace - 2.5 / 7) < 1e-9)
})

test("Vorwoche zum gleichen Zeitpunkt: ab Montag der Vorwoche bis gleicher Wochentag und Uhrzeit (15 min abgerundet)", () => {
  const range = sameTimeLastWeek(new Date(2026, 11, 2, 14, 37)) // Mi 14:37
  assert.equal(dateKey(new Date(range.from)), "2026-11-23")
  const end = new Date(range.to + 1)
  assert.equal(dateKey(end), "2026-11-25")
  assert.equal(end.getHours() * 60 + end.getMinutes(), 14 * 60 + 30)
  assert.ok(range.to > range.from)
})

import { parseBudgetInput } from "./usage.ts"

test("Budget-Eingabe: toleranter Text – Zahl, Komma, Währung, Tausendertrenner", () => {
  const v = (text: string) => parseBudgetInput(text)
  const value = (n: number) => ({ kind: "value", value: n })
  assert.deepEqual(v("150"), value(150))
  assert.deepEqual(v("150,50"), value(150.5))
  assert.deepEqual(v("150.50"), value(150.5))
  assert.deepEqual(v("150 $"), value(150))
  assert.deepEqual(v("$150"), value(150))
  assert.deepEqual(v("  150 USD "), value(150))
  assert.deepEqual(v("US$ 150,5"), value(150.5))
  assert.deepEqual(v("1.200,00"), value(1200))
  assert.deepEqual(v("1,200.50"), value(1200.5))
  assert.deepEqual(v("1.200"), value(1200)) // einzelner Trenner + genau drei Ziffern = Tausender
  assert.deepEqual(v("1,200"), value(1200))
  assert.deepEqual(v("123.456.789"), { kind: "invalid" }) // über der Obergrenze von 1 Mio.
  assert.deepEqual(v("1.234.567,00"), { kind: "invalid" })
  assert.deepEqual(v("123.456"), value(123456))
  assert.deepEqual(v("999.999,99"), value(999999.99))
  assert.deepEqual(v("0,5"), value(0.5))
  assert.deepEqual(v("0,500"), value(0.5)) // führende 0: Dezimal
  assert.deepEqual(v("150,5"), value(150.5))
  assert.deepEqual(v("1\u00a0200,00 $"), value(1200)) // geschütztes Leerzeichen
})

test("Budget-Eingabe: leer = automatisch; Null, negativ, Text, absurd = ungültig", () => {
  assert.deepEqual(parseBudgetInput(""), { kind: "auto" })
  assert.deepEqual(parseBudgetInput("   "), { kind: "auto" })
  for (const bad of ["0", "0,00", "-5", "abc", "12abc", "$", "1.2.3", "1,2,3", "9999999999", "∞", "1e3"]) assert.deepEqual(parseBudgetInput(bad), { kind: "invalid" }, bad)
})
