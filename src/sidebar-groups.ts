// Seitenleiste (Inbox): Sitzungen nach Projekt gruppieren – reine Logik ohne DOM.
// Die App rendert die Zeilen; das Plugin ordnet (CSS `order`) und beschriftet (Attribute), ohne Komponenten umzubauen.
//
// Zuordnung Zeile → Projekt: über die Session-ID aus `data-focus-key` (`inbox:<server>\0<sessionID>`), dann
// `projectID` der Sitzung, dann das Hauptprojekt aus dem Projektbaum. Der Projektname in Zeile 2 taugt nicht als Schlüssel:
// Namen sind nicht eindeutig, und er ist nur ein Anzeigetext.
//
// Ordnungsmodell (CSS `order` je Zeile). Die Zeilen eines Abschnitts sind Flex-Kinder. Im Abschnitt „Zuletzt“ legt
// inbox-style.ts fest: Kopf „Aktuell“ = 0 (::before), „aktuelle“ Zeilen = 1, Kopf „Zuletzt“ = 2, übrige Zeilen = 3,
// „Mehr“-Knopf = 4 (jetzt 1 000 000). Eine Inline-`order` überstimmt das Stylesheet, also muss sie diese Reihenfolge bewahren:
//   „aktuell“:  CURRENT_BASE + Gruppe*GROUP_STEP + Zeile    (alle Werte < 2: vor dem Kopf „Zuletzt“, nach „Aktuell“ = 0)
//   übrige:     REST_BASE    + Gruppe*GROUP_STEP + Zeile    (alle Werte > 4: hinter Kopf und „Mehr“-Knopf wäre falsch,
//               deshalb liegt der „Mehr“-Knopf in inbox-style.ts bei 1 000 000, ganz am Ende)
// CURRENT_BASE ist negativ, damit auch viele aktuelle Zeilen unter dem Kopf „Zuletzt“ (2) bleiben.
// Zeilen liegen im Abstand ROW_STEP (10): +1 Aufklapper, +2 Liste der Subagenten (sidebar-subagents). Je Gruppe GROUP_STEP Plätze.
// Die Gruppen stehen in der Reihenfolge ihrer ersten Zeile (die App sortiert nach Aktualität: jüngste zuerst); innerhalb
// einer Gruppe bleibt die Reihenfolge der App.

/** Pro Gruppe reservierte Order-Plätze. Genug für ROW_STEP × 1000 Zeilen. */
export const GROUP_STEP = 10_000
/** Abstand zwischen zwei Zeilen: darunter bleibt Platz für den Aufklapper der Subagenten (+1) und ihre Liste (+2). */
export const ROW_STEP = 10
/** Basis je Bereich (siehe Ordnungsmodell oben). „aktuell“ zählt von der Basis aus abwärts. */
export const BASE = { current: -900_000, rest: 10 } as const

export type Bucket = keyof typeof BASE

export interface RowInput {
  /** Reihenfolge der Zeile im Abschnitt, wie die App sie liefert (0, 1, 2 …). */
  index: number
  /** Session-ID aus `data-focus-key`, falls vorhanden. */
  sessionID?: string
  /** Sichtbarer Projektname (Zeile 2), nur Rückfall, wenn die ID fehlt. */
  label?: string
  /** Zeile gehört zu „Aktuell“ (`data-ueb-current`). */
  current: boolean
  /** Status der App-Zeile (`data-status`: approval, input, working, failed, done, ready). */
  status?: string
}

export interface RowPlan {
  index: number
  /** Gruppe: Hauptprojekt-Id (oder die Sammelgruppe der Hilfsläufe, `""` ohne Zuordnung). */
  group: string
  /** CSS `order`. */
  order: number
  /** Beschriftung des Projekts für die Überschrift (Hauptprojekt). */
  head: string
  /** Zeile steht am Anfang ihrer Gruppe (trägt die Überschrift). */
  first: boolean
  /** „Hauptprojekt › Lauf“ für Zeilen aus Unterprojekten; sonst leer. */
  run: string
  /** Zeile gehört zu einem Kinderprojekt (Lauf) und steht unter dem Lauf-Aufklapper ihrer Gruppe. */
  isRun: boolean
  /** Lauf-Zeile ist eingeklappt (ausgeblendet). */
  hidden: boolean
}

/** Lauf-Aufklapper je Gruppe und Abschnitt. */
export interface RunBlock {
  group: string
  /** Name des Hauptprojekts (für die Überschrift, falls die Gruppe keine eigene Zeile hat). */
  head: string
  order: number
  /** Anzahl der Läufe (Zeilen) in diesem Abschnitt. */
  total: number
  running: number
  waiting: number
  failed: number
  /** Die Gruppe hat auch Zeilen des Hauptprojekts selbst in diesem Abschnitt. */
  hasMain: boolean
  open: boolean
  /** Der Aufklapper trägt die Gruppenüberschrift (Gruppe ohne Hauptzeile, aber mit Überschriftsbedarf). */
  showHead: boolean
}

export interface SectionPlan {
  rows: RowPlan[]
  runs: RunBlock[]
}

export interface ProjectLookup {
  /** Projekt-Id der Sitzung, falls bekannt. */
  projectOf(sessionID: string): string | undefined
  /** Hauptprojekt (bei Hilfsläufen die Sammelgruppe). */
  mainOf(projectID: string): string
  /**
   * Ist das Projekt ein Kind (Lauf) eines anderen? Ein Alias-Projekt (gleicher Ordner unter zweitem Pfad) hat zwar ein
   * `mainOf` ≠ eigene Id, ist aber kein Kind. Fehlt die Methode, gilt `mainOf(id) !== id` als Kind.
   */
  isChild?(projectID: string): boolean
  /** Gehört zu den Hilfsläufen. */
  isHelper(projectID: string): boolean
  /** Anzeigename eines Projekts. */
  nameOf(projectID: string): string | undefined
}

export interface PlanOptions {
  /** Aufgeklappte Lauf-Gruppen dieses Abschnitts (Schlüssel `<Abschnitt>|<Hauptprojekt>`); Standard: eingeklappt. */
  runsOpen?: ReadonlySet<string>
  /** Schlüssel des Abschnitts (Teil des Zustandsschlüssels), z. B. „recent“. */
  section?: string
  /** Läufe zusammenfassen (Aufklapper). Aus bei „Unterprojekte einzeln“. */
  collapseRuns?: boolean
  /** Unterprojekte als eigene Projekte behandeln (Schalter „Unterprojekte einzeln anzeigen“). */
  flat?: boolean
  /** Name der Sammelgruppe „Hilfsläufe“. */
  helperName?: string
  /** Name → Projekt-Id, nur für eindeutige Namen (Rückfall ohne Session-ID). */
  byName?: ReadonlyMap<string, string>
}

const HELPERS = "__helpers"

/** Gruppe und Beschriftung einer Zeile. */
export function classify(row: RowInput, lookup: ProjectLookup, options: PlanOptions = {}): { group: string; head: string; run: string; isRun: boolean } {
  let projectID = row.sessionID ? lookup.projectOf(row.sessionID) : undefined
  if (!projectID && row.label) projectID = options.byName?.get(row.label.trim())
  if (!projectID) return { group: "", head: row.label?.trim() ?? "", run: "", isRun: false }
  const own = lookup.nameOf(projectID) ?? row.label?.trim() ?? ""
  if (options.flat) return { group: projectID, head: own, run: "", isRun: false }
  if (lookup.isHelper(projectID)) {
    const name = options.helperName ?? "Hilfsläufe"
    return { group: HELPERS, head: name, run: own ? `${name} › ${own}` : "", isRun: true }
  }
  const main = lookup.mainOf(projectID)
  const child = lookup.isChild ? lookup.isChild(projectID) : main !== projectID
  const mainName = lookup.nameOf(main) ?? own
  if (!child) return { group: main, head: mainName, run: "", isRun: false }
  return { group: main, head: mainName, run: own && own !== mainName ? `${mainName} › ${own}` : "", isRun: true }
}

/** Zustandsschlüssel eines Lauf-Aufklappers: Abschnitt und Hauptprojekt. */
export const runKey = (section: string, group: string) => `${section}|${group}`

/** Zeilen, die ein Lauf-Aufklapper nie versteckt: wartende (Freigabe, Rückfrage) und „aktuelle“. */
const alwaysVisible = (row: RowInput) => row.current || row.status === "approval" || row.status === "input"

/**
 * Plan für alle Zeilen EINES Abschnitts (Reihenfolge, Überschriften, Läufe).
 *
 * Gruppen stehen in der Reihenfolge ihrer ersten Zeile (die App sortiert nach Aktualität: jüngste zuerst).
 * Je Gruppe: zuerst die Zeilen des Hauptprojekts, dann der Lauf-Aufklapper, dann die Läufe (Kinderprojekte, Hilfsläufe).
 *   Hauptzeile k:    Basis + Gruppe·GROUP_STEP + k·ROW_STEP             (+1 Subagenten-Aufklapper)
 *   Lauf-Aufklapper: nach der letzten Hauptzeile, Platz n·ROW_STEP + 1
 *   Lauf j:          danach, Platz (n+1+j)·ROW_STEP                      (+1 Subagenten-Aufklapper, Einrückung per CSS)
 * Läufe sind standardmäßig eingeklappt (ausgeblendet). Immer sichtbar bleiben wartende Läufe (Freigabe/Rückfrage) und
 * „aktuelle“ Zeilen; im Bereich „aktuell“ gibt es keinen Lauf-Aufklapper (Läufe zeigen dort „Hauptprojekt › Lauf“).
 * Überschriften: ab 2 Gruppen im Abschnitt, oder wenn eine Gruppe Läufe, aber keine Hauptzeile hat (sonst fehlt der Bezug).
 */
export function planSectionRuns(rows: readonly RowInput[], lookup: ProjectLookup, options: PlanOptions = {}): SectionPlan {
  const classified = rows.map((row) => ({ row, ...classify(row, lookup, options) }))
  const collapse = options.collapseRuns !== false && !options.flat
  const section = options.section ?? ""
  const keys = new Set(classified.filter((item) => item.group !== "").map((item) => item.group))
  const bucketOf = (row: RowInput): Bucket => (row.current ? "current" : "rest")

  const rowsOut: RowPlan[] = []
  const blocks: RunBlock[] = []
  for (const bucket of ["current", "rest"] as const) {
    const items = classified.filter((item) => bucketOf(item.row) === bucket)
    const order: string[] = []
    for (const item of items) if (item.group !== "" && !order.includes(item.group)) order.push(item.group)
    if (items.some((item) => item.group === "")) order.push("")

    for (const group of order) {
      const slot = order.indexOf(group)
      const mine = items.filter((item) => item.group === group)
      const main = mine.filter((item) => !item.isRun || !collapse)
      const runs = mine.filter((item) => item.isRun && collapse)
      const base = BASE[bucket] + slot * GROUP_STEP
      // Läufe ohne eigene Hauptzeile brauchen eine Überschrift (sonst fehlt der Bezug), auch bei nur einem Projekt.
      const headNeeded = group !== "" && (keys.size >= 2 || (main.length === 0 && runs.length > 0))
      let position = 0
      const place = (item: (typeof mine)[number], extra: Partial<RowPlan> = {}) => {
        rowsOut.push({ index: item.row.index, group: item.group, order: base + position * ROW_STEP, head: item.head, first: false, run: item.run, isRun: false, hidden: false, ...extra })
        position++
      }
      for (const item of main) place(item, { isRun: item.isRun && collapse })
      let blockOrder: number | undefined
      if (runs.length > 0 && bucket === "current") {
        // Im Bereich „aktuell“ gibt es keinen Aufklapper: die Läufe stehen offen mit „Hauptprojekt › Lauf“.
        for (const item of runs) place(item, { isRun: true })
      } else if (runs.length > 0) {
        const open = options.runsOpen?.has(runKey(section, group)) === true
        blockOrder = base + position * ROW_STEP + 1
        blocks.push({
          group,
          head: runs[0]!.head,
          order: blockOrder,
          total: runs.length,
          running: runs.filter((item) => item.row.status === "working").length,
          waiting: runs.filter((item) => item.row.status === "approval" || item.row.status === "input").length,
          failed: runs.filter((item) => item.row.status === "failed").length,
          hasMain: main.length > 0,
          open,
          showHead: headNeeded && main.length === 0,
        })
        position++ // der Aufklapper belegt einen Platz; die erste Lauf-Zeile folgt danach
        for (const item of runs) place(item, { isRun: true, hidden: !open && !alwaysVisible(item.row) })
      }
      // Überschrift: an der ersten sichtbaren Zeile der Gruppe, solange sie VOR dem Aufklapper steht. Sonst trägt sie der Aufklapper.
      if (headNeeded) {
        const visible = rowsOut.filter((plan) => plan.group === group && !plan.hidden && bucketOf(rows[plan.index]!) === bucket).sort((x, y) => x.order - y.order)[0]
        if (visible && (blockOrder === undefined || visible.order < blockOrder)) visible.first = true
      }
    }
  }
  return { rows: rowsOut.sort((a, b) => a.index - b.index), runs: blocks }
}

/** Rückwärtskompatibel: nur die Zeilenpläne (Läufe nicht zusammengefasst, nichts ausgeblendet). */
export function planSection(rows: readonly RowInput[], lookup: ProjectLookup, options: PlanOptions = {}): RowPlan[] {
  return planSectionRuns(rows, lookup, { ...options, collapseRuns: false }).rows
}

/** Session-ID aus `data-focus-key` (`inbox:<server>\0<sessionID>`); `undefined`, wenn das Muster nicht passt. */
export function sessionIdOf(focusKey: string | null | undefined): string | undefined {
  if (!focusKey?.startsWith("inbox:")) return undefined
  const key = focusKey.slice("inbox:".length)
  const at = key.lastIndexOf("\0")
  const id = at >= 0 ? key.slice(at + 1) : key
  return id && !id.startsWith("draft:") ? id : undefined
}

/** Name → Projekt-Id nur für eindeutige Namen (zwei Projekte mit demselben Namen ergeben keinen Eintrag). */
export function uniqueNames(projects: readonly { id: string; name: string }[]): Map<string, string> {
  const counts = new Map<string, number>()
  for (const project of projects) counts.set(project.name, (counts.get(project.name) ?? 0) + 1)
  return new Map(projects.filter((project) => counts.get(project.name) === 1).map((project) => [project.name, project.id]))
}
