// Brain-Block (Seitenleiste): reine Logik ohne OpenCode- und DOM-Abhängigkeit.
// Chats sind Wurzelsitzungen mit dem Chat-Agenten im Vault-Ordner; Routinen sind die bestehenden Automationen des Second Brain.
import { isUnread, type Status } from "./status.ts"

export const CHAT_AGENT = "brain-chat"
/** Fester Prompt für „Ergebnis ablegen und archivieren“. */
export const SAVE_PROMPT = "Lege die Ergebnisse dieses Chats nach den Regeln in _CLAUDE.md ab und nenne die geänderten Notizen."
export const TITLE_MAX = 60
export const DEFAULT_CHATS = 5
export const MAX_CHATS = 10

export interface BrainSession {
  id: string
  parentID?: string
  agent?: string
  title?: string
  outcome?: "succeeded" | "failed" | "interrupted"
  time: { created: number; updated: number; busy?: number; idle?: number; viewed?: number; archived?: number }
  location: { directory: string }
}

export type ChatStatus = "waiting" | "running" | "done" | "idle"

export interface Chat {
  id: string
  title: string
  time: number
  status: ChatStatus
  archived: boolean
}

const trimSlash = (path: string) => (path.length > 1 ? path.replace(/\/+$/, "") : path)

/** `dir` ist der Vault oder liegt darin (Pfadvergleich ohne Dateizugriff). */
export function inVault(dir: string, vault: string): boolean {
  if (!vault) return false
  const d = trimSlash(dir)
  const v = trimSlash(vault)
  return d === v || d.startsWith(v + "/")
}

export function chatStatus(session: BrainSession, running: ReadonlySet<string>, waiting: ReadonlySet<string>): ChatStatus {
  if (waiting.has(session.id)) return "waiting"
  if (running.has(session.id)) return "running"
  return isUnread({ ...session, projectID: "" }) ? "done" : "idle"
}

export interface SelectOptions {
  agent?: string
  vault: string
  running?: ReadonlySet<string>
  waiting?: ReadonlySet<string>
  /** Nur diese Gruppe: aktive (`false`) oder archivierte (`true`) Chats. */
  archived: boolean
  limit?: number
  /** Suchtext (Teilwort im Titel, ohne Groß/Klein). */
  query?: string
}

/** Chats im Vault: Wurzelsitzungen mit dem Chat-Agenten, jüngste zuerst. */
export function selectChats(sessions: readonly BrainSession[], options: SelectOptions): Chat[] {
  const agent = options.agent ?? CHAT_AGENT
  const query = options.query?.trim().toLowerCase() ?? ""
  const none = new Set<string>()
  const chats = sessions
    .filter((s) => !s.parentID && s.agent === agent && inVault(s.location.directory, options.vault) && (s.time.archived !== undefined) === options.archived)
    .filter((s) => query === "" || (s.title ?? "").toLowerCase().includes(query))
    .map<Chat>((s) => ({
      id: s.id,
      title: s.title?.trim() || "",
      time: options.archived ? (s.time.archived ?? s.time.updated) : s.time.updated,
      status: chatStatus(s, options.running ?? none, options.waiting ?? none),
      archived: options.archived,
    }))
    .sort((a, b) => b.time - a.time || a.id.localeCompare(b.id))
  return options.limit === undefined ? chats : chats.slice(0, Math.max(0, options.limit))
}

/** Alle Ids der Chats (aktiv und archiviert): Diese Zeilen blendet die Inbox aus. */
export function chatIds(sessions: readonly BrainSession[], vault: string, agent: string = CHAT_AGENT): Set<string> {
  return new Set(sessions.filter((s) => !s.parentID && s.agent === agent && inVault(s.location.directory, vault)).map((s) => s.id))
}

/** Titel aus der ersten Frage: erste nicht leere Zeile, Leerraum zusammengefasst, an der Wortgrenze gekürzt. */
export function titleFromQuestion(text: string, max: number = TITLE_MAX): string {
  const line = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).find((l) => l !== "") ?? ""
  if (line.length <= max) return line
  const cut = line.slice(0, max - 1)
  const space = cut.lastIndexOf(" ")
  return (space >= max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, "") + "…"
}

/** Ziel der Schnell-Eingabe: der zuletzt genutzte Chat, wenn er noch aktiv ist, sonst der jüngste. */
export function pickTarget(active: readonly Chat[], lastId: string | undefined): string | undefined {
  if (lastId && active.some((chat) => chat.id === lastId)) return lastId
  return active[0]?.id
}

export type QuickAction = { kind: "send"; chatID: string; text: string } | { kind: "new"; text: string } | { kind: "none" }

/** Enter schickt an den Ziel-Chat, ⌘Enter oder fehlender Chat legt einen neuen an. Leerer Text tut nichts. */
export function quickAction(text: string, forceNew: boolean, target: string | undefined): QuickAction {
  const clean = text.trim()
  if (clean === "") return { kind: "none" }
  if (forceNew || !target) return { kind: "new", text: clean }
  return { kind: "send", chatID: target, text: clean }
}

export const clampChats = (value: unknown): number => {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : DEFAULT_CHATS
  return Math.min(MAX_CHATS, Math.max(1, n))
}

// ── Routinen (bestehende Automationen) ────────────────────────────────────────

export interface Automation {
  id: string
  name: string
  directory: string
  status: "active" | "paused" | "done"
  trigger: { type: string; at?: string; every?: string; cron?: string; tz?: string; [key: string]: unknown }
  nextDueAt?: number
  lastRunAt?: number
  lastOutcome?: "fired" | "late" | "skipped" | "disabled" | "failed" | "expired"
  runCount: number
}

/** Neutraler Standard; die Nutzerin setzt eigene in der Konfiguration (`brainGuard.routinePrefixes`). */
export const DEFAULT_PREFIXES: readonly string[] = ["Brain:"]
/** Der Ordnername des Second Brain im Pfad (Produktname, kein persönlicher Wert). */
const BRAIN_SEGMENT = "Second Brain"

/** Gehört die Automation zum Second Brain: Name mit einem der Präfixe (Standard `Brain:`), Ordner im Vault oder ein Ordner „Second Brain“ im Pfad. */
export function isBrainRoutine(automation: Pick<Automation, "name" | "directory">, vault: string, prefixes: readonly string[] = DEFAULT_PREFIXES): boolean {
  if (prefixes.some((prefix) => prefix !== "" && automation.name.startsWith(prefix))) return true
  if (vault && inVault(automation.directory, vault)) return true
  return automation.directory.split("/").includes(BRAIN_SEGMENT)
}

export type RoutineHealth = "ok" | "warn" | "error"

/** Fehler = fehlgeschlagen oder abgelaufen; Warnung = verspätet, übersprungen oder abgeschaltet. */
export function routineHealth(outcome: Automation["lastOutcome"]): RoutineHealth {
  if (outcome === "failed" || outcome === "expired") return "error"
  if (outcome === "late" || outcome === "skipped" || outcome === "disabled") return "warn"
  return "ok"
}

export interface RoutineSummary {
  /** Alle Routinen des Second Brain. */
  total: number
  /** Aktive (laufen noch nach Plan). */
  active: number
  paused: number
  /** Nächster geplanter Lauf (ms) und Name. */
  next?: number
  nextName?: string
  errors: Automation[]
  warnings: Automation[]
  health: RoutineHealth
}

export function summarizeRoutines(automations: readonly Automation[], vault: string, prefixes: readonly string[] = DEFAULT_PREFIXES): RoutineSummary {
  const routines = automations.filter((a) => isBrainRoutine(a, vault, prefixes))
  const active = routines.filter((a) => a.status === "active")
  const upcoming = active.filter((a) => a.nextDueAt !== undefined).sort((a, b) => a.nextDueAt! - b.nextDueAt!)
  const errors = routines.filter((a) => routineHealth(a.lastOutcome) === "error")
  const warnings = routines.filter((a) => routineHealth(a.lastOutcome) === "warn")
  return {
    total: routines.length,
    active: active.length,
    paused: routines.filter((a) => a.status === "paused").length,
    ...(upcoming[0] ? { next: upcoming[0].nextDueAt!, nextName: upcoming[0].name } : {}),
    errors,
    warnings,
    health: errors.length > 0 ? "error" : warnings.length > 0 ? "warn" : "ok",
  }
}

/** Uhrzeit des nächsten Laufs: heute „16:00“, sonst Wochentag davor („Fr 16:00“), nach über 6 Tagen Datum. */
export function formatNext(at: number, now: number, locale: string, timeZone?: string): string {
  const opts = timeZone ? { timeZone } : {}
  const day = (ms: number) => new Intl.DateTimeFormat("en-CA", { ...opts, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms)
  const time = new Intl.DateTimeFormat(locale, { ...opts, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at)
  if (day(at) === day(now)) return time
  const days = (at - now) / 86_400_000
  if (days >= 0 && days < 6) return `${new Intl.DateTimeFormat(locale, { ...opts, weekday: "short" }).format(at)} ${time}`
  return `${new Intl.DateTimeFormat(locale, { ...opts, day: "2-digit", month: "2-digit" }).format(at)} ${time}`
}

export interface RoutineRow {
  id: string
  name: string
  /** Zeitplan als kurzer Text („alle 5 minutes“, Cron-Ausdruck, „einmalig …“). */
  schedule: string
  status: Automation["status"]
  next?: number
  last?: number
  outcome?: Automation["lastOutcome"]
  health: RoutineHealth
}

export function scheduleText(trigger: Automation["trigger"]): string {
  if (trigger.type === "every" && trigger.every) return `alle ${trigger.every.replace(/^1 /, "")}`
  if (trigger.type === "cron" && trigger.cron) return trigger.cron
  if (trigger.type === "at" && trigger.at) return trigger.at.replace("T", " ")
  return trigger.type
}

/** Zeilen für den Dialog: Fehler zuerst, dann nach nächstem Lauf (ohne geplanten Lauf zuletzt), dann nach Name. */
export function routineRows(automations: readonly Automation[], vault: string, prefixes: readonly string[] = DEFAULT_PREFIXES): RoutineRow[] {
  const rank = { error: 0, warn: 1, ok: 2 } as const
  return automations
    .filter((a) => isBrainRoutine(a, vault, prefixes))
    .map<RoutineRow>((a) => ({
      id: a.id,
      name: a.name,
      schedule: scheduleText(a.trigger),
      status: a.status,
      ...(a.nextDueAt !== undefined ? { next: a.nextDueAt } : {}),
      ...(a.lastRunAt !== undefined ? { last: a.lastRunAt } : {}),
      ...(a.lastOutcome ? { outcome: a.lastOutcome } : {}),
      health: routineHealth(a.lastOutcome),
    }))
    .sort((a, b) => rank[a.health] - rank[b.health] || (a.next ?? Infinity) - (b.next ?? Infinity) || a.name.localeCompare(b.name))
}

/** Status-Punkt eines Chats für die Zeile (gleiche Wörter wie die App-Seitenleiste). */
export const statusOfChat = (status: ChatStatus): Status => (status === "done" ? "unread" : status)
