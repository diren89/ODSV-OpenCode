// Startseite der App: Projektliste ohne Unterprojekte und Hilfsläufe.
// Die Zeilen tragen kein Projekt-Attribut, nur die Beschriftung (`[data-slot=home-row-label]`: Anzeigename, bei unbenannten
// Projekten der letzte Ordnername). Deshalb werden Zeilen mit GENAU dem Namen eines Kindes markiert (`data-ueb-child`);
// das CSS (style.ts) blendet sie aus. Nur eindeutige Namen (siehe `hideableNames` in project-tree.ts).
// Hängt an App-Interna (2.4.3): ohne passende Zeilen tut der Beobachter nichts.

export const CHILD_ATTR = "data-ueb-child"
export const COUNT_VAR = "--ueb-hidden-count"
/** Satzteile des Hinweises: vor und nach der Zahl, aus der App-Sprache (z. B. „“ + „ Unterprojekte ausgeblendet“). */
export const TEXT_VARS = { before: "--ueb-hidden-before", after: "--ueb-hidden-after" } as const

const VIEWPORT = "[data-slot=home-projects-viewport]"
// Projektzeile: Container mit data-home-row, der den Knopf mit data-component=home-project-row umschließt.
// (Serverzeilen tragen ebenfalls data-home-row, enthalten aber diesen Knopf nicht.)
const ROW = "[data-home-row]"
const BUTTON = "[data-component=home-project-row]"
const LABEL = "[data-slot=home-row-label]"

/** Welche Zeilen sind zu markieren? Rein: Namen der Zeilen und die ausblendbaren Namen. */
export function pickHidden(labels: readonly string[], hide: ReadonlySet<string>, enabled: boolean): boolean[] {
  return labels.map((label) => enabled && hide.has(label.trim()))
}

export interface Handle {
  /** Neue Namen und Schalter übernehmen (aus dem Projektbaum); `text` = Satzteile des Hinweises. */
  update(hide: ReadonlySet<string>, enabled: boolean, text?: { before: string; after: string }): void
  stop(): void
}

export function watchHomeProjects(): Handle {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return { update() {}, stop() {} }
  let hide: ReadonlySet<string> = new Set()
  let enabled = true

  const scan = () => {
    const viewport = document.querySelector(VIEWPORT)
    if (!viewport) return
    const rows = [...viewport.querySelectorAll(ROW)].filter((row) => row.querySelector(BUTTON))
    const labels = rows.map((row) => row.querySelector(LABEL)?.textContent ?? "")
    const flags = pickHidden(labels, hide, enabled)
    let hidden = 0
    rows.forEach((row, index) => {
      const has = row.hasAttribute(CHILD_ATTR)
      if (flags[index]) {
        hidden++
        if (!has) row.setAttribute(CHILD_ATTR, "")
      } else if (has) row.removeAttribute(CHILD_ATTR)
    })
    // Zahl für den Hinweis am Listenende (CSS-Variable am Viewport; Text kommt per ::after).
    const value = String(hidden)
    if ((viewport as HTMLElement).style.getPropertyValue(COUNT_VAR) !== value) (viewport as HTMLElement).style.setProperty(COUNT_VAR, value)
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
  // Gelesene Änderungen: neue Zeilen und geänderte Beschriftungen. Eigene Attribute (data-ueb-child) lösen keinen neuen Lauf aus.
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  scan()

  return {
    update(next, on, text) {
      hide = next
      enabled = on
      const viewport = document.querySelector(VIEWPORT) as HTMLElement | null
      if (viewport && text) {
        viewport.style.setProperty(TEXT_VARS.before, JSON.stringify(text.before))
        viewport.style.setProperty(TEXT_VARS.after, JSON.stringify(text.after))
      }
      scan()
    },
    stop() {
      observer.disconnect()
      for (const row of document.querySelectorAll(`[${CHILD_ATTR}]`)) row.removeAttribute(CHILD_ATTR)
      const viewport = document.querySelector(VIEWPORT) as HTMLElement | null
      for (const name of [COUNT_VAR, TEXT_VARS.before, TEXT_VARS.after]) viewport?.style.removeProperty(name)
    },
  }
}
