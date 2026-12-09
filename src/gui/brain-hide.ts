// Brain-Chats aus der Inbox ausblenden: Die Zeilen bleiben im DOM der App, bekommen aber das Attribut `data-ueb-brain`; das CSS
// (brain-style.ts) blendet sie aus. Zeile → Sitzung über `data-focus-key` (wie sidebar-groups.ts). Hängt an App-Interna (2.4.6).
import { sessionIdOf } from "../sidebar-groups.ts"

export const BRAIN_ROW_ATTR = "data-ueb-brain"
const ROW = "[data-slot=sidebar-inbox-item]"

/** Reine Entscheidung je Zeile: Attribut setzen, entfernen oder nichts tun. */
export function brainRowAction(sessionID: string | undefined, hidden: ReadonlySet<string>, marked: boolean): "mark" | "unmark" | "none" {
  const should = !!sessionID && hidden.has(sessionID)
  if (should && !marked) return "mark"
  if (!should && marked) return "unmark"
  return "none"
}

export interface BrainHide {
  /** Neue Menge der auszublendenden Sitzungs-Ids; leer = nichts ausblenden. */
  update(hidden: ReadonlySet<string>): void
  stop(): void
}

export function watchBrainRows(): BrainHide {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return { update() {}, stop() {} }
  let hidden: ReadonlySet<string> = new Set()
  const scan = () => {
    for (const row of document.querySelectorAll(ROW)) {
      const action = brainRowAction(sessionIdOf(row.getAttribute("data-focus-key")), hidden, row.hasAttribute(BRAIN_ROW_ATTR))
      if (action === "mark") row.setAttribute(BRAIN_ROW_ATTR, "")
      if (action === "unmark") row.removeAttribute(BRAIN_ROW_ATTR)
    }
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
  // Das eigene Attribut steht nicht im Filter: kein Kreislauf.
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-focus-key"] })
  scan()
  return {
    update(next) {
      hidden = next
      scan()
    },
    stop() {
      observer.disconnect()
      for (const row of document.querySelectorAll(`[${BRAIN_ROW_ATTR}]`)) row.removeAttribute(BRAIN_ROW_ATTR)
    },
  }
}
