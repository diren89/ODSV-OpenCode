import assert from "node:assert/strict"
import { test } from "node:test"
import {
  candidateProviders,
  cheapest,
  combineWeek,
  defaultModel,
  dueForFetch,
  embeddingModel,
  expandHome,
  keyOf,
  limitWeeks,
  MAX_WEEKS,
  normalizeStarts,
  parseSecret,
  providersOf,
  readSpend,
  recordSpend,
  stripJsonc,
  weeklyReal,
} from "./litellm.ts"
import { createSpendService, type ServiceDeps } from "./litellm-service.ts"

const T = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m, d, h, min).getTime()
const headersOf = (map: Record<string, string>) => ({ get: (name: string) => map[name.toLowerCase()] ?? null })

// ── Auflösen ───────────────────────────────────────────────────────

test("Schlüsselreferenzen: {file:}, {env:}, Klartext, leer", () => {
  assert.deepEqual(parseSecret("{file:~/.config/x/key}"), { kind: "file", path: "~/.config/x/key" })
  assert.deepEqual(parseSecret("{env:LITELLM_KEY}"), { kind: "env", name: "LITELLM_KEY" })
  assert.deepEqual(parseSecret("sk-abc"), { kind: "plain", value: "sk-abc" })
  assert.deepEqual(parseSecret("  {file: /a/b }  "), { kind: "file", path: "/a/b" })
  assert.equal(parseSecret(""), undefined)
  assert.equal(parseSecret(undefined), undefined)
  assert.equal(parseSecret(5), undefined)
  assert.equal(parseSecret("{env:1BAD}")?.kind, "plain") // kein gültiger Name: bleibt Klartext
})

test("Home auflösen", () => {
  assert.equal(expandHome("~/a/b", "/Users/x"), "/Users/x/a/b")
  assert.equal(expandHome("~", "/Users/x"), "/Users/x")
  assert.equal(expandHome("/abs/p", "/Users/x"), "/abs/p")
  assert.equal(expandHome("~andere/p", "/Users/x"), "~andere/p")
})

test("Provider: nur mit baseURL; litellm zuerst, Schlüssel bleibt Referenz; Modelle aus der Konfiguration", () => {
  const providers = providersOf({
    provider: {
      other: { options: { baseURL: "https://a.example/v1/", apiKey: "{env:A}" }, models: { m1: {} } },
      litellm: { options: { baseURL: "https://litellm.example/v1", apiKey: "{file:~/k}" }, models: { "glm-5.3-flash": {}, "claude-opus": {} } },
      kaputt: { options: { baseURL: "kein-url" } },
      leer: {},
    },
  })
  assert.deepEqual(providers.map((p) => p.id), ["other", "litellm"])
  assert.equal(providers[0]!.baseURL, "https://a.example/v1") // ohne Schrägstrich am Ende
  assert.deepEqual(candidateProviders(providers).map((p) => p.id), ["litellm", "other"])
  assert.deepEqual(providers[1]!.models, ["glm-5.3-flash", "claude-opus"])
  assert.deepEqual(providersOf(undefined), [])
  assert.deepEqual(providersOf({ provider: 3 }), [])
})

test("JSONC: Kommentare und Kommas, Zeichenketten bleiben unberührt", () => {
  const text = `{
    // Kommentar
    "url": "https://x.example/v1", /* Block */ "a": [1, 2,],
    "k": "a//b /* nicht */",
  }`
  assert.deepEqual(JSON.parse(stripJsonc(text)), { url: "https://x.example/v1", a: [1, 2], k: "a//b /* nicht */" })
})

// ── Modellwahl ─────────────────────────────────────────────────────

test("Modellwahl: günstigstes nach gemessenen Kosten; Müll ignoriert; Vorgabe nach Namen; Embedding bevorzugt „small“", () => {
  assert.equal(cheapest([{ model: "a", cost: 1e-5 }, { model: "b", cost: 2.6e-6 }, { model: "c", cost: Number.NaN }]), "b")
  assert.equal(cheapest([]), undefined)
  assert.equal(cheapest([{ model: "x", cost: Number.NaN }]), undefined)
  assert.equal(defaultModel(["claude-opus", "glm-5.3-flash", "gpt-mini"]), "glm-5.3-flash")
  assert.equal(defaultModel(["claude-opus", "gpt"]), "claude-opus")
  assert.equal(defaultModel(["a", "b"], "b"), "b")
  assert.equal(defaultModel(["a"], "nix"), "a")
  assert.equal(defaultModel([]), undefined)
  assert.equal(embeddingModel(["gpt", "text-embedding-3-large", "text-embedding-3-small"]), "text-embedding-3-small")
  assert.equal(embeddingModel(["gpt"]), undefined)
})

// ── Antwort ────────────────────────────────────────────────────────

test("Header lesen: Verbrauch, Kosten des Aufrufs, LiteLLM-Erkennung; fehlend oder Müll = undefined", () => {
  const ok = readSpend(headersOf({ "x-litellm-key-spend": "123.4567", "x-litellm-response-cost": "2.6e-06", "x-litellm-version": "1.109.1" }), 5)
  assert.deepEqual(ok, { spend: 123.4567, at: 5, callCost: 2.6e-6, litellm: true })
  assert.equal(readSpend(headersOf({}), 1), undefined)
  assert.equal(readSpend(headersOf({ "x-litellm-key-spend": "abc" }), 1), undefined)
  assert.equal(readSpend(headersOf({ "x-litellm-key-spend": "-3" }), 1), undefined)
  assert.equal(readSpend(headersOf({ "x-litellm-key-spend": "1" }), 1)!.litellm, false)
  assert.equal(dueForFetch(undefined, 100), true)
  assert.equal(dueForFetch(0, 9 * 60_000), false)
  assert.equal(dueForFetch(0, 10 * 60_000), true)
  assert.equal(dueForFetch(1000, 500), true) // Uhr zurückgestellt
})

// ── Wochenstand ────────────────────────────────────────────────────

test("Wochenstand: erster Wert je Woche bleibt; neue Woche bekommt eigenen Start", () => {
  let starts = recordSpend({}, { spend: 100, at: T(2026, 10, 30, 0, 5) }) // Mo
  starts = recordSpend(starts, { spend: 130, at: T(2026, 11, 1, 12) }) // Di: bleibt bei 100
  assert.deepEqual(starts[keyOf(T(2026, 11, 1))], { spend: 100, at: T(2026, 10, 30, 0, 5) })
  starts = recordSpend(starts, { spend: 200, at: T(2026, 11, 7, 9) }) // nächste Woche (Mo 7.12.)
  assert.equal(Object.keys(starts).length, 2)
  assert.equal(starts[keyOf(T(2026, 11, 8))]!.spend, 200)
})

test("Wochenstand: sinkender Gesamtverbrauch (Schlüssel getauscht) gilt als neuer Start", () => {
  const starts = recordSpend(recordSpend({}, { spend: 500, at: T(2026, 10, 30, 1) }), { spend: 3, at: T(2026, 11, 1, 1) })
  assert.equal(starts[keyOf(T(2026, 11, 1))]!.spend, 3)
})

test("Wochenstand: höchstens 12 Wochen, älteste fallen weg", () => {
  let starts = {}
  for (let w = 0; w < 15; w++) starts = recordSpend(starts, { spend: w, at: T(2026, 0, 5 + 7 * w, 9) })
  assert.equal(Object.keys(starts).length, MAX_WEEKS)
  const keys = Object.keys(starts).sort()
  assert.equal((starts as Record<string, { spend: number }>)[keys[0]!]!.spend, 3)
  assert.deepEqual(Object.keys(limitWeeks({ "2026-KW01": { spend: 1, at: 1 } })), ["2026-KW01"])
})

test("Gespeicherter Stand ist tolerant: Müll, falsche Typen, negative Werte werden verworfen", () => {
  assert.deepEqual(normalizeStarts(undefined), {})
  assert.deepEqual(normalizeStarts("x"), {})
  const clean = normalizeStarts({ "2026-KW49": { spend: 5, at: 1 }, "kaputt": { spend: 1, at: 1 }, "2026-KW50": { spend: -1, at: 1 }, "2026-KW51": { spend: "a", at: 1 }, "2026-KW52": null })
  assert.deepEqual(Object.keys(clean), ["2026-KW49"])
})

test("Wochenverbrauch exakt: erster Messpunkt am Montag früh → jetzt − Start, nicht unvollständig", () => {
  const starts = recordSpend({}, { spend: 900, at: T(2026, 10, 30, 0, 3) })
  const real = weeklyReal(starts, { spend: 956.2, at: T(2026, 11, 2, 14, 10) })!
  assert.ok(Math.abs(real.measured - 56.2) < 1e-9)
  assert.equal(real.partial, false)
  assert.equal(real.gap, undefined)
})

test("Wochenverbrauch: Toleranz von einer Stunde nach Montag 00:00", () => {
  const at = (h: number, m: number) => recordSpend({}, { spend: 1, at: T(2026, 10, 30, h, m) })
  assert.equal(weeklyReal(at(0, 59), { spend: 2, at: T(2026, 11, 1) })!.partial, false)
  assert.equal(weeklyReal(at(1, 1), { spend: 2, at: T(2026, 11, 1) })!.partial, true)
})

test("Wochenverbrauch unvollständig: erster Messpunkt Di 14:10 → Lücke Mo 00:00 – Messpunkt, Mischung mit Schätzung", () => {
  const first = T(2026, 11, 1, 14, 10)
  const starts = recordSpend({}, { spend: 900, at: first })
  const real = weeklyReal(starts, { spend: 920, at: T(2026, 11, 2, 9) })!
  assert.equal(real.measured, 20)
  assert.equal(real.partial, true)
  assert.deepEqual(real.gap, { from: T(2026, 10, 30), to: first - 1 })
  const mixed = combineWeek(real, 999, 41.5)
  assert.deepEqual(mixed, { value: 61.5, source: "mixed", since: first })
  assert.deepEqual(combineWeek({ ...real, partial: false }, 999), { value: 20, source: "litellm", since: first })
  assert.deepEqual(combineWeek(undefined, 156.1), { value: 156.1, source: "estimate" })
})

test("Wochenverbrauch: ohne Wochenstart keine Differenz; Messung gleich Start = 0", () => {
  assert.equal(weeklyReal({}, { spend: 5, at: T(2026, 11, 1) }), undefined)
  const starts = recordSpend({}, { spend: 7, at: T(2026, 10, 30, 0, 1) })
  assert.equal(weeklyReal(starts, { spend: 7, at: T(2026, 10, 30, 0, 2) })!.measured, 0)
})

// ── Dienst (ohne Netz, ohne Dateien, ohne Schlüssel) ───────────────

function harness(over: Partial<ServiceDeps> & { respond?: (url: string, init?: RequestInit) => Response | Promise<Response> } = {}) {
  let time = T(2026, 11, 1, 14, 10)
  let stored: unknown = {}
  let picked: unknown = { provider: "", kind: "", model: "" }
  const calls: { url: string; method: string; auth?: string; body?: string }[] = []
  const deps: ServiceDeps = {
    config: () => ({ provider: { litellm: { options: { baseURL: "https://l.example/v1", apiKey: "{file:~/k}" }, models: { "glm-5.3-flash": {} } } } }),
    secret: () => "GEHEIM-123",
    fetch: (async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", auth: (init?.headers as Record<string, string> | undefined)?.Authorization, body: init?.body as string | undefined })
      if (over.respond) return over.respond(url, init)
      if (url.endsWith("/models")) return Response.json({ data: [{ id: "gpt" }, { id: "text-embedding-3-small" }] })
      return new Response("{}", { headers: { "x-litellm-key-spend": "234.56", "x-litellm-response-cost": "2e-08", "x-litellm-version": "1.109.1" } })
    }) as never,
    now: () => time,
    starts: { get: () => stored, set: (v) => (stored = v) },
    choice: { get: () => picked, set: (v) => (picked = v) },
    ...over,
  }
  delete (deps as { respond?: unknown }).respond
  return { service: createSpendService(deps), calls, advance: (ms: number) => (time += ms), stored: () => stored, picked: () => picked }
}

test("Dienst: wählt das Embedding-Modell (billigster Aufruf), liest den Header, speichert Wochenstart und Wahl", async () => {
  const h = harness()
  const reading = await h.service.read()
  assert.equal(reading.ok, true)
  if (!reading.ok) return
  assert.equal(reading.spend, 234.56)
  assert.equal(reading.model, "text-embedding-3-small")
  assert.equal(reading.callCost, 2e-8)
  assert.equal(reading.measured, 0) // erste Messung der Woche
  assert.equal(reading.partial, true) // Di 14:10 > Montag
  assert.deepEqual(h.calls.map((c) => `${c.method} ${c.url.replace("https://l.example/v1", "")}`), ["GET /models", "POST /embeddings"])
  assert.deepEqual(h.picked(), { provider: "litellm", kind: "embeddings", model: "text-embedding-3-small" })
  assert.equal(Object.keys(h.stored() as object).length, 1)
})

test("Dienst: höchstens ein Abruf alle 10 Minuten; gespeicherte Wahl spart die Modellliste", async () => {
  const h = harness()
  await h.service.read()
  const before = h.calls.length
  h.advance(9 * 60_000)
  await h.service.read()
  assert.equal(h.calls.length, before, "innerhalb von 10 min aus dem Cache")
  h.advance(2 * 60_000)
  await h.service.read()
  assert.equal(h.calls.length, before + 1, "danach genau ein Aufruf, ohne erneute Modellliste")
  assert.equal(h.calls[h.calls.length - 1]!.url.endsWith("/embeddings"), true)
  await h.service.read(true)
  assert.equal(h.calls.length, before + 2, "force ruft sofort ab")
})

test("Dienst: gleichzeitige Aufrufe teilen sich einen Abruf", async () => {
  const h = harness()
  await Promise.all([h.service.read(), h.service.read(), h.service.read()])
  assert.equal(h.calls.filter((c) => c.method === "POST").length, 1)
})

test("Dienst: Differenz im Laufe der Woche (Verbrauch steigt)", async () => {
  let spend = 900
  const h = harness({ respond: (url) => (url.endsWith("/models") ? Response.json({ data: [] }) : new Response("{}", { headers: { "x-litellm-key-spend": String(spend), "x-litellm-version": "1" } })) })
  const first = await h.service.read()
  spend = 956.2
  h.advance(11 * 60_000)
  const second = await h.service.read()
  assert.ok(first.ok && second.ok)
  if (second.ok) assert.ok(Math.abs(second.measured - 56.2) < 1e-9)
})

test("Dienst: Fehler – 403, offline, Header fehlt, keine LiteLLM-Instanz, kein Schlüssel, kein Provider; nie Schlüssel im Ergebnis", async () => {
  const run = async (over: Parameters<typeof harness>[0]) => {
    const h = harness(over)
    const result = await h.service.read()
    assert.doesNotMatch(JSON.stringify(result), /GEHEIM-123/, "kein Schlüssel im Ergebnis")
    return result
  }
  assert.deepEqual(await run({ respond: (url) => (url.endsWith("/models") ? Response.json({ data: [] }) : new Response("no", { status: 403 })) }), { ok: false, error: "unauthorized", at: T(2026, 11, 1, 14, 10) })
  assert.equal((await run({ respond: () => { throw new Error("offline GEHEIM-123") } }) as { error: string }).error, "offline")
  assert.equal((await run({ respond: (url) => (url.endsWith("/models") ? Response.json({ data: [] }) : new Response("{}")) }) as { error: string }).error, "no-header")
  assert.equal((await run({ respond: (url) => (url.endsWith("/models") ? Response.json({ data: [] }) : new Response("{}", { headers: { "x-litellm-key-spend": "5" } })) }) as { error: string }).error, "not-litellm")
  assert.equal((await run({ secret: () => undefined }) as { error: string }).error, "no-key")
  assert.equal((await run({ config: () => ({}) }) as { error: string }).error, "no-provider")
  assert.equal((await run({ config: () => undefined }) as { error: string }).error, "no-provider")
})

test("Dienst: Fehler werden nicht im Sekundentakt wiederholt (zählen als Abruf)", async () => {
  const h = harness({ respond: () => new Response("x", { status: 500 }) })
  await h.service.read()
  const n = h.calls.length
  await h.service.read()
  await h.service.read()
  assert.equal(h.calls.length, n)
})

test("Dienst: Plugin-Option wählt Provider und Modell; fremder Provider wird nicht gefragt", async () => {
  const h = harness({
    config: () => ({ provider: { a: { options: { baseURL: "https://a.example/v1", apiKey: "k" }, models: {} }, b: { options: { baseURL: "https://b.example/v1", apiKey: "k" }, models: {} } } }),
    options: { provider: "b", model: "mein-modell" },
  })
  const reading = await h.service.read()
  assert.ok(reading.ok)
  assert.ok(h.calls.every((c) => c.url.startsWith("https://b.example/v1")))
  assert.equal(JSON.parse(h.calls.find((c) => c.method === "POST")!.body!).model, "mein-modell")
})

test("Dienst: der Schlüssel geht nur im Authorization-Header an den eigenen Provider", async () => {
  const h = harness()
  await h.service.read()
  assert.ok(h.calls.every((c) => c.auth === "Bearer GEHEIM-123" && c.url.startsWith("https://l.example/v1")))
})
