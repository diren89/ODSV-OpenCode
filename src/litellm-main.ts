// Hauptprozess: liest die Konfiguration (Pfad aus der OpenCode-Konfiguration), ruft LiteLLM ab, speichert den Wochenstand.
// Nur hier gibt es Dateizugriff und den Schlüssel. Das Fenster bekommt Zahlen (litellm-contract.ts).
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { Schema } from "effect"
import type { Plugin } from "@opencode/plugin/gui"
import { emptyReading, LitellmSpend, type SpendReading } from "./litellm-contract.ts"
import { createSpendService, type Reading } from "./litellm-service.ts"
import { expandHome, stripJsonc, type SecretRef } from "./litellm.ts"

const Starts = Schema.Record(Schema.String, Schema.Struct({ spend: Schema.Number, at: Schema.Number }))
const Choice = Schema.Struct({ provider: Schema.String, kind: Schema.String, model: Schema.String })

/** Konfigurationsdatei: `OPENCODE_CONFIG`, sonst ~/.config/opencode/opencode.json(c). */
function configPath(): string | undefined {
  const candidates = [process.env.OPENCODE_CONFIG, join(homedir(), ".config/opencode/opencode.json"), join(homedir(), ".config/opencode/opencode.jsonc")]
  return candidates.find((path): path is string => !!path && existsSync(path))
}

function readConfig(): unknown {
  try {
    const path = configPath()
    return path ? JSON.parse(stripJsonc(readFileSync(path, "utf8"))) : undefined
  } catch {
    return undefined
  }
}

function resolveSecret(ref: SecretRef): string | undefined {
  try {
    if (ref.kind === "plain") return ref.value
    if (ref.kind === "env") return process.env[ref.name]?.trim() || undefined
    return readFileSync(expandHome(ref.path, homedir()), "utf8").trim() || undefined
  } catch {
    return undefined
  }
}

const toWire = (reading: Reading): SpendReading =>
  reading.ok
    ? { ...emptyReading(), ok: true, spend: reading.spend, at: reading.at, measured: reading.measured, since: reading.since, partial: reading.partial, gapFrom: reading.gapFrom, gapTo: reading.gapTo, provider: reading.provider, model: reading.model, callCost: reading.callCost }
    : { ...emptyReading(), ok: false, error: reading.error, at: reading.at }

export function setupMain(ctx: Parameters<NonNullable<Plugin.MainSetup>>[0]): void {
  const starts = ctx.storage.store("litellm.weekStarts", { schema: Starts, initial: {} })
  const choice = ctx.storage.store("litellm.choice", { schema: Choice, initial: { provider: "", kind: "", model: "" } })
  const options = ctx.options as { litellmProvider?: unknown; litellmModel?: unknown }
  const service = createSpendService({
    config: readConfig,
    secret: resolveSecret,
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
    starts: { get: () => starts.value, set: (value) => starts.set(value) },
    choice: { get: () => choice.value, set: (value) => choice.set(value) },
    options: { provider: typeof options.litellmProvider === "string" ? options.litellmProvider : undefined, model: typeof options.litellmModel === "string" ? options.litellmModel : undefined },
  })
  ctx.provide(LitellmSpend, {
    spend: async () => toWire(await service.read()),
    refresh: async () => toWire(await service.read(true)),
  })
}
