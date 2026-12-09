// Wächter für Brain-Agenten (reine Logik, ohne OpenCode-Abhängigkeit). Prüft Schreibzugriffe vor der Ausführung.
// Nur erasable TypeScript (läuft in den Tests mit --experimental-strip-types). Dateizugriff nur über `GuardFs`.
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"

/** Standard: Der Wächter greift nur bei diesen Agenten (überschreibbar in der Konfiguration). */
export const DEFAULT_AGENTS: readonly string[] = ["brain-chat", "brain-routine"]
/** Ordner im Vault (kleingeschrieben verglichen, macOS ist nicht groß/klein-sensitiv), in die nie geschrieben wird. */
export const PROTECTED_DIRS: readonly string[] = [".obsidian", ".agents", ".claude", ".opencode", "bases", "boards"]
export const PROTECTED_FILES: readonly string[] = ["_claude.md"]
/** Eine Datei über dieser Größe (Bytes) darf nicht auf (fast) leeren Inhalt gesetzt werden. */
export const EMPTY_MIN_BYTES = 200
/** „Fast leer“: weniger Zeichen (ohne Leerraum an den Rändern) als dieser Wert. */
export const EMPTY_MAX_CHARS = 20
/** Werkzeuge, die für diese Agenten immer gesperrt sind (löschen oder legen Ordner an). */
export const BLOCKED_TOOLS: readonly string[] = ["opencode_worktree_remove", "opencode_worktree_create"]
export const LOCK_TIMEOUT_MS = 30_000

/** `clarify`: Datei für offene Fragen, relativ zum Vault (optional; ohne Angabe verweisen die Meldungen auf `_CLAUDE.md`). */
export type GuardConfig = { vaults: string[]; agents: string[]; clarify?: string }

/** Dateizugriff, austauschbar für Tests. `stat` folgt Symlinks. Fehlt der Pfad: `undefined`. */
export type GuardFs = {
  realpath(path: string): string | undefined
  stat(path: string): { kind: "file" | "dir" | "other"; size: number } | undefined
  read(path: string): string | undefined
}

export type DenyCode =
  | "OUTSIDE"
  | "NEW_DIR"
  | "NOT_A_FILE"
  | "PROTECTED"
  | "RAW_EXISTS"
  | "LOG_REWRITE"
  | "EMPTYING"
  | "DELETE"
  | "RENAME"
  | "SHELL"
  | "TOOL"
  | "INVALID"
  | "LOCK_TIMEOUT"
  | "INTERNAL"

export type Decision =
  | { action: "pass"; why: "agent" | "location" | "tool" }
  | { action: "allow"; paths: string[] }
  | { action: "deny"; code: DenyCode; message: string; path?: string }

export type ToolCall = { tool: string; input: unknown }
export type VaultRef = { lexical: string; real: string }
export type CheckContext = { vault: VaultRef; sessionDir: string; clarify?: string }

export type Verdict = Exclude<Decision, { action: "pass" }>

const deny = (code: DenyCode, message: string, path?: string): Verdict => ({ action: "deny", code, message, ...(path ? { path } : {}) })
const MAP = "Nutze die Ordnerkarte in `_CLAUDE.md`."

/** Nur ein einfacher relativer Pfad ohne `..`, Sonderzeichen für Markdown oder Zeilenumbruch zählt als Datei für offene Fragen. */
export function cleanClarify(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const text = value.trim()
  if (text === "" || text.length > 200 || isAbsolute(text) || /[`\n\r\0]/.test(text)) return undefined
  if (text.split(/[\\/]/).includes("..")) return undefined
  return text.replace(/\\/g, "/")
}

/** Satzteil „trage <was> … ein“: mit gesetzter Datei deren Pfad, sonst neutral (kein fester Pfad im Code). */
export function toClarify(clarify: string | undefined, what: string): string {
  return clarify ? `trage ${what} in \`${clarify}\` ein` : `trage ${what} dort ein, wo \`_CLAUDE.md\` offene Fragen vorsieht`
}

/** Liest die Konfiguration. Ungültig oder ohne Vault: `undefined` (Wächter aus). */
export function parseConfig(json: unknown): GuardConfig | undefined {
  if (!json || typeof json !== "object") return undefined
  const guard = (json as Record<string, unknown>).brainGuard
  if (!guard || typeof guard !== "object") return undefined
  const raw = guard as Record<string, unknown>
  if (raw.enabled === false) return undefined
  const list = (value: unknown): string[] =>
    (Array.isArray(value) ? value : typeof value === "string" ? [value] : []).filter((v): v is string => typeof v === "string" && v.trim() !== "")
  const vaults = list(raw.vaults ?? raw.vault).filter((v) => isAbsolute(v)).map((v) => resolve(v))
  if (vaults.length === 0) return undefined
  const agents = list(raw.agents)
  const clarify = cleanClarify(raw.clarifyFile)
  return { vaults, agents: agents.length ? agents : [...DEFAULT_AGENTS], ...(clarify ? { clarify } : {}) }
}

function inside(path: string, root: string): boolean {
  return path === root || path.startsWith(root.endsWith(sep) ? root : root + sep)
}

/** Der Vault, in dem die Sitzung liegt, wenn Agent und Ordner zuständig sind; sonst `undefined`. */
export function vaultOf(cfg: GuardConfig, agent: string, sessionDir: string | undefined, fs: GuardFs): VaultRef | undefined {
  if (!cfg.agents.includes(agent) || !sessionDir) return undefined
  const dirReal = fs.realpath(sessionDir) ?? resolve(sessionDir)
  for (const vault of cfg.vaults) {
    const lexical = resolve(vault)
    const real = fs.realpath(lexical) ?? lexical
    if (inside(dirReal, real) || inside(resolve(sessionDir), lexical)) return { lexical, real }
  }
  return undefined
}

/** Geschützter Bereich (Do Not Touch)? `rel` ist relativ zum Vault. */
function protectedVerdict(rel: string, clarify?: string): Verdict | undefined {
  const normal = rel.split(sep).filter((part) => part !== "" && part !== ".")
  const first = (normal[0] ?? "").toLowerCase()
  if (!PROTECTED_DIRS.includes(first) && !PROTECTED_FILES.includes(normal.join("/").toLowerCase())) return undefined
  return deny("PROTECTED", `\`${normal.join("/")}\` ist geschützt (Do Not Touch: .obsidian, .agents, .claude, .opencode, Bases, boards, _CLAUDE.md). Ändere diese Dateien nicht. Brauchst du eine Änderung dort, ${toClarify(clarify, "sie")}.`, normal.join("/"))
}

type Located = { ok: true; real: string; rel: string; first: string; exists: boolean; size: number } | { ok: false; verdict: Verdict }

/** Löst einen Zielpfad auf: im Vault, Elternordner existiert (kein neuer Ordner), kein Symlink hinaus, kein Sperrbereich. */
function locate(rawPath: unknown, ctx: CheckContext, fs: GuardFs): Located {
  if (typeof rawPath !== "string" || rawPath.trim() === "" || rawPath.includes("\0")) {
    return { ok: false, verdict: deny("INVALID", "Der Pfad fehlt oder ist ungültig. Gib einen Pfad relativ zum Vault an, z. B. `wiki/beispiel.md`.") }
  }
  const lexical = resolve(ctx.sessionDir, rawPath)
  const shown = relative(ctx.vault.lexical, lexical) || rawPath
  if (!inside(lexical, ctx.vault.lexical) && !inside(lexical, ctx.vault.real)) {
    return { ok: false, verdict: deny("OUTSIDE", "Der Pfad liegt außerhalb des Vaults. Schreibe nur in den Vault und nenne Pfade relativ zum Vault.", rawPath) }
  }
  const early = protectedVerdict(inside(lexical, ctx.vault.lexical) ? relative(ctx.vault.lexical, lexical) : relative(ctx.vault.real, lexical), ctx.clarify)
  if (early) return { ok: false, verdict: early }
  const parent = dirname(lexical)
  const parentStat = fs.stat(parent)
  if (!parentStat) {
    return { ok: false, verdict: deny("NEW_DIR", `Der Ordner existiert nicht (${shown}). Neue Ordner sind nicht erlaubt. ${MAP} Lege die Datei in einen bestehenden Ordner. Passt nichts, ${toClarify(ctx.clarify, "die Frage")}.`, shown) }
  }
  if (parentStat.kind !== "dir") {
    return { ok: false, verdict: deny("NOT_A_FILE", `Der übergeordnete Pfad ist keine Ordner (${shown}). Wähle einen bestehenden Ordner.`, shown) }
  }
  const realParent = fs.realpath(parent)
  if (!realParent || !inside(realParent, ctx.vault.real)) {
    return { ok: false, verdict: deny("OUTSIDE", "Der Ordner führt per Verknüpfung aus dem Vault hinaus. Schreibe nur in echte Ordner im Vault.", shown) }
  }
  let real = join(realParent, basename(lexical))
  const stat = fs.stat(real)
  if (stat) {
    const target = fs.realpath(real)
    if (!target || !inside(target, ctx.vault.real)) {
      return { ok: false, verdict: deny("OUTSIDE", "Die Datei ist eine Verknüpfung aus dem Vault hinaus. Schreibe nur in echte Dateien im Vault.", shown) }
    }
    real = target
    if (stat.kind !== "file") return { ok: false, verdict: deny("NOT_A_FILE", `Das Ziel ist keine Datei (${shown}). Nenne einen Dateipfad.`, shown) }
  }
  const rel = relative(ctx.vault.real, real)
  const first = (rel.split(sep)[0] ?? "").toLowerCase()
  const late = protectedVerdict(rel, ctx.clarify)
  if (late) return { ok: false, verdict: late }
  return { ok: true, real, rel, first, exists: !!stat, size: stat?.size ?? 0 }
}

/** Regeln für den Endzustand einer Datei: raw nur neu, Logs nur anhängen, nicht leeren. */
function contentRules(loc: Extract<Located, { ok: true }>, result: string, old: string | undefined, fs: GuardFs, clarify?: string): Verdict | undefined {
  if (loc.first === "raw" && loc.exists) {
    return deny("RAW_EXISTS", `\`${loc.rel}\` existiert schon. In \`raw/\` entstehen nur neue Dateien, bestehende bleiben unverändert. Lege eine neue Datei mit anderem Namen an.`, loc.rel)
  }
  const before = old ?? (loc.exists ? fs.read(loc.real) : undefined)
  if (loc.first === "logs" && loc.exists) {
    if (before === undefined || !result.startsWith(before)) {
      return deny("LOG_REWRITE", `\`${loc.rel}\` ist ein Append-only-Log. Der neue Inhalt muss mit dem alten beginnen: Hänge nur hinten eine Zeile an, ändere keine früheren Einträge.`, loc.rel)
    }
  }
  if (loc.exists && loc.size > EMPTY_MIN_BYTES && result.trim().length < EMPTY_MAX_CHARS) {
    return deny("EMPTYING", `\`${loc.rel}\` darf nicht geleert werden (${loc.size} Byte vorher). Löschen und Leeren sind nur nach Freigabe der Nutzerin erlaubt: Frage sie oder ${toClarify(clarify, "es")}.`, loc.rel)
  }
  return undefined
}

function checkWrite(path: unknown, content: unknown, ctx: CheckContext, fs: GuardFs): Verdict {
  const loc = locate(path, ctx, fs)
  if (!loc.ok) return loc.verdict
  if (typeof content !== "string") return deny("INVALID", "Der Inhalt fehlt.", loc.rel)
  return contentRules(loc, content, undefined, fs, ctx.clarify) ?? { action: "allow", paths: [loc.rel] }
}

function checkEdit(input: Record<string, unknown>, ctx: CheckContext, fs: GuardFs): Verdict {
  const loc = locate(input.path, ctx, fs)
  if (!loc.ok) return loc.verdict
  const oldString = input.oldString
  const newString = input.newString
  if (typeof oldString !== "string" || typeof newString !== "string") return deny("INVALID", "oldString oder newString fehlt.", loc.rel)
  // Leeres oldString kann eine Datei ersetzen oder neu anlegen: wie write prüfen.
  if (oldString === "") return contentRules(loc, newString, undefined, fs, ctx.clarify) ?? { action: "allow", paths: [loc.rel] }
  if (!loc.exists) return { action: "allow", paths: [loc.rel] } // das Werkzeug meldet „Datei fehlt“
  if (loc.first === "raw") return contentRules(loc, newString, undefined, fs, ctx.clarify) ?? { action: "allow", paths: [loc.rel] }
  const old = fs.read(loc.real)
  if (old === undefined) return deny("INTERNAL", `\`${loc.rel}\` ist nicht lesbar. Der Wächter lehnt sicherheitshalber ab.`, loc.rel)
  const first = old.indexOf(oldString)
  const strict = loc.first === "logs" || loc.first === "raw"
  if (first === -1) {
    // Das Werkzeug kann unscharf suchen. In geschützten Bereichen nur exakte Treffer zulassen.
    return strict ? deny("LOG_REWRITE", `Der Text in oldString kommt in \`${loc.rel}\` nicht exakt vor. Lies die Datei und nutze den exakten Text (letzte Zeile) als oldString.`, loc.rel) : { action: "allow", paths: [loc.rel] }
  }
  const replaceAll = input.replaceAll === true
  if (!replaceAll && old.indexOf(oldString, first + 1) !== -1) {
    return strict ? deny("LOG_REWRITE", `oldString ist in \`${loc.rel}\` nicht eindeutig. Nimm mehr Text (z. B. die ganze letzte Zeile).`, loc.rel) : { action: "allow", paths: [loc.rel] }
  }
  const result = replaceAll ? old.split(oldString).join(newString) : old.slice(0, first) + newString + old.slice(first + oldString.length)
  return contentRules(loc, result, old, fs, ctx.clarify) ?? { action: "allow", paths: [loc.rel] }
}

type PatchOp = { kind: "add" | "update" | "delete" | "move"; path: string; content?: string }

/** Zerlegt einen `patch`-Text in Operationen (Add, Update, Delete, Move). */
export function parsePatch(text: string): PatchOp[] {
  const ops: PatchOp[] = []
  let current: PatchOp | undefined
  for (const line of text.split("\n")) {
    const header = /^\*\*\* (Add File|Delete File|Update File|Move to): (.+?)\s*$/.exec(line)
    if (header) {
      const kind = header[1] === "Add File" ? "add" : header[1] === "Delete File" ? "delete" : header[1] === "Update File" ? "update" : "move"
      current = { kind, path: header[2]!, ...(kind === "add" ? { content: "" } : {}) }
      ops.push(current)
      continue
    }
    if (line.startsWith("*** ")) {
      current = undefined
      continue
    }
    if (current?.kind === "add" && line.startsWith("+")) current.content = (current.content ? current.content + "\n" : "") + line.slice(1)
  }
  return ops
}

function checkPatch(input: Record<string, unknown>, ctx: CheckContext, fs: GuardFs): Verdict {
  if (typeof input.patchText !== "string") return deny("INVALID", "patchText fehlt.")
  const ops = parsePatch(input.patchText)
  if (ops.length === 0) return deny("INVALID", "Der Patch enthält keine Datei-Operation.")
  const paths: string[] = []
  for (const op of ops) {
    if (op.kind === "delete") return deny("DELETE", `Löschen ist nicht erlaubt (${op.path}). Frage die Nutzerin oder ${toClarify(ctx.clarify, "es")}.`, op.path)
    if (op.kind === "move") return deny("RENAME", `Umbenennen und Verschieben ist nicht erlaubt (${op.path}). Frage die Nutzerin oder ${toClarify(ctx.clarify, "es")}.`, op.path)
    if (op.kind === "add") {
      const verdict = checkWrite(op.path, op.content ?? "", ctx, fs)
      if (verdict.action === "deny") return verdict
      paths.push(...verdict.paths)
      continue
    }
    const loc = locate(op.path, ctx, fs)
    if (!loc.ok) return loc.verdict
    if (loc.first === "raw" || loc.first === "logs") {
      return deny("LOG_REWRITE", `Ändere \`${loc.rel}\` nicht per patch. Hänge an Logs mit dem Werkzeug edit nur hinten an; in \`raw/\` entstehen nur neue Dateien.`, loc.rel)
    }
    paths.push(loc.rel)
  }
  return { action: "allow", paths }
}

const SHELL_OK = /^python3 \.agents\/brain_tools\.py(?: [^;&|<>`$()\n\r\\]*)?$/

function checkShell(input: Record<string, unknown>, ctx: CheckContext, fs: GuardFs): Verdict {
  const command = typeof input.command === "string" ? input.command.trim() : ""
  if (!SHELL_OK.test(command)) {
    return deny("SHELL", "Shell ist gesperrt, außer genau `python3 .agents/brain_tools.py <Befehl>` ohne Verkettung, Umleitung oder Unterbefehl. Nutze sonst die Werkzeuge read, edit und write.")
  }
  if (typeof input.workdir === "string" && input.workdir !== "") {
    const dir = resolve(ctx.sessionDir, input.workdir)
    const real = fs.realpath(dir) ?? dir
    if (!inside(real, ctx.vault.real) && !inside(dir, ctx.vault.lexical)) return deny("SHELL", "Das Arbeitsverzeichnis liegt außerhalb des Vaults. Lass `workdir` weg.")
    if (resolve(real) !== resolve(ctx.vault.real) && resolve(dir) !== resolve(ctx.vault.lexical)) return deny("SHELL", "`brain_tools.py` läuft nur im Vault-Ordner. Lass `workdir` weg.")
  }
  return { action: "allow", paths: [] }
}

/** Entscheidet über einen Werkzeugaufruf eines zuständigen Agenten im Vault. */
export function checkCall(call: ToolCall, ctx: CheckContext, fs: GuardFs): Decision {
  const input = (call.input && typeof call.input === "object" ? call.input : {}) as Record<string, unknown>
  if (BLOCKED_TOOLS.includes(call.tool)) return deny("TOOL", `Das Werkzeug ${call.tool} ist für diesen Agenten gesperrt.`)
  switch (call.tool) {
    case "write":
      return checkWrite(input.path ?? input.filePath, input.content, ctx, fs)
    case "edit":
      return checkEdit({ ...input, path: input.path ?? input.filePath }, ctx, fs)
    case "patch":
    case "apply_patch":
      return checkPatch(input, ctx, fs)
    case "shell":
      return checkShell(input, ctx, fs)
    default:
      return { action: "pass", why: "tool" }
  }
}

/** Schlüssel für die Schreib-Warteschlange (Zielpfad, kleingeschrieben; sortiert, damit keine Ketten-Sperre entsteht). */
export function lockKeys(call: ToolCall, sessionDir: string): string[] {
  const input = (call.input && typeof call.input === "object" ? call.input : {}) as Record<string, unknown>
  const key = (path: unknown) => (typeof path === "string" && path !== "" ? [resolve(sessionDir, path).toLowerCase()] : [])
  if (call.tool === "write" || call.tool === "edit") return key(input.path ?? input.filePath)
  if ((call.tool === "patch" || call.tool === "apply_patch") && typeof input.patchText === "string") {
    return [...new Set(parsePatch(input.patchText).flatMap((op) => key(op.path)))].sort()
  }
  return []
}

export class LockTimeoutError extends Error {
  constructor(key: string) {
    super(`Die Datei wird gerade von einem anderen Schreibzugriff genutzt (${key}). Warte kurz und versuche es erneut.`)
    this.name = "LockTimeoutError"
  }
}

/** Schreib-Warteschlange je Schlüssel: Ein zweiter Zugriff wartet, bis der erste freigibt (oder das Zeitlimit abläuft). */
export class WriteQueue {
  private readonly tails = new Map<string, Promise<void>>()

  /** Wartet bis zu `timeoutMs`. Wirft `LockTimeoutError`. Die Sperre löst sich spätestens nach `holdMs` selbst (Sicherung gegen vergessene Freigabe). */
  async acquire(key: string, timeoutMs: number = LOCK_TIMEOUT_MS, holdMs: number = timeoutMs * 2): Promise<() => void> {
    const previous = this.tails.get(key)
    let done!: () => void
    const mine = new Promise<void>((resolveFn) => {
      done = resolveFn
    })
    this.tails.set(key, mine)
    let released = false
    let holdTimer: ReturnType<typeof setTimeout> | undefined
    const release = () => {
      if (released) return
      released = true
      if (holdTimer) clearTimeout(holdTimer)
      if (this.tails.get(key) === mine) this.tails.delete(key)
      done()
    }
    if (previous) {
      let waitTimer: ReturnType<typeof setTimeout> | undefined
      const timedOut = await Promise.race([
        previous.then(() => false),
        new Promise<boolean>((resolveFn) => {
          waitTimer = setTimeout(() => resolveFn(true), timeoutMs)
          waitTimer.unref?.()
        }),
      ])
      if (waitTimer) clearTimeout(waitTimer)
      if (timedOut) {
        release()
        throw new LockTimeoutError(key)
      }
    }
    holdTimer = setTimeout(release, holdMs)
    holdTimer.unref?.()
    return release
  }
}
