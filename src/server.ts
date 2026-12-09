// Server-Teil von ODSV-OpenCode: der Brain-Wächter. Die ID MUSS `uebersicht` bleiben (daran hängen die GUI-Stores).
// Bewusst ohne Laufzeit-Importe aus @opencode/plugin: Schlägt der Server-Teil beim Laden fehl, hat das Plugin auch keine GUI.
import type { Plugin } from "@opencode/plugin"
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { createGuard, type LogLine } from "./brain-guard-hook.ts"
import { parseConfig, type GuardConfig, type GuardFs } from "./brain-guard.ts"
import { stripJsonc } from "./litellm.ts"
import { configFile } from "./brain-config.ts"

const MAX_READ = 20 * 1024 * 1024
const LOG_MAX = 1024 * 1024
const SESSION_TTL_MS = 30_000

// Konfigurationsdatei (Pfad und Format): brain-config.ts. Fehlt sie: Wächter aus.
export { configFile }

export function logFile(): string {
  return process.env.ODSV_OPENCODE_GUARD_LOG || join(homedir(), ".local/share/opencode-odsv/brain-guard.log")
}

export const realFs: GuardFs = {
  realpath(path) {
    try {
      return realpathSync(path)
    } catch {
      return undefined
    }
  },
  stat(path) {
    try {
      const info = statSync(path)
      return { kind: info.isFile() ? "file" : info.isDirectory() ? "dir" : "other", size: info.size }
    } catch {
      return undefined
    }
  },
  read(path) {
    try {
      if (statSync(path).size > MAX_READ) return undefined
      return readFileSync(path, "utf8")
    } catch {
      return undefined
    }
  },
}

/** Liest die Konfiguration bei jedem Aufruf neu, wenn sich die Datei geändert hat (kein Neustart zum Ein- oder Ausschalten). */
export function configReader(path: string, optionsFallback?: unknown): () => GuardConfig | undefined {
  let stamp = -1
  let cached: GuardConfig | undefined
  return () => {
    try {
      if (!existsSync(path)) {
        stamp = -1
        return (cached = parseConfig(optionsFallback ? { brainGuard: optionsFallback } : undefined))
      }
      const mtime = statSync(path).mtimeMs
      if (mtime !== stamp) {
        stamp = mtime
        cached = parseConfig(JSON.parse(stripJsonc(readFileSync(path, "utf8"))))
      }
      return cached
    } catch {
      return (cached = undefined)
    }
  }
}

function logWriter(path: string): (line: LogLine) => void {
  return (line) => {
    try {
      mkdirSync(dirname(path), { recursive: true })
      try {
        if (statSync(path).size > LOG_MAX) renameSync(path, path + ".1")
      } catch {
        // noch keine Datei
      }
      appendFileSync(path, JSON.stringify(line) + "\n")
    } catch {
      // Ein Logfehler darf nie einen Werkzeugaufruf blockieren.
    }
  }
}

export default {
  id: "uebersicht",
  async setup(ctx) {
    const guard = createGuard({
      fs: realFs,
      config: configReader(configFile(), (ctx.options as Record<string, unknown> | undefined)?.brainGuard),
      log: logWriter(logFile()),
      sessionDir: (() => {
        const cache = new Map<string, { dir: string | undefined; at: number }>()
        return async (sessionID: string) => {
          const hit = cache.get(sessionID)
          if (hit && Date.now() - hit.at < SESSION_TTL_MS) return hit.dir
          const info = (await ctx.session.get({ sessionID })) as { data?: { location?: { directory?: string } }; location?: { directory?: string } }
          const dir = (info.data ?? info).location?.directory
          cache.set(sessionID, { dir, at: Date.now() })
          return dir
        }
      })(),
    })
    const before = await ctx.tool.hook("execute.before", (event) => guard.before({ tool: event.tool, input: event.input, sessionID: event.sessionID, agent: event.agent, id: event.id }))
    const after = await ctx.tool.hook("execute.after", (event) => guard.after({ id: event.id }))
    return () => {
      void before.dispose()
      void after.dispose()
    }
  },
} satisfies Plugin.Plugin
