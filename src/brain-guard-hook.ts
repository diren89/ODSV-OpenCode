// Verdrahtung des Wächters: Konfiguration, Sitzungsordner, Warteschlange, Log. Alles über `GuardDeps` austauschbar (Tests).
import { relative, resolve } from "node:path"
import { checkCall, lockKeys, LOCK_TIMEOUT_MS, LockTimeoutError, toClarify, vaultOf, WriteQueue, type GuardConfig, type GuardFs } from "./brain-guard.ts"

export type BeforeEvent = { tool: string; input: unknown; sessionID: string; agent: string; id: string }
export type AfterEvent = { id: string }
export type LogLine = { t: string; session: string; agent: string; tool: string; paths: string[]; decision: "allow" | "deny"; code?: string }

export type GuardDeps = {
  fs: GuardFs
  config(): GuardConfig | undefined
  sessionDir(sessionID: string): Promise<string | undefined>
  log(line: LogLine): void
  now?: () => number
  lockTimeoutMs?: number
}

const WRITE_TOOLS = new Set(["write", "edit", "patch", "apply_patch"])
const internalMessage = (clarify?: string) =>
  `Der Wächter konnte den Zugriff nicht prüfen und lehnt ihn sicherheitshalber ab. Versuche es erneut oder ${toClarify(clarify, "es")}.`

export function createGuard(deps: GuardDeps) {
  const queue = new WriteQueue()
  const held = new Map<string, Array<() => void>>()
  const timeout = deps.lockTimeoutMs ?? LOCK_TIMEOUT_MS
  const stamp = () => new Date((deps.now ?? Date.now)()).toISOString()

  const release = (id: string) => {
    for (const fn of held.get(id) ?? []) fn()
    held.delete(id)
  }

  /** Vor dem Werkzeug. Wirft bei Ablehnung. Nicht zuständige Agenten, Ordner und Werkzeuge: kein Eingriff, kein Log. */
  async function before(event: BeforeEvent): Promise<void> {
    const cfg = deps.config()
    if (!cfg || !cfg.agents.includes(event.agent)) return
    const dir = await deps.sessionDir(event.sessionID)
    const vault = vaultOf(cfg, event.agent, dir, deps.fs)
    if (!vault || !dir) return

    const call = { tool: event.tool, input: event.input }
    const shown = (paths: string[]) => paths.map((p) => relative(vault.lexical, resolve(dir, p)) || p)
    const record = (decision: "allow" | "deny", paths: string[], code?: string) =>
      deps.log({ t: stamp(), session: event.sessionID, agent: event.agent, tool: event.tool, paths, decision, ...(code ? { code } : {}) })

    // 1. Warteschlange: erst anstellen, dann prüfen (der Dateistand kann sich beim Warten ändern).
    const mine: Array<() => void> = []
    const drop = () => mine.splice(0).forEach((fn) => fn())
    if (WRITE_TOOLS.has(event.tool)) {
      for (const key of lockKeys(call, dir)) {
        try {
          mine.push(await queue.acquire(key, timeout))
        } catch (error) {
          drop()
          record("deny", shown([key]), "LOCK_TIMEOUT")
          throw error instanceof LockTimeoutError ? error : new Error(internalMessage(cfg.clarify))
        }
      }
    }

    // 2. Regeln prüfen. Ein unerwarteter Fehler lehnt sicherheitshalber ab.
    let decision: ReturnType<typeof checkCall>
    try {
      decision = checkCall(call, { vault, sessionDir: dir, ...(cfg.clarify ? { clarify: cfg.clarify } : {}) }, deps.fs)
    } catch {
      drop()
      record("deny", [], "INTERNAL")
      throw new Error(internalMessage(cfg.clarify))
    }
    if (decision.action === "deny") {
      drop()
      record("deny", decision.path ? [decision.path] : [], decision.code)
      throw new Error(decision.message)
    }
    if (decision.action === "pass") return drop()
    if (mine.length) held.set(event.id, mine)
    record("allow", decision.paths)
  }

  /** Nach dem Werkzeug (auch bei Fehler): Warteschlange freigeben. */
  function after(event: AfterEvent): void {
    release(event.id)
  }

  return { before, after, pending: () => held.size }
}
