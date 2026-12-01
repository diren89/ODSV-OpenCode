// Menü für die restliche Navigation der Seitenleiste (Orchestrierung, Token-Verbrauch, Startseite, Automatisierungen, Einstellungen).
// Der Zustand steht als Attribut `data-ueb-nav-open` am <html>; das CSS (inbox-style.ts) blendet danach ein.
// Schließt bei Auswahl eines Eintrags, Escape oder Klick außerhalb.

export const NAV_ATTR = "data-ueb-nav-open"
const ITEMS =
  'button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"], button[aria-label^="Token-Verbrauch"], button[aria-label^="Token usage"], [data-action=vertical-tabs-home], [data-action=vertical-tabs-automations], [data-action=vertical-tabs-settings]'
const TOGGLE = 'button[aria-label^="ODSV-Navigation"]'

let lastPointer = 0

export const navOpen = () => typeof document !== "undefined" && document.documentElement.hasAttribute(NAV_ATTR)

export function setNavOpen(open: boolean) {
  if (typeof document === "undefined") return
  const root = document.documentElement
  if (open) root.setAttribute(NAV_ATTR, "")
  else root.removeAttribute(NAV_ATTR)
  document.querySelector(TOGGLE)?.setAttribute("aria-expanded", String(open))
  // Fokus nur bei Tastaturbedienung in das Menü setzen; nach Mausklick kein Fokusrahmen.
  if (open && Date.now() - lastPointer > 600) queueMicrotask(() => (document.querySelector(ITEMS) as HTMLElement | null)?.focus())
}

export const toggleNav = () => setNavOpen(!navOpen())

/** Schließt das Menü bei Auswahl, Escape und Klick außerhalb. Gibt eine Aufräumfunktion zurück. */
export function watchNavMenu(): () => void {
  if (typeof document === "undefined") return () => {}
  const onClick = (event: MouseEvent) => {
    if (!navOpen()) return
    const target = event.target as Element | null
    if (!target) return
    if (target.closest(TOGGLE)) return
    // Auswahl eines Eintrags oder Klick außerhalb: schließen (die Auswahl selbst läuft normal weiter).
    setNavOpen(false)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !navOpen()) return
    setNavOpen(false)
    ;(document.querySelector(TOGGLE) as HTMLElement | null)?.focus()
  }
  const onPointer = () => {
    lastPointer = Date.now()
  }
  document.addEventListener("pointerdown", onPointer, true)
  document.addEventListener("click", onClick, true)
  document.addEventListener("keydown", onKey, true)
  return () => {
    document.removeEventListener("pointerdown", onPointer, true)
    document.removeEventListener("click", onClick, true)
    document.removeEventListener("keydown", onKey, true)
    setNavOpen(false)
  }
}
