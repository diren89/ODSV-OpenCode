// Abrufdienst für den LiteLLM-Verbrauch. Läuft im Hauptprozess; alle Abhängigkeiten sind injiziert, damit er ohne Netz,
// Dateisystem und Schlüssel testbar ist. Der Schlüssel lebt nur in einer lokalen Variablen dieser Funktion: er wird nie
// zurückgegeben, geloggt oder gespeichert. Ergebnisse tragen nur Zahlen und kurze Fehlercodes.
import {
  candidateProviders,
  defaultModel,
  dueForFetch,
  embeddingModel,
  errorCode,
  normalizeStarts,
  parseSecret,
  providersOf,
  readSpend,
  recordSpend,
  weeklyReal,
  type ProviderConfig,
  type SecretRef,
  type SpendError,
  type WeekStarts,
} from "./litellm.ts"

export interface Choice {
  provider: string
  /** `embeddings` (billigster Aufruf) oder `chat`. */
  kind: "embeddings" | "chat"
  model: string
}

export interface ServiceDeps {
  /** Geparste opencode.json (JSONC schon bereinigt); `undefined`, wenn nicht lesbar. */
  config(): unknown
  /** Löst eine Schlüsselreferenz auf (Datei, Umgebung, Klartext). Gibt nie etwas aus. */
  secret(ref: SecretRef): string | undefined
  fetch: typeof fetch
  now(): number
  starts: { get(): unknown; set(value: WeekStarts): void }
  choice: { get(): unknown; set(value: Choice): void }
  /** Optionale Vorgaben aus den Plugin-Optionen. */
  options?: { provider?: string; model?: string }
  minutes?: number
}

export type Reading =
  | { ok: true; spend: number; at: number; measured: number; since: number; partial: boolean; gapFrom: number; gapTo: number; provider: string; model: string; callCost: number }
  | { ok: false; error: SpendError; at: number }

const TIMEOUT_MS = 15_000

export function createSpendService(deps: ServiceDeps) {
  let last: Reading | undefined
  let lastAt: number | undefined
  let running: Promise<Reading> | undefined

  const asChoice = (raw: unknown): Choice | undefined => {
    const value = raw as Partial<Choice> | null
    return value && typeof value.provider === "string" && typeof value.model === "string" && (value.kind === "embeddings" || value.kind === "chat") && value.provider && value.model
      ? { provider: value.provider, kind: value.kind, model: value.model }
      : undefined
  }

  /** Ein Aufruf bei einem Provider: liefert den Header-Stand oder einen Fehlercode. */
  async function call(provider: ProviderConfig, key: string): Promise<{ spend: number; callCost?: number; choice: Choice } | { error: SpendError }> {
    const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }
    const post = (path: string, body: unknown) => deps.fetch(`${provider.baseURL}${path}`, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) })
    let choice = asChoice(deps.choice.get())
    if (!choice || choice.provider !== provider.id) {
      choice = undefined
      const preferred = deps.options?.provider === provider.id ? deps.options.model : undefined
      if (preferred) choice = { provider: provider.id, kind: "chat", model: preferred }
      else {
        // Die Modellliste kostet nichts und liefert keinen Verbrauchs-Header.
        const ids = await deps
          .fetch(`${provider.baseURL}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) })
          .then((res) => (res.ok ? res.json() : undefined))
          .then((body) => ((body as { data?: { id?: string }[] } | undefined)?.data ?? []).flatMap((item) => (typeof item.id === "string" ? [item.id] : [])))
          .catch(() => [] as string[])
        const embed = embeddingModel(ids)
        const chat = defaultModel(provider.models.length ? provider.models : ids)
        choice = embed ? { provider: provider.id, kind: "embeddings", model: embed } : chat ? { provider: provider.id, kind: "chat", model: chat } : undefined
      }
    }
    if (!choice) return { error: "no-provider" }
    let response: Response
    try {
      response = choice.kind === "embeddings" ? await post("/embeddings", { model: choice.model, input: "a" }) : await post("/chat/completions", { model: choice.model, max_tokens: 1, messages: [{ role: "user", content: "hi" }] })
    } catch {
      return { error: "offline" }
    }
    if (!response.ok) {
      // Ein gemerktes Embedding-Modell, das nicht mehr antwortet, wird beim nächsten Mal neu gewählt.
      return { error: errorCode(response.status) }
    }
    const reading = readSpend(response.headers, deps.now())
    if (!reading) return { error: "no-header" }
    if (!reading.litellm) return { error: "not-litellm" }
    return { spend: reading.spend, callCost: reading.callCost, choice }
  }

  async function measure(): Promise<Reading> {
    const at = deps.now()
    const providers = candidateProviders(providersOf(deps.config()))
    const wanted = deps.options?.provider
    const list = wanted ? providers.filter((p) => p.id === wanted) : providers
    if (list.length === 0) return { ok: false, error: "no-provider", at }
    let failure: SpendError = "no-provider"
    for (const provider of list) {
      const ref = parseSecret(provider.apiKey)
      const key = ref ? deps.secret(ref) : undefined
      if (!key) {
        failure = failure === "no-provider" ? "no-key" : failure
        continue
      }
      const result = await call(provider, key)
      if ("error" in result) {
        failure = result.error === "not-litellm" && failure !== "no-provider" && failure !== "no-key" ? failure : result.error
        continue
      }
      deps.choice.set(result.choice)
      const starts = recordSpend(normalizeStarts(deps.starts.get()), { spend: result.spend, at })
      deps.starts.set(starts)
      const real = weeklyReal(starts, { spend: result.spend, at })!
      return {
        ok: true,
        spend: result.spend,
        at,
        measured: real.measured,
        since: real.since,
        partial: real.partial,
        gapFrom: real.gap?.from ?? 0,
        gapTo: real.gap?.to ?? 0,
        provider: provider.id,
        model: result.choice.model,
        callCost: result.callCost ?? 0,
      }
    }
    return { ok: false, error: failure, at }
  }

  /** Letzter Stand; ruft höchstens alle `minutes` (Standard 10) neu ab. Gleichzeitige Aufrufe teilen sich einen Abruf. */
  async function read(force = false): Promise<Reading> {
    const now = deps.now()
    if (!force && last && !dueForFetch(lastAt, now, deps.minutes ?? 10)) return last
    // Fehler dürfen nicht im Sekundentakt wiederholt werden: auch sie zählen als Abruf.
    running ??= measure().then(
      (reading) => {
        last = reading
        lastAt = deps.now()
        running = undefined
        return reading
      },
      () => {
        running = undefined
        last = { ok: false, error: "offline", at: deps.now() }
        lastAt = deps.now()
        return last
      },
    )
    return running
  }

  return { read, last: () => last }
}
