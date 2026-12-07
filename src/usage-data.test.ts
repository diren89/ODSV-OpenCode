import assert from "node:assert/strict"
import { test } from "node:test"
import { createLimiter, createPromiseCache, createUsageLoader, toLite } from "./usage-data.ts"
import { periodDays } from "./usage.ts"

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

test("Limiter: höchstens n gleichzeitig, alle laufen durch", async () => {
  const run = createLimiter(3)
  let active = 0
  let peak = 0
  const results = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      run(async () => {
        active++
        peak = Math.max(peak, active)
        await tick(2)
        active--
        return i
      }),
    ),
  )
  assert.equal(peak, 3)
  assert.deepEqual(results, Array.from({ length: 12 }, (_, i) => i))
})

test("Promise-Cache: gleiche Schlüssel laufen einmal; Unveränderliches bleibt, Heutiges verfällt; Fehler werden nicht gemerkt", async () => {
  let time = 0
  const cache = createPromiseCache({ now: () => time })
  let calls = 0
  const load = async () => ++calls
  assert.deepEqual(await Promise.all([cache.get("past", load, Infinity), cache.get("past", load, Infinity)]), [1, 1])
  time = 10 ** 12
  assert.equal(await cache.get("past", load, Infinity), 1)
  const today = () => cache.get("today", load, 60_000)
  const first = await today()
  time += 59_000
  assert.equal(await today(), first)
  time += 2_000
  assert.equal(await today(), first + 1)
  let attempts = 0
  const flaky = () => cache.get("x", async () => { attempts++; if (attempts === 1) throw new Error("boom"); return "ok" }, Infinity)
  await assert.rejects(flaky())
  assert.equal(await flaky(), "ok")
})

test("Loader: Tageswerte je Tag, Gesamtaufruf, Vorzeitraum; zweiter Aufruf kommt aus dem Cache (vergangene Tage)", async () => {
  const calls: { from: number; to: number; project?: string }[] = []
  const tokens = { input: 1, output: 2, reasoning: 3, cache: { read: 4, write: 5 } }
  const client = {
    experimental: { session: { stats: async (input: { from: number; to: number; project?: string }) => {
      calls.push(input)
      return { sessions: 1, subagents: 0, prompts: 1, steps: 2, tokens, cost: 0.5, models: [], activity: [], tools: {}, activeDays: 1, streak: 0, range: { from: 0, to: 0 } }
    } } },
    project: { list: async () => [{ id: "p1", canonical: "/x/Alpha", time: {} }, { id: "p2", canonical: "/x/Beta", name: "Beta!", time: { archived: 1 } }] },
    session: { list: async () => ({ data: [{ id: "s1", projectID: "p1", cost: 2, tokens, time: { created: 1, updated: 2 }, title: "T" }], cursor: {} }) },
  }
  const now = new Date(2026, 10, 30, 12)
  const loader = createUsageLoader(client as never, "Europe/Berlin", () => now)
  const days = periodDays("7", now)
  const data = await loader.load(days, undefined)
  // 7 Tage + gesamt + Vorzeitraum + 1 aktives Projekt
  assert.equal(calls.length, 7 + 2 + 1)
  assert.equal(data.days.length, 7)
  assert.equal(data.projects.length, 1)
  assert.equal(data.projects[0]!.name, "Alpha")
  assert.equal(data.sessions.length, 1)
  assert.equal(data.whole.tokens.cache.read, 4)
  assert.ok(data.range.to > data.range.from)
  await loader.load(days, undefined)
  assert.equal(calls.length, 10, "zweiter Aufruf innerhalb von 60 s: alles aus dem Cache")
})

test("toLite übernimmt die Felder der Statistik", () => {
  const lite = toLite({ sessions: 2, subagents: 1, prompts: 3, steps: 4, tokens: { input: 1, output: 1, reasoning: 1, cache: { read: 1, write: 1 } }, cost: 9, models: [{ model: { id: "m", providerID: "p" }, steps: 1, tokens: { input: 1, output: 1, reasoning: 1, cache: { read: 1, write: 1 } }, cost: 9 }] } as never)
  assert.equal(lite.cost, 9)
  assert.equal(lite.models[0]!.model.id, "m")
})

test("Loader: mehrere Projekte (Hauptprojekt und Unterprojekte) werden addiert; ein Aufruf je Projekt", async () => {
  const seen: (string | undefined)[] = []
  const t = (n: number) => ({ input: n, output: 0, reasoning: 0, cache: { read: 0, write: 0 } })
  const client = {
    experimental: { session: { stats: async (input: { project?: string }) => { seen.push(input.project); return { sessions: 1, subagents: 0, prompts: 1, steps: 1, tokens: t(input.project === "p2" ? 10 : 1), cost: input.project === "p2" ? 2 : 1, models: [] } } } },
    project: { list: async () => [] },
    session: { list: async (input: { project?: string }) => ({ data: [{ id: `s-${input.project}`, projectID: input.project, cost: 1, tokens: t(1), time: { created: 1, updated: 2 } }], cursor: {} }) },
  }
  const now = new Date(2026, 11, 2, 12)
  const loader = createUsageLoader(client as never, "Europe/Berlin", () => now)
  const days = periodDays("7", now)
  const data = await loader.load(days, ["p1", "p2"])
  assert.equal(data.whole.cost, 3)
  assert.equal(data.whole.tokens.input, 11)
  assert.deepEqual([...new Set(seen)].sort(), ["p1", "p2"])
  assert.equal(data.sessions.length, 2, "Sitzungen beider Projekte")
  assert.equal(data.projects.length, 0, "bei Auswahl keine Projektliste")
})
