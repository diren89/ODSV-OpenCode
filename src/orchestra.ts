// Reine Logik der Orchestrierungsansicht – keine Abhängigkeit zu Host oder UI.
// Gruppen aus „laufend“ plus Eltern-Kind-Baum, Layouts mit verstellbaren Teilern, Pins, Throttle, Kurzinfo für Werkzeuge.

// ── Sitzungen und Gruppen ──────────────────────────────────────────

export type TileStatus = "running" | "waiting" | "done" | "failed" | "idle"

export interface SessionNode {
  id: string
  parentID?: string
  title?: string
  agent?: string
  projectID?: string
  outcome?: "succeeded" | "failed" | "interrupted"
  time: { created: number; updated: number; viewed?: number; idle?: number }
}

export interface Group {
  /** Id der Wurzelsitzung. */
  root: string
  /** Wurzel zuerst, danach Subagenten (laufende vor fertigen, innerhalb nach `created`). */
  members: string[]
  /** Subagenten, die nicht mehr laufen (bleiben gedimmt sichtbar). */
  finished: string[]
  /** Mindestens ein Mitglied läuft. */
  live: boolean
}

export interface GroupInput {
  /** Alle bekannten Sitzungen (Wurzeln und Subagenten). */
  sessions: readonly SessionNode[]
  /** Ids der laufenden Sitzungen. */
  running: Iterable<string>
  /** Manuell angeheftete Sitzungen (gehören zusätzlich zu ihrer Gruppe, auch wenn sie ruhen). */
  pinned?: readonly string[]
}

/** Oberste bekannte Sitzung der Kette (bricht bei fehlendem oder kreisendem Elternverweis ab). */
export function rootOf(id: string, byID: Map<string, SessionNode>): string {
  const seen = new Set<string>()
  let current = id
  while (!seen.has(current)) {
    seen.add(current)
    const parent = byID.get(current)?.parentID
    if (!parent || !byID.has(parent)) return current
    current = parent
  }
  return current
}

/**
 * Gruppiert laufende Sitzungen: eine Gruppe je Wurzel. Läuft nur ein Subagent, gehört er zu seiner Wurzel (die Wurzel
 * steht dann auch als Mitglied in der Gruppe, auch wenn sie selbst wartet). Angeheftete Sitzungen bilden ebenfalls ihre
 * Gruppe (über ihre Wurzel). Reihenfolge: Gruppen mit laufender Wurzel zuerst, dann nach jüngster Aktivität.
 */
export function buildGroups(input: GroupInput): Group[] {
  const byID = new Map(input.sessions.map((session) => [session.id, session]))
  const running = new Set(input.running)
  const wanted = new Set<string>([...running, ...(input.pinned ?? [])].filter((id) => byID.has(id)))
  const roots = new Set([...wanted].map((id) => rootOf(id, byID)))
  const children = new Map<string, SessionNode[]>()
  for (const session of input.sessions) {
    if (!session.parentID) continue
    const list = children.get(session.parentID) ?? []
    list.push(session)
    children.set(session.parentID, list)
  }
  const groups: Group[] = []
  for (const root of roots) {
    // Alle Nachkommen (Subagenten von Subagenten eingeschlossen), Kreise werden abgefangen.
    const seen = new Set<string>([root])
    const order: SessionNode[] = []
    const queue = [root]
    while (queue.length > 0) {
      const id = queue.shift()!
      for (const child of children.get(id) ?? []) {
        if (seen.has(child.id)) continue
        seen.add(child.id)
        order.push(child)
        queue.push(child.id)
      }
    }
    const pinned = new Set(input.pinned ?? [])
    // Sichtbar sind laufende, angeheftete und fertige Subagenten dieser Gruppe, die zuletzt aktiv waren (siehe `recent`).
    const visible = order.filter((session) => running.has(session.id) || pinned.has(session.id))
    visible.sort((a, b) => Number(running.has(b.id)) - Number(running.has(a.id)) || a.time.created - b.time.created)
    groups.push({
      root,
      members: [root, ...visible.map((session) => session.id)],
      finished: visible.filter((session) => !running.has(session.id)).map((session) => session.id),
      live: running.has(root) || visible.some((session) => running.has(session.id)),
    })
  }
  const activity = (group: Group) => Math.max(...group.members.map((id) => byID.get(id)?.time.updated ?? 0))
  return groups.sort((a, b) => Number(running.has(b.root)) - Number(running.has(a.root)) || activity(b) - activity(a))
}

/**
 * Fügt einer Gruppe bereits bekannte fertig gewordene Subagenten hinzu, damit sie bis zum Ende der Gruppe sichtbar
 * bleiben (gedimmt). `remembered` = Ids, die in dieser Ansicht schon einmal liefen.
 */
export function withFinished(group: Group, sessions: readonly SessionNode[], remembered: ReadonlySet<string>, unpinned: ReadonlySet<string> = new Set()): Group {
  const byID = new Map(sessions.map((session) => [session.id, session]))
  const members = new Set(group.members)
  const extra = [...remembered]
    .filter((id) => !members.has(id) && !unpinned.has(id) && byID.has(id) && rootOf(id, byID) === group.root)
    .sort((a, b) => (byID.get(a)!.time.created ?? 0) - (byID.get(b)!.time.created ?? 0))
  if (extra.length === 0) return group
  return { ...group, members: [...group.members, ...extra], finished: [...group.finished, ...extra] }
}

/** Anzeigestatus einer Kachel. Wartend (Freigabe/Rückfrage) vor laufend vor Ergebnis. */
export function tileStatus(input: { running: boolean; waiting: boolean; session?: SessionNode; childRunning?: boolean }): TileStatus {
  if (input.waiting) return "waiting"
  if (input.running) return "running"
  // Der Koordinator wartet auf einen laufenden Subagenten: „Ruhend“, nicht „Fertig“ (sein letzter Lauf endete, die Arbeit geht weiter).
  if (input.childRunning) return "idle"
  const session = input.session
  if (!session) return "idle"
  if (session.outcome === "failed") return "failed"
  if (session.outcome === "succeeded") return "done"
  return "idle"
}

// ── Pins ───────────────────────────────────────────────────────────

export const MAX_TILES = 8

export function togglePin(pins: readonly string[], id: string): string[] {
  return pins.includes(id) ? pins.filter((pin) => pin !== id) : [...pins, id]
}
/** Entfernt doppelte Einträge und begrenzt die Zahl (die jüngsten bleiben). */
export function cleanPins(pins: readonly string[] | undefined, max = 24): string[] {
  const seen = new Set<string>()
  const list: string[] = []
  for (const pin of pins ?? []) {
    if (typeof pin !== "string" || !pin || seen.has(pin)) continue
    seen.add(pin)
    list.push(pin)
  }
  return list.slice(-max)
}

// ── Layouts ────────────────────────────────────────────────────────

export type LayoutKind = "main" | "grid" | "columns" | "focus"
export const LAYOUTS: readonly LayoutKind[] = ["main", "grid", "columns", "focus"]
export const MIN_FRACTION = 0.15
export const DEFAULT_SPLIT = { main: 0.6, col: 0.5, row: 0.5 }

export interface Splits {
  /** Anteil der Hauptkachel in „1+N“ (Breite) bzw. der Fokuskachel (Höhe). */
  main: number
  /** Spaltenteiler in „2×2“ (Anteil der linken Spalte). */
  col: number
  /** Zeilenteiler in „2×2“ (Anteil der oberen Zeile). */
  row: number
}

export interface Rect {
  id: string
  x: number
  y: number
  w: number
  h: number
}
export interface Divider {
  /** `v` = senkrechte Linie (verstellt Breiten), `h` = waagrechte (verstellt Höhen). */
  axis: "v" | "h"
  /** Was dieser Teiler verstellt. */
  key: keyof Splits | `cols:${number}` | `stack:${number}`
  /** Position und Ausdehnung (0…1). */
  x: number
  y: number
  length: number
}
export interface Layout {
  rects: Rect[]
  dividers: Divider[]
}

export const clamp = (value: number, min = MIN_FRACTION, max = 1 - MIN_FRACTION) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0.5))

/** Gleichmäßige Anteile für `n` Streifen, bei Bedarf aus gespeicherten Anteilen (zu Summe 1 normalisiert, je ≥ Mindestanteil). */
export function stripFractions(n: number, stored?: readonly number[]): number[] {
  if (n <= 0) return []
  const even = Array.from({ length: n }, () => 1 / n)
  if (!stored || stored.length !== n || stored.some((value) => !Number.isFinite(value) || value <= 0)) return even
  const sum = stored.reduce((a, b) => a + b, 0)
  const scaled = stored.map((value) => value / sum)
  return scaled.some((value) => value < MIN_FRACTION * Math.min(1, 2 / n)) ? even : scaled
}

/** Verschiebt die Grenze zwischen Streifen `index` und `index+1` um `delta` (Anteil), beide Streifen bleiben ≥ Mindestanteil. */
export function dragStrip(fractions: readonly number[], index: number, delta: number, min = MIN_FRACTION * 0.5): number[] {
  if (index < 0 || index >= fractions.length - 1) return [...fractions]
  const pair = fractions[index]! + fractions[index + 1]!
  const lo = Math.min(min, pair / 2)
  const first = Math.min(pair - lo, Math.max(lo, fractions[index]! + delta))
  const next = [...fractions]
  next[index] = first
  next[index + 1] = pair - first
  return next
}

/**
 * Berechnet die Rechtecke (0…1) für `ids` in einem Layout. `focus` = Id der Fokuskachel (nur „Fokus“, sonst die erste).
 * - main:    erste Kachel links (Anteil `splits.main`), übrige rechts gestapelt in gleichen Höhen (oder `stack`).
 * - grid:    2×2 (bis 4), darüber 3 Spalten; Teiler `col`/`row` nur bei höchstens 4 Kacheln.
 * - columns: alle nebeneinander (Anteile `cols`).
 * - focus:   eine Kachel groß (Höhe `splits.main`), die übrigen als Leiste darunter.
 */
export function computeLayout(
  kind: LayoutKind,
  ids: readonly string[],
  splits: Splits = DEFAULT_SPLIT,
  options: { focus?: string; cols?: readonly number[]; stack?: readonly number[] } = {},
): Layout {
  const n = ids.length
  if (n === 0) return { rects: [], dividers: [] }
  if (n === 1) return { rects: [{ id: ids[0]!, x: 0, y: 0, w: 1, h: 1 }], dividers: [] }
  const rects: Rect[] = []
  const dividers: Divider[] = []

  if (kind === "main") {
    const left = clamp(splits.main)
    rects.push({ id: ids[0]!, x: 0, y: 0, w: left, h: 1 })
    dividers.push({ axis: "v", key: "main", x: left, y: 0, length: 1 })
    const rest = ids.slice(1)
    const heights = stripFractions(rest.length, options.stack)
    let y = 0
    rest.forEach((id, i) => {
      rects.push({ id, x: left, y, w: 1 - left, h: heights[i]! })
      y += heights[i]!
      if (i < rest.length - 1) dividers.push({ axis: "h", key: `stack:${i}`, x: left, y, length: 1 - left })
    })
  } else if (kind === "columns") {
    const widths = stripFractions(n, options.cols)
    let x = 0
    ids.forEach((id, i) => {
      rects.push({ id, x, y: 0, w: widths[i]!, h: 1 })
      x += widths[i]!
      if (i < n - 1) dividers.push({ axis: "v", key: `cols:${i}`, x, y: 0, length: 1 })
    })
  } else if (kind === "focus") {
    const focus = options.focus && ids.includes(options.focus) ? options.focus : ids[0]!
    const rest = ids.filter((id) => id !== focus)
    const top = clamp(splits.main, 0.3, 0.85)
    rects.push({ id: focus, x: 0, y: 0, w: 1, h: top })
    dividers.push({ axis: "h", key: "main", x: 0, y: top, length: 1 })
    const widths = stripFractions(rest.length, options.cols)
    let x = 0
    rest.forEach((id, i) => {
      rects.push({ id, x, y: top, w: widths[i]!, h: 1 - top })
      x += widths[i]!
      if (i < rest.length - 1) dividers.push({ axis: "v", key: `cols:${i}`, x, y: top, length: 1 - top })
    })
  } else {
    // grid
    const cols = n <= 4 ? 2 : 3
    const rows = Math.ceil(n / cols)
    const colSplit = clamp(splits.col)
    const rowSplit = clamp(splits.row)
    const colFractions = cols === 2 ? [colSplit, 1 - colSplit] : stripFractions(cols, options.cols)
    const rowFractions = rows === 2 ? [rowSplit, 1 - rowSplit] : stripFractions(rows)
    const xs = colFractions.reduce<number[]>((acc, w) => [...acc, acc[acc.length - 1]! + w], [0])
    const ys = rowFractions.reduce<number[]>((acc, h) => [...acc, acc[acc.length - 1]! + h], [0])
    ids.forEach((id, i) => {
      const c = i % cols
      const r = Math.floor(i / cols)
      rects.push({ id, x: xs[c]!, y: ys[r]!, w: colFractions[c]!, h: rowFractions[r]! })
    })
    for (let c = 0; c < cols - 1; c++) dividers.push({ axis: "v", key: cols === 2 ? "col" : `cols:${c}`, x: xs[c + 1]!, y: 0, length: 1 })
    if (rows === 2) dividers.push({ axis: "h", key: "row", x: 0, y: ys[1]!, length: 1 })
  }
  return { rects, dividers }
}

/** Wendet das Ziehen eines Teilers an (Anteile bleiben geklemmt). `fraction` = neue Position in 0…1 der jeweiligen Achse. */
export function applyDrag(
  state: { splits: Splits; cols?: number[]; stack?: number[] },
  divider: Pick<Divider, "key" | "axis" | "x" | "y" | "length">,
  position: number,
  counts: { columns: number; stack: number },
): { splits: Splits; cols?: number[]; stack?: number[] } {
  const next = { splits: { ...state.splits }, cols: state.cols, stack: state.stack }
  const key = divider.key
  if (key === "main" || key === "col" || key === "row") {
    next.splits[key] = key === "main" && divider.axis === "h" ? clamp(position, 0.3, 0.85) : clamp(position)
    return next
  }
  const [kind, indexText] = String(key).split(":")
  const index = Number(indexText)
  if (kind === "cols") {
    const current = stripFractions(counts.columns, state.cols)
    const before = current.slice(0, index).reduce((a, b) => a + b, 0)
    next.cols = dragStrip(current, index, position - before - current[index]!)
  } else if (kind === "stack") {
    const current = stripFractions(counts.stack, state.stack)
    const before = current.slice(0, index).reduce((a, b) => a + b, 0)
    next.stack = dragStrip(current, index, position - before - current[index]!)
  }
  return next
}

// ── Store-Schema (tolerant) ────────────────────────────────────────

export interface OrchestraState {
  layout: LayoutKind
  pins: string[]
  splits: Splits
  /** Gewählte Gruppe: Id der Wurzel oder „all“. */
  group: string
  /** Projektfilter: Projekt-Id oder „all“. */
  project: string
  cols: number[]
  stack: number[]
}
export const DEFAULT_STATE: OrchestraState = { layout: "main", pins: [], splits: { ...DEFAULT_SPLIT }, group: "all", project: "all", cols: [], stack: [] }

/** Macht aus beliebigen gespeicherten Daten einen gültigen Zustand (unbekannte Felder verworfen, fehlende ergänzt). */
export function normalizeState(raw: unknown): OrchestraState {
  const value = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>
  const splits = (typeof value.splits === "object" && value.splits !== null ? value.splits : {}) as Record<string, unknown>
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, 0.1, 0.9) : fallback)
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isFinite(x) && x > 0) : [])
  return {
    layout: LAYOUTS.includes(value.layout as LayoutKind) ? (value.layout as LayoutKind) : DEFAULT_STATE.layout,
    pins: cleanPins(Array.isArray(value.pins) ? (value.pins as string[]) : []),
    splits: { main: num(splits.main, DEFAULT_SPLIT.main), col: num(splits.col, DEFAULT_SPLIT.col), row: num(splits.row, DEFAULT_SPLIT.row) },
    group: typeof value.group === "string" && value.group ? value.group : "all",
    project: typeof value.project === "string" && value.project ? value.project : "all",
    cols: list(value.cols),
    stack: list(value.stack),
  }
}

// ── Throttle ───────────────────────────────────────────────────────

/** Führt `fn` höchstens alle `ms` aus; der letzte Aufruf im Fenster wird nachgeholt (Trailing). `cancel` verwirft Ausstehendes. */
export function throttle<A extends unknown[]>(
  fn: (...args: A) => void,
  ms: number,
  clock: { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(id: unknown): void } = {
    now: () => Date.now(),
    setTimeout: (f, t) => setTimeout(f, t),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  },
) {
  let last = -Infinity
  let timer: unknown
  let pending: A | undefined
  const call = (args: A) => {
    last = clock.now()
    pending = undefined
    fn(...args)
  }
  const run = (...args: A) => {
    const wait = ms - (clock.now() - last)
    if (wait <= 0) {
      if (timer !== undefined) (clock.clearTimeout(timer), (timer = undefined))
      return call(args)
    }
    pending = args
    if (timer === undefined)
      timer = clock.setTimeout(() => {
        timer = undefined
        if (pending) call(pending)
      }, wait)
  }
  run.cancel = () => {
    if (timer !== undefined) clock.clearTimeout(timer)
    timer = undefined
    pending = undefined
  }
  return run
}

// ── Nachrichten (Kurzfassung für die Kachel) ───────────────────────

export type ToolStatus = "streaming" | "running" | "completed" | "error"

export interface TileTool {
  kind: "tool"
  key: string
  name: string
  status: ToolStatus
  /** Kurzinfo: Befehl, Datei, Beschreibung. */
  info: string
  /** Gekürzte Ausgabe (nur bei Fertig/Fehler). */
  output?: string
}
export interface TileText {
  kind: "text" | "reasoning" | "user"
  key: string
  text: string
}
export type TileItem = TileTool | TileText

/** Minimal benötigte Form einer Sitzungsnachricht (kompatibel mit `SessionMessageInfo`). */
export interface MessageLike {
  id: string
  type: string
  text?: string
  content?: readonly PartLike[]
  error?: { message?: string }
}
export type PartLike =
  | { type: "text" | "reasoning"; text: string }
  | { type: "tool"; id: string; name: string; state: { status: ToolStatus; input?: unknown; content?: readonly { type: string; text?: string }[]; error?: { message?: string } } }
  | { type: string }

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim()

/** Kurzinfo zu einem Werkzeugaufruf: das Aussagekräftigste aus der Eingabe (Befehl, Pfad, Beschreibung, Muster …). */
export function toolInfo(name: string, input: unknown, max = 90): string {
  if (typeof input === "string") return clip(oneLine(input), max)
  if (typeof input !== "object" || input === null) return ""
  const record = input as Record<string, unknown>
  const pick = (...keys: string[]) => keys.map((key) => record[key]).find((value) => typeof value === "string" && value.trim()) as string | undefined
  let text: string | undefined
  switch (name) {
    case "shell":
    case "bash":
      text = pick("command")
      break
    case "read":
    case "write":
    case "edit":
      text = pick("path", "filePath")
      break
    case "subagent":
      text = [pick("agent"), pick("description")].filter(Boolean).join(" · ")
      break
    case "grep":
    case "glob":
      text = [pick("pattern"), pick("path")].filter(Boolean).join(" in ")
      break
    case "skill":
      text = pick("id", "name")
      break
    case "execute":
      text = pick("description", "code")
      break
    case "question":
      text = Array.isArray(record.questions) ? String((record.questions[0] as { question?: string } | undefined)?.question ?? "") : undefined
      break
    default:
      text = pick("description", "command", "path", "filePath", "pattern", "query", "url", "title", "prompt")
  }
  return clip(oneLine(text ?? ""), max)
}

/** Gekürzte Ausgabe eines Werkzeugs (nur Textteile). */
export function toolOutput(state: { content?: readonly { type: string; text?: string }[]; error?: { message?: string } }, max = 600): string | undefined {
  const text = (state.content ?? []).flatMap((part) => (part.type === "text" && part.text ? [part.text] : [])).join("\n").trim()
  const value = text || state.error?.message
  return value ? clip(value, max) : undefined
}

/**
 * Wandelt die letzten Nachrichten in Kachelzeilen. Es zählen höchstens `limit` Zeilen (die neuesten); Nachrichten
 * anderer Art (synthetisch, System …) werden übersprungen. Nutzernachrichten erscheinen gekürzt.
 */
export function tileItems(messages: readonly MessageLike[], limit = 30): TileItem[] {
  const items: TileItem[] = []
  for (const message of messages) {
    if (message.type === "user" && message.text) {
      items.push({ kind: "user", key: `${message.id}:user`, text: clip(message.text, 400) })
    } else if (message.type === "assistant") {
      ;(message.content ?? []).forEach((part, index) => {
        const key = `${message.id}:${index}`
        if (part.type === "text" && "text" in part && part.text.trim()) items.push({ kind: "text", key, text: part.text })
        else if (part.type === "reasoning" && "text" in part && part.text.trim()) items.push({ kind: "reasoning", key, text: clip(part.text, 300) })
        else if (part.type === "tool" && "state" in part) {
          const state = part.state
          const info = state.status === "streaming" ? clip(oneLine(String(state.input ?? "")), 90) : toolInfo(part.name, state.input)
          items.push({
            kind: "tool",
            key: `${message.id}:${part.id}`,
            name: part.name,
            status: state.status,
            info,
            output: state.status === "completed" || state.status === "error" ? toolOutput(state) : undefined,
          })
        }
      })
      if (message.error?.message) items.push({ kind: "text", key: `${message.id}:error`, text: message.error.message })
    }
  }
  return items.slice(-limit)
}

// ── Live-Reducer (für den Fall ohne App-Store und für Tests) ───────

export type LiveEvent =
  | { type: "session.step.started"; data: { assistantMessageID: string } }
  | { type: "session.text.started"; data: { assistantMessageID: string } }
  | { type: "session.text.delta"; data: { assistantMessageID: string; delta: string } }
  | { type: "session.text.ended"; data: { assistantMessageID: string; text: string } }
  | { type: "session.tool.input.started"; data: { assistantMessageID: string; id: string; name: string } }
  | { type: "session.tool.input.delta"; data: { assistantMessageID: string; id: string; delta: string } }
  | { type: "session.tool.called"; data: { assistantMessageID: string; id: string; input: Record<string, unknown> } }
  | { type: "session.tool.success"; data: { assistantMessageID: string; id: string; content: { type: string; text?: string }[] } }
  | { type: "session.tool.failed"; data: { assistantMessageID: string; id: string; error: { message?: string } } }

export interface LiveMessage {
  id: string
  type: "assistant"
  content: (
    | { type: "text"; text: string }
    | { type: "tool"; id: string; name: string; state: { status: ToolStatus; input?: unknown; content?: { type: string; text?: string }[]; error?: { message?: string } } }
  )[]
}

const lastIndex = <T>(list: readonly T[], test: (item: T) => boolean) => {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i]!)) return i
  return -1
}

/** Wendet ein Live-Ereignis an (rein: gibt eine neue Liste zurück). Unbekannte Nachrichten werden ignoriert. */
export function reduceLive<T extends LiveMessage>(messages: readonly T[], event: LiveEvent): T[] {
  const { assistantMessageID } = event.data
  if (event.type === "session.step.started") {
    return messages.some((message) => message.id === assistantMessageID) ? [...messages] : [...messages, { id: assistantMessageID, type: "assistant", content: [] } as unknown as T]
  }
  return messages.map((message) => {
    if (message.id !== assistantMessageID) return message
    const content = [...message.content]
    switch (event.type) {
      case "session.text.started":
        content.push({ type: "text", text: "" })
        break
      case "session.text.delta": {
        const at = lastIndex(content, (part) => part.type === "text")
        if (at >= 0) content[at] = { type: "text", text: (content[at] as { text: string }).text + event.data.delta }
        break
      }
      case "session.text.ended": {
        const at = lastIndex(content, (part) => part.type === "text")
        if (at >= 0) content[at] = { type: "text", text: event.data.text }
        break
      }
      case "session.tool.input.started":
        content.push({ type: "tool", id: event.data.id, name: event.data.name, state: { status: "streaming", input: "" } })
        break
      default: {
        const at = lastIndex(content, (part) => part.type === "tool" && part.id === (event.data as { id: string }).id)
        if (at < 0) break
        const part = content[at] as Extract<LiveMessage["content"][number], { type: "tool" }>
        if (event.type === "session.tool.input.delta" && part.state.status === "streaming") content[at] = { ...part, state: { status: "streaming", input: String(part.state.input ?? "") + event.data.delta } }
        else if (event.type === "session.tool.called") content[at] = { ...part, state: { status: "running", input: event.data.input } }
        else if (event.type === "session.tool.success") content[at] = { ...part, state: { status: "completed", input: part.state.input, content: event.data.content } }
        else if (event.type === "session.tool.failed") content[at] = { ...part, state: { status: "error", input: part.state.input, error: event.data.error } }
      }
    }
    return { ...message, content }
  })
}

/** Ersetzt die lokalen Nachrichten durch frisch geladene (gleiche Ids ersetzt, neuere lokale ohne Gegenstück bleiben). */
export function replaceMessages<T extends { id: string }>(local: readonly T[], loaded: readonly T[]): T[] {
  if (loaded.length === 0) return [...local]
  const ids = new Set(loaded.map((message) => message.id))
  const newest = loaded[loaded.length - 1]!.id
  const afterNewest = local.slice(local.findIndex((message) => message.id === newest) + 1)
  // Lokale Nachrichten, die nach der neuesten geladenen kommen und dem Server noch unbekannt sind, bleiben erhalten.
  const keep = local.findIndex((message) => message.id === newest) >= 0 ? afterNewest.filter((message) => !ids.has(message.id)) : []
  return [...loaded, ...keep]
}

// ── Laufzeit ───────────────────────────────────────────────────────

/** Beginn der laufenden Ausführung: `busy` (Start des aktuellen Laufs), sonst Anlage der Sitzung. */
export const runStart = (time: { created: number; busy?: number }) => time.busy ?? time.created

/** „2 Min.“-artige Laufzeit: s, m, h. */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ${String(seconds % 60).padStart(2, "0")} s`
  const hours = Math.floor(minutes / 60)
  return `${hours} h ${String(minutes % 60).padStart(2, "0")} min`
}

// ── Projekte (projektübergreifende Ansicht) ────────────────────────

export interface ProjectInfo {
  id: string
  name: string
  letter: string
  color?: string
}

/** Gruppen eines Projekts (nach der Wurzelsitzung); „all“ oder unbekannte Id = alle. */
export function filterByProject(groups: readonly Group[], sessions: readonly SessionNode[], project: string): Group[] {
  if (project === "all") return [...groups]
  const byID = new Map(sessions.map((session) => [session.id, session]))
  return groups.filter((group) => byID.get(group.root)?.projectID === project)
}

/** Projekte, die in den Gruppen vorkommen (für den Filter), sortiert nach Name; Anzahl der Gruppen je Projekt. */
export function projectsOf(groups: readonly Group[], sessions: readonly SessionNode[], names: ReadonlyMap<string, string>): { id: string; name: string; groups: number }[] {
  const byID = new Map(sessions.map((session) => [session.id, session]))
  const counts = new Map<string, number>()
  for (const group of groups) {
    const id = byID.get(group.root)?.projectID
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return [...counts].map(([id, count]) => ({ id, name: names.get(id) ?? id, groups: count })).sort((a, b) => a.name.localeCompare(b.name))
}

/** Anheft-Kandidaten: Wurzelsitzungen aller Projekte, jüngste zuerst, ohne bereits angeheftete; mit Projektname. */
export function pinCandidates(
  sessions: readonly (SessionNode & { parentID?: string })[],
  pinned: readonly string[],
  names: ReadonlyMap<string, string>,
  limit = 200,
): { id: string; title?: string; agent?: string; project: string; updated: number }[] {
  const taken = new Set(pinned)
  return sessions
    .filter((session) => !session.parentID && !taken.has(session.id))
    .sort((a, b) => b.time.updated - a.time.updated)
    .slice(0, limit)
    .map((session) => ({ id: session.id, title: session.title, agent: session.agent, project: names.get(session.projectID ?? "") ?? "", updated: session.time.updated }))
}

/** Laufende Sitzungen: Vereinigung aus App-Speicher und globaler API (ohne Doppelte, stabile Reihenfolge). */
export function unionRunning(store: readonly string[], global: Iterable<string>): string[] {
  return [...new Set([...store, ...global])]
}
