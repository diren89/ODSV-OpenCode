// Konfigurationsdatei des Brain-Wächters und des Brain-Blocks. EINE Quelle für den Vault-Pfad: der Server-Teil (server.ts) liest sie,
// die Oberfläche liest und schreibt sie über den Hauptprozess (brain-main.ts). Der Pfad steht nie im Code (L-075).
// Nur Node (fs, os, path); keine Abhängigkeit zu OpenCode.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { stripJsonc } from "./litellm.ts"
import { cleanClarify } from "./brain-guard.ts"

/** Konfigurationsdatei: `ODSV_OPENCODE_CONFIG`, sonst ~/.config/opencode/odsv-opencode.json. */
export function configFile(): string {
  return process.env.ODSV_OPENCODE_CONFIG || join(homedir(), ".config/opencode/odsv-opencode.json")
}

export type BrainSettings = {
  /** Vault-Pfad aus der Datei; leer, wenn nicht gesetzt. */
  vault: string
  /** Wächter an (Standard: an, sobald ein Vault gesetzt ist). */
  guard: boolean
  /** Es gibt einen gültigen Vault-Pfad in der Datei. */
  configured: boolean
  /** Datei für offene Fragen (relativ zum Vault); leer = nicht gesetzt. */
  clarifyFile: string
  /** Namenspräfixe der Routinen (Automationen); Standard `["Brain:"]`. */
  routinePrefixes: string[]
}

export const DEFAULT_ROUTINE_PREFIXES: readonly string[] = ["Brain:"]

/** Gültige Präfixe: nicht leere Strings, höchstens 20 und je 60 Zeichen; sonst der Standard. */
export function cleanPrefixes(value: unknown): string[] {
  const list = (Array.isArray(value) ? value : []).filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter((v) => v !== "" && v.length <= 60)
  return list.length > 0 ? [...new Set(list)].slice(0, 20) : [...DEFAULT_ROUTINE_PREFIXES]
}

export type SaveResult = { ok: true } | { ok: false; error: "EMPTY" | "NOT_ABSOLUTE" | "NOT_FOUND" | "NOT_A_DIR" | "NO_CLAUDE_MD" | "WRITE" }

export type ConfigFs = {
  exists(path: string): boolean
  isDir(path: string): boolean
  read(path: string): string | undefined
  write(path: string, text: string): void
}

export const realConfigFs: ConfigFs = {
  exists: (path) => existsSync(path),
  isDir: (path) => {
    try {
      return statSync(path).isDirectory()
    } catch {
      return false
    }
  },
  read: (path) => {
    try {
      return readFileSync(path, "utf8")
    } catch {
      return undefined
    }
  },
  write: (path, text) => {
    mkdirSync(dirname(path), { recursive: true })
    const tmp = `${path}.${process.pid}.tmp`
    writeFileSync(tmp, text, { mode: 0o600 })
    renameSync(tmp, path)
  },
}

function parseFile(text: string | undefined): Record<string, unknown> {
  if (text === undefined) return {}
  try {
    const value = JSON.parse(stripJsonc(text)) as unknown
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Liest die Einstellungen. Kaputte oder fehlende Datei: nicht konfiguriert. */
export function readSettings(path: string = configFile(), fs: ConfigFs = realConfigFs): BrainSettings {
  const guard = parseFile(fs.read(path)).brainGuard
  const raw = guard && typeof guard === "object" ? (guard as Record<string, unknown>) : {}
  const first = Array.isArray(raw.vaults) ? raw.vaults[0] : (raw.vault ?? raw.vaults)
  const vault = typeof first === "string" && isAbsolute(first) ? resolve(first) : ""
  return { vault, guard: raw.enabled !== false, configured: vault !== "", clarifyFile: cleanClarify(raw.clarifyFile) ?? "", routinePrefixes: cleanPrefixes(raw.routinePrefixes) }
}

/** Prüft einen Vault-Pfad: absolut, existiert, ist ein Ordner und enthält `_CLAUDE.md`. */
export function checkVault(path: string, fs: ConfigFs = realConfigFs): SaveResult {
  const trimmed = path.trim()
  if (trimmed === "") return { ok: false, error: "EMPTY" }
  if (!isAbsolute(trimmed)) return { ok: false, error: "NOT_ABSOLUTE" }
  const vault = resolve(trimmed)
  if (!fs.exists(vault)) return { ok: false, error: "NOT_FOUND" }
  if (!fs.isDir(vault)) return { ok: false, error: "NOT_A_DIR" }
  if (!fs.exists(join(vault, "_CLAUDE.md"))) return { ok: false, error: "NO_CLAUDE_MD" }
  return { ok: true }
}

/** Neuer Dateiinhalt: Vault und Schalter setzen, alle anderen Schlüssel der Datei bleiben erhalten. Rein. */
export type Extras = { clarifyFile?: string; routinePrefixes?: string[] }

export function mergeSettings(existing: Record<string, unknown>, vault: string, guard: boolean, extras: Extras = {}): Record<string, unknown> {
  const old = existing.brainGuard && typeof existing.brainGuard === "object" ? (existing.brainGuard as Record<string, unknown>) : {}
  const { vault: _v, vaults: _vs, enabled: _e, ...rest } = old
  const next: Record<string, unknown> = { ...rest, vault: resolve(vault), enabled: guard }
  // Zusatzfelder: nur ändern, wenn angegeben; leer = Feld entfernen (Standard gilt).
  if (extras.clarifyFile !== undefined) {
    const clean = cleanClarify(extras.clarifyFile)
    if (clean) next.clarifyFile = clean
    else delete next.clarifyFile
  }
  if (extras.routinePrefixes !== undefined) {
    const clean = extras.routinePrefixes.map((v) => v.trim()).filter((v) => v !== "")
    if (clean.length > 0) next.routinePrefixes = cleanPrefixes(clean)
    else delete next.routinePrefixes
  }
  return { ...existing, brainGuard: next }
}

/** Speichert Vault-Pfad und Wächter-Schalter, wenn der Ordner gültig ist. */
export function saveSettings(vault: string, guard: boolean, path: string = configFile(), fs: ConfigFs = realConfigFs, extras: Extras = {}): SaveResult {
  const checked = checkVault(vault, fs)
  if (!checked.ok) return checked
  try {
    const next = mergeSettings(parseFile(fs.read(path)), vault.trim(), guard, extras)
    fs.write(path, JSON.stringify(next, null, 2) + "\n")
    return { ok: true }
  } catch {
    return { ok: false, error: "WRITE" }
  }
}

/** Nur den Wächter-Schalter ändern (Vault bleibt). Ohne gesetzten Vault: nichts zu schalten. */
export function saveGuardOnly(guard: boolean, path: string = configFile(), fs: ConfigFs = realConfigFs): SaveResult {
  const current = readSettings(path, fs)
  if (!current.configured) return { ok: false, error: "EMPTY" }
  try {
    fs.write(path, JSON.stringify(mergeSettings(parseFile(fs.read(path)), current.vault, guard), null, 2) + "\n")
    return { ok: true }
  } catch {
    return { ok: false, error: "WRITE" }
  }
}
