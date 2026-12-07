// Hauptprozess: löst Pfade per realpath auf (Symlink-Aliase von Projekten). Nur hier gibt es `node:fs`.
import { realpathSync } from "node:fs"
import type { Plugin } from "@opencode/plugin/gui"
import { Paths } from "./paths-contract.ts"

const MAX_PATHS = 500

export function resolvePaths(paths: readonly string[], real: (path: string) => string = realpathSync): Record<string, string> {
  const out: Record<string, string> = {}
  for (const path of paths.slice(0, MAX_PATHS)) {
    if (typeof path !== "string" || !path.startsWith("/") || path.length > 4096) continue
    try {
      const resolved = real(path)
      if (resolved !== path) out[path] = resolved
    } catch {
      // Pfad existiert nicht (mehr): bleibt, wie er ist.
    }
  }
  return out
}

export function setupPaths(ctx: Parameters<NonNullable<Plugin.MainSetup>>[0]): void {
  ctx.provide(Paths, { resolve: (paths) => resolvePaths(paths) })
}
