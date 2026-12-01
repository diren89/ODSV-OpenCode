// „Aktuell“ in der Inbox-Seitenleiste: hält gerade fertig gewordene Sitzungen fest, solange sie angesehen werden.
// Die App markiert eine Sitzung beim Öffnen als gelesen (Status „ready“), wodurch sie sofort aus „Aktuell“ fiele.
// Hier trägt jede betroffene Zeile das Attribut `data-ueb-current`; das CSS (inbox-style.ts) richtet sich danach.
// Hängt an App-Interna (2.4.3): ohne passende Zeilen tut der Beobachter nichts.

export const ATTR = "data-ueb-current"
export const LEAVE_MS = 2000

export type Action = "mark" | "keep" | "schedule" | "unmark" | "none"

/**
 * Entscheidung für eine Zeile.
 * - fresh: Status ist „Fertig“ oder „Fehlgeschlagen“ (noch ungelesen)
 * - marked: trägt bereits das Attribut
 * - active: ist die gerade angesehene Sitzung
 * - pending: Entfernen ist bereits geplant
 */
export function decide(row: { fresh: boolean; marked: boolean; active: boolean; pending: boolean }): Action {
  if (row.fresh) return row.marked ? "keep" : "mark"
  if (!row.marked) return "none"
  if (row.active) return "keep"
  return row.pending ? "none" : "schedule"
}

const ROW = "[data-slot=sidebar-inbox-item]"

/** Beobachtet die Seitenleiste und pflegt `data-ueb-current`. Gibt eine Aufräumfunktion zurück. */
export function watchInbox(delay = LEAVE_MS): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return () => {}
  const timers = new Map<Element, ReturnType<typeof setTimeout>>()

  const cancel = (row: Element) => {
    clearTimeout(timers.get(row))
    timers.delete(row)
  }

  const scan = () => {
    for (const row of document.querySelectorAll(ROW)) {
      const status = row.getAttribute("data-status")
      const active = row.getAttribute("data-state") === "active"
      const action = decide({
        fresh: status === "done" || status === "failed",
        marked: row.hasAttribute(ATTR),
        active,
        pending: timers.has(row),
      })
      if (action === "mark") row.setAttribute(ATTR, "")
      if (action === "mark" || action === "keep") cancel(row)
      if (action === "schedule") {
        timers.set(
          row,
          setTimeout(() => {
            timers.delete(row)
            // Erneut angewählt? Dann bleibt sie.
            if (row.getAttribute("data-state") !== "active") row.removeAttribute(ATTR)
          }, delay),
        )
      }
    }
    // Zeilen, die nicht mehr im Dokument sind, vergessen.
    for (const row of [...timers.keys()]) if (!row.isConnected) cancel(row)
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
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-status", "data-state"],
  })
  scan()

  return () => {
    observer.disconnect()
    for (const row of [...timers.keys()]) cancel(row)
    for (const row of document.querySelectorAll(`[${ATTR}]`)) row.removeAttribute(ATTR)
  }
}
