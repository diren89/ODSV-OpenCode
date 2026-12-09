// Hauptprozess: liest und schreibt die Brain-Konfigurationsdatei (nur hier gibt es `node:fs`).
import type { Plugin } from "@opencode/plugin/gui"
import { readSettings, saveGuardOnly, saveSettings, type SaveResult } from "./brain-config.ts"
import { BrainConfig, type BrainSaveWire } from "./brain-contract.ts"

const wire = (result: SaveResult): BrainSaveWire => (result.ok ? { ok: true, error: "" } : { ok: false, error: result.error })

export function setupBrain(ctx: Parameters<NonNullable<Plugin.MainSetup>>[0]): void {
  ctx.provide(BrainConfig, {
    read: async () => readSettings(),
    save: async (input) => wire(saveSettings(input.vault, input.guard, undefined, undefined, { clarifyFile: input.clarifyFile, routinePrefixes: [...input.routinePrefixes] })),
    setGuard: async (guard) => wire(saveGuardOnly(guard)),
  })
}
