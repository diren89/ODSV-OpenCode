// Seitenleiste (Inbox): Zeilen nach Projekt ordnen und beschriften. Die Zeilen bleiben die der App; hier gibt es nur
// Attribute und Inline-`order`. Die Logik steht in sidebar-groups.ts (rein), die Gestaltung in inbox-style.ts.
//
// Warum Attribute statt eigener Knoten: Die App ersetzt beim Neu-Rendern die Kinder des Zeilencontainers; eingefügte
// Überschriftenknoten gingen dabei verloren. Ein `::before` an der ersten Zeile einer Gruppe (Attribut
// `data-ueb-group-head`) bleibt dagegen bei der Zeile.
//
// Hängt an App-Interna (2.4.4): ohne passende Zeilen tut der Beobachter nichts.
import { planSectionRuns, sessionIdOf, type ProjectLookup, type RowInput, type PlanOptions, type RunBlock } from "../sidebar-groups.ts"

export const HEAD_ATTR = "data-ueb-group-head"
export const RUN_ATTR = "data-ueb-run"
export const GROUP_ATTR = "data-ueb-group"
/** Am Projektnamen-Span (Zeile 2): `attr()` im CSS liest am Besitzer des Pseudo-Elements. */
export const RUN_LABEL_ATTR = "data-ueb-run-label"
/** Zeile ist ein Lauf (Kinderprojekt) unter dem Lauf-Aufklapper; eingeklappt zusätzlich `data-ueb-run-hidden`. */
export const RUN_ROW_ATTR = "data-ueb-run-row"
export const RUN_HIDDEN_ATTR = "data-ueb-run-hidden"
export const SECTION_ATTR = "data-ueb-section"

const SECTION = "[data-slot=sidebar-inbox] [role=group]"
const ROW = "[data-slot=sidebar-inbox-item]"
// Projektname = Zeile 2 der Zeile (der Span in der eingerückten Zeile `ps-6`). NICHT der erste `span.truncate`: Das ist der
// Sitzungstitel in Zeile 1 (gleiche Klasse). Fehlgriff in 0.5.8: Titel wurde durch „Hauptprojekt › Lauf“ ersetzt.
const PROJECT_LABEL = ":scope > span.ps-6 span.truncate"
/** Aktuell: gesetzt von inbox-current.ts. */
const CURRENT = "data-ueb-current"

export interface Source {
  lookup: ProjectLookup
  options: PlanOptions
  /**
   * `groups`: nach Projekt gruppieren (Reihenfolge, Überschriften, Lauf-Beschriftung).
   * `order`: nur Reihenfolge-Werte setzen (ohne Gruppen), damit eigene Knoten (Subagenten) direkt unter ihrer Zeile stehen.
   * `off`: nichts setzen, Attribute entfernen.
   */
  mode: "off" | "order" | "groups"
}

/** Wird nach jedem Durchlauf aufgerufen (die Subagenten-Knoten brauchen die frischen Order-Werte der Zeilen). */
export interface Hooks {
  /** Nach jedem Durchlauf; `blocks` = Lauf-Aufklapper je Abschnitt (Abschnittsknoten → Blöcke). */
  after?: (blocks: ReadonlyMap<Element, readonly RunBlock[]>) => void
}

const NO_LOOKUP: ProjectLookup = { projectOf: () => undefined, mainOf: (id) => id, isHelper: () => false, nameOf: () => undefined }

export interface Handle {
  /** Neue Quelle (Projektbaum, Schalter) übernehmen und neu ordnen. */
  update(source: Source): void
  stop(): void
}

const clean = (row: Element) => {
  row.querySelector(PROJECT_LABEL)?.removeAttribute(RUN_LABEL_ATTR)
  row.removeAttribute(HEAD_ATTR)
  row.removeAttribute(RUN_ATTR)
  row.removeAttribute(GROUP_ATTR)
  row.removeAttribute(RUN_ROW_ATTR)
  row.removeAttribute(RUN_HIDDEN_ATTR)
  ;(row as HTMLElement).style.removeProperty("order")
}

/** Schlüssel des Abschnitts aus `aria-labelledby` (`<id>-needs`, `-working`, `-recent`, `-archived`, `-drafts`). */
export function sectionKey(section: Element): string {
  const label = section.getAttribute("aria-labelledby") ?? ""
  const match = /-(needs|working|recent|archived|drafts|pinned|list)$/.exec(label)
  return match ? match[1]! : label || "section"
}

export function watchSidebarGroups(initial: Source, hooks: Hooks = {}): Handle & { scan(): void } {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return { update() {}, stop() {}, scan() {} }
  let source = initial

  const scan = () => {
    const blocks = new Map<Element, readonly RunBlock[]>()
    for (const section of document.querySelectorAll(SECTION)) {
      const rows = [...section.querySelectorAll(ROW)] as HTMLElement[]
      if (rows.length === 0) continue
      if (source.mode === "off") {
        rows.forEach(clean)
        continue
      }
      const key = sectionKey(section)
      const inputs: RowInput[] = rows.map((row, index) => ({
        index,
        sessionID: sessionIdOf(row.getAttribute("data-focus-key")),
        label: row.querySelector(PROJECT_LABEL)?.textContent ?? undefined,
        // „Aktuell“ gibt es nur im Abschnitt „Zuletzt“ (inbox-current markiert zwar jede frisch fertige Zeile, das CSS zeigt den
        // Bereich aber nur dort). In anderen Abschnitten – v. a. „In Arbeit“ – zählt die Markierung nicht, sonst würden Läufe dort
        // nie eingeklappt und bekämen eine eigene Überschrift.
        current: key === "recent" && row.hasAttribute(CURRENT),
        status: row.getAttribute("data-status") ?? undefined,
      }))
      const planned = planSectionRuns(inputs, source.mode === "groups" ? source.lookup : NO_LOOKUP, source.mode === "groups" ? { ...source.options, section: key } : { collapseRuns: false })
      blocks.set(section, planned.runs)
      for (const item of planned.rows) {
        const row = rows[item.index]!
        const order = String(item.order)
        if (row.style.getPropertyValue("order") !== order) row.style.setProperty("order", order)
        if (row.getAttribute(GROUP_ATTR) !== item.group) row.setAttribute(GROUP_ATTR, item.group)
        if (item.isRun) {
          if (!row.hasAttribute(RUN_ROW_ATTR)) row.setAttribute(RUN_ROW_ATTR, "")
        } else if (row.hasAttribute(RUN_ROW_ATTR)) row.removeAttribute(RUN_ROW_ATTR)
        if (item.hidden) {
          if (!row.hasAttribute(RUN_HIDDEN_ATTR)) row.setAttribute(RUN_HIDDEN_ATTR, "")
        } else if (row.hasAttribute(RUN_HIDDEN_ATTR)) row.removeAttribute(RUN_HIDDEN_ATTR)
        if (item.first) {
          if (row.getAttribute(HEAD_ATTR) !== item.head) row.setAttribute(HEAD_ATTR, item.head)
        } else if (row.hasAttribute(HEAD_ATTR)) row.removeAttribute(HEAD_ATTR)
        const label = row.querySelector(PROJECT_LABEL)
        if (item.run) {
          if (row.getAttribute(RUN_ATTR) !== item.run) row.setAttribute(RUN_ATTR, item.run)
          if (label && label.getAttribute(RUN_LABEL_ATTR) !== item.run) label.setAttribute(RUN_LABEL_ATTR, item.run)
        } else {
          if (row.hasAttribute(RUN_ATTR)) row.removeAttribute(RUN_ATTR)
          if (label?.hasAttribute(RUN_LABEL_ATTR)) label.removeAttribute(RUN_LABEL_ATTR)
        }
      }
    }
    hooks.after?.(blocks)
  }

  let queued = false
  const observer = new MutationObserver(() => {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      scan()
    })
  })
  // Neue/entfernte Zeilen, Statuswechsel (Zeilen wandern zwischen Abschnitten) und „aktuell“-Markierungen.
  // Die eigenen Attribute (data-ueb-group*, data-ueb-run) und `style` stehen nicht im Filter: kein Kreislauf.
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-status", "data-state", CURRENT, "data-focus-key"] })
  scan()

  return {
    scan,
    update(next) {
      source = next
      scan()
    },
    stop() {
      observer.disconnect()
      for (const row of document.querySelectorAll(ROW)) clean(row)
    },
  }
}
