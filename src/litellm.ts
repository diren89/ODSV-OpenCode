// Reine Logik für den echten Verbrauch aus LiteLLM – ohne Netz, ohne Dateizugriff, ohne Schlüssel.
// Der Abruf selbst läuft im Hauptprozess (litellm-main.ts); hier stehen nur Auflösung von Einstellungen,
// Modellauswahl, Wochenstand-Speicher und die Rechnung „Verbrauch = jetzt − Wochenstart“.
import { isoWeek, weekKey, weekStart, dayStart, type Range } from "./usage.ts"

// ── Einstellungen auflösen ─────────────────────────────────────────

/** `{file:~/pfad}` und `{env:NAME}` in einem Konfigurationswert. Klartext bleibt Klartext. */
export type SecretRef = { kind: "file"; path: string } | { kind: "env"; name: string } | { kind: "plain"; value: string }

export function parseSecret(raw: unknown): SecretRef | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined
  const value = raw.trim()
  const file = /^\{file:(.+)\}$/.exec(value)
  if (file) return { kind: "file", path: file[1]!.trim() }
  const env = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(value)
  if (env) return { kind: "env", name: env[1]! }
  return { kind: "plain", value }
}

/** `~` am Pfadanfang durch das Home-Verzeichnis ersetzen (relative Pfade bleiben relativ zur Konfiguration). */
export function expandHome(path: string, home: string): string {
  return path === "~" ? home : path.startsWith("~/") ? `${home}${path.slice(1)}` : path
}

export interface ProviderConfig {
  id: string
  baseURL: string
  apiKey?: unknown
  models: string[]
}

/** Provider einer opencode.json mit baseURL (ohne den Schlüsselwert; nur die Referenz bleibt erhalten). */
export function providersOf(config: unknown): ProviderConfig[] {
  const root = (typeof config === "object" && config !== null ? config : {}) as { provider?: Record<string, { options?: { baseURL?: unknown; apiKey?: unknown }; models?: Record<string, unknown> }> }
  return Object.entries(root.provider ?? {}).flatMap(([id, provider]) => {
    const baseURL = provider?.options?.baseURL
    if (typeof baseURL !== "string" || !/^https?:\/\//.test(baseURL)) return []
    return [{ id, baseURL: baseURL.replace(/\/+$/, ""), apiKey: provider.options?.apiKey, models: Object.keys(provider.models ?? {}) }]
  })
}

/**
 * Reihenfolge der Kandidaten: zuerst die Provider-ID `litellm` (Standard), dann alle übrigen mit baseURL.
 * Ob eine Instanz wirklich LiteLLM ist, erkennt der Abruf am Header `x-litellm-version`.
 */
export function candidateProviders(providers: readonly ProviderConfig[]): ProviderConfig[] {
  return [...providers].sort((a, b) => Number(b.id === "litellm") - Number(a.id === "litellm"))
}

// ── Modellwahl ─────────────────────────────────────────────────────

/** Mess-Ergebnis eines Probeaufrufs: Kosten laut Header `x-litellm-response-cost`. */
export interface ModelProbe {
  model: string
  cost: number
}

/** Das günstigste Modell der Messungen (Kosten > 0 gelten nur, wenn alle 0 sind: dann das erste). Ohne Messung `undefined`. */
export function cheapest(probes: readonly ModelProbe[]): string | undefined {
  const valid = probes.filter((probe) => Number.isFinite(probe.cost) && probe.cost >= 0)
  if (valid.length === 0) return undefined
  return valid.reduce((best, probe) => (probe.cost < best.cost ? probe : best)).model
}

/** Vorgabe ohne Messung: bevorzugte Namen, sonst Namen mit „flash“, „mini“, „haiku“, „small“, sonst das erste Modell. */
export function defaultModel(models: readonly string[], preferred?: string): string | undefined {
  if (preferred && models.includes(preferred)) return preferred
  const hints = ["flash", "mini", "haiku", "small", "nano", "lite"]
  return models.find((model) => hints.some((hint) => model.toLowerCase().includes(hint))) ?? models[0]
}

// ── Antwort lesen ──────────────────────────────────────────────────

export interface SpendReading {
  spend: number
  at: number
  /** Kosten des Messaufrufs selbst (Header `x-litellm-response-cost`), falls vorhanden. */
  callCost?: number
  /** Die Instanz hat sich als LiteLLM zu erkennen gegeben (`x-litellm-version`). */
  litellm: boolean
}

/** Liest `x-litellm-key-spend` aus Antwort-Headern (beliebige `get`-Quelle). Fehlt der Header oder ist er keine Zahl: `undefined`. */
export function readSpend(headers: { get(name: string): string | null }, at: number): SpendReading | undefined {
  const raw = headers.get("x-litellm-key-spend")
  const spend = raw === null ? Number.NaN : Number(raw)
  if (!Number.isFinite(spend) || spend < 0) return undefined
  const cost = Number(headers.get("x-litellm-response-cost"))
  return { spend, at, callCost: Number.isFinite(cost) ? cost : undefined, litellm: headers.get("x-litellm-version") !== null }
}

// ── Wochenstand ────────────────────────────────────────────────────

export const MAX_WEEKS = 12
/** Liegt die erste Messung der Woche höchstens so viel nach Montag 00:00, gilt die Woche als vollständig gemessen. */
export const GAP_TOLERANCE_MS = 60 * 60_000

/** Gespeicherter Stand: je ISO-Woche der erste gemessene Gesamtverbrauch und sein Zeitpunkt. */
export interface WeekStarts {
  [key: string]: { spend: number; at: number }
}

/** Macht aus beliebigen gespeicherten Daten einen gültigen Stand (nur Zahlen ≥ 0, höchstens `MAX_WEEKS` jüngste Wochen). */
export function normalizeStarts(raw: unknown): WeekStarts {
  const out: WeekStarts = {}
  if (typeof raw !== "object" || raw === null) return out
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-KW\d{2}$/.test(key) || typeof value !== "object" || value === null) continue
    const { spend, at } = value as { spend?: unknown; at?: unknown }
    if (typeof spend === "number" && Number.isFinite(spend) && spend >= 0 && typeof at === "number" && Number.isFinite(at)) out[key] = { spend, at }
  }
  return limitWeeks(out)
}

/** Behält die `max` jüngsten Wochen (Schlüssel sortieren chronologisch). */
export function limitWeeks(starts: WeekStarts, max = MAX_WEEKS): WeekStarts {
  const keys = Object.keys(starts).sort()
  return Object.fromEntries(keys.slice(-max).map((key) => [key, starts[key]!]))
}

/** Woche (ISO) zu einem Zeitpunkt. */
export const keyOf = (time: number | Date) => weekKey(isoWeek(typeof time === "number" ? new Date(time) : time))

/**
 * Trägt eine Messung ein: Der ERSTE Wert je Woche bleibt. Gibt den neuen Stand zurück (rein).
 * Sinkt der Gesamtverbrauch (Schlüssel getauscht/zurückgesetzt), gilt die neue Messung als neuer Wochenstart.
 */
export function recordSpend(starts: WeekStarts, reading: { spend: number; at: number }): WeekStarts {
  const key = keyOf(reading.at)
  const known = starts[key]
  if (known && reading.spend >= known.spend) return limitWeeks(starts)
  return limitWeeks({ ...starts, [key]: { spend: reading.spend, at: reading.at } })
}

export interface WeeklyReal {
  /** Verbrauch der Woche in USD, soweit gemessen (jetzt − Wochenstart). */
  measured: number
  /** Zeitpunkt der ersten Messung der Woche. */
  since: number
  /** Die erste Messung lag nach Montag 00:00: davor fehlt der Verbrauch (aus der Schätzung zu ergänzen). */
  partial: boolean
  /** Der Messwert vom Wochenstart bis zum ersten Messpunkt als Bereich der Schätzung (Mo 00:00 – erster Messpunkt). */
  gap?: Range
}

/** Differenz „jetzt − Wochenstart“ für die Woche von `now`. `undefined`, wenn es keinen Wochenstart gibt. */
export function weeklyReal(starts: WeekStarts, current: { spend: number; at: number }): WeeklyReal | undefined {
  const start = starts[keyOf(current.at)]
  if (!start) return undefined
  const monday = weekStart(dayStart(new Date(current.at))).getTime()
  // Eine Stunde Toleranz: Die App läuft nicht auf die Sekunde um Mitternacht; die Lücke wäre vernachlässigbar.
  const partial = start.at > monday + GAP_TOLERANCE_MS
  return {
    measured: Math.max(0, current.spend - start.spend),
    since: start.at,
    partial,
    gap: partial ? { from: monday, to: start.at - 1 } : undefined,
  }
}

export type CostSource = "litellm" | "mixed" | "estimate"

export interface WeekCost {
  /** Gesamtkosten der Woche. */
  value: number
  source: CostSource
  /** Ab diesem Zeitpunkt stammt der Wert aus LiteLLM (bei „mixed“). */
  since?: number
}

/**
 * Wochenkosten aus echter Messung und Schätzung:
 * - exakt (Messung seit Montag): LiteLLM-Wert
 * - Messung erst später: Schätzung für Mo bis erster Messpunkt (`gapEstimate`) plus Messung
 * - keine Messung: Schätzung der ganzen Woche (`estimate`)
 */
export function combineWeek(real: WeeklyReal | undefined, estimate: number, gapEstimate?: number): WeekCost {
  if (!real) return { value: estimate, source: "estimate" }
  if (!real.partial) return { value: real.measured, source: "litellm", since: real.since }
  return { value: real.measured + (gapEstimate ?? 0), source: "mixed", since: real.since }
}

/** Abruf höchstens alle `minutes` Minuten; sonst der Wert aus dem Cache. */
export function dueForFetch(last: number | undefined, now: number, minutes = 10): boolean {
  return last === undefined || now - last >= minutes * 60_000 || now < last
}

// ── Konfiguration lesen ────────────────────────────────────────────

/** Entfernt `//`- und `/* *​/`-Kommentare aus JSONC, ohne Zeichenketten anzutasten, und Kommas vor `}`/`]`. */
export function stripJsonc(text: string): string {
  let out = ""
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (inString) {
      out += c
      if (c === "\\") out += text[++i] ?? ""
      else if (c === '"') inString = false
    } else if (c === '"') {
      inString = true
      out += c
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++
      out += "\n"
    } else if (c === "/" && text[i + 1] === "*") {
      i += 2
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++
      i++
    } else out += c
  }
  return out.replace(/,(\s*[}\]])/g, "$1")
}

/** Ein Embedding-Modell der Modellliste (`/v1/models`), sonst `undefined`. Bevorzugt „small“ (billigstes). */
export function embeddingModel(ids: readonly string[]): string | undefined {
  const found = ids.filter((id) => /embed/i.test(id))
  return found.find((id) => /small|mini|lite/i.test(id)) ?? found[0]
}

/** Kurzer Fehlercode ohne Details (nie Schlüssel, nie Header). */
export type SpendError = "no-provider" | "no-key" | "offline" | "unauthorized" | "http" | "no-header" | "not-litellm"

export const errorCode = (status: number): SpendError => (status === 401 || status === 403 ? "unauthorized" : "http")
