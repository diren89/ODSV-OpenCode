// Feinschliff, der nur greift, wenn das ODSV-Theme aktiv ist.
// Die App setzt am <html> `data-theme="<Plugin-Id>:<Theme-Id>"` und `data-color-scheme="dark|light"`.
// Ist ein anderes Theme aktiv, passt kein Selektor und nichts ändert sich.
// Werte: ODSV tokens.flat.json (radius.card-sm 20px, font.tracking.eyebrow 0.2em, font.size.eyebrow 11,5px,
// text.secondary #CCCCCC dunkel / #3A3A3C hell, accent #FFE94D dunkel / #6B5800 hell).

export const ODSV_THEME_ID = "uebersicht:odsv"
const ON = `:root[data-theme="${ODSV_THEME_ID}"]`

// Hängt an App-Interna (2.4.3): ändert die App das Merkmal, bleibt es beim reinen Theme.
export const odsvCss = `
${ON} { --odsv-radius-card-sm: 20px; --odsv-radius-pill: 999px; --odsv-eyebrow-size: 11.5px; --odsv-eyebrow-tracking: .2em; }
${ON}[data-color-scheme=dark] { --odsv-text-secondary: #CCCCCC; --odsv-accent: #FFE94D; }
${ON}[data-color-scheme=light] { --odsv-text-secondary: #3A3A3C; --odsv-accent: #6B5800; }

/* Übersicht-Dialog: Karten, Chips als Pillen, Abschnittsköpfe als Eyebrow. */
${ON} .uebersicht-card { border-radius: var(--odsv-radius-card-sm); padding: 14px; }
${ON} .uebersicht-chip { border-radius: var(--odsv-radius-pill); }
${ON} .uebersicht-block-name {
  font-size: var(--odsv-eyebrow-size); font-weight: 500; letter-spacing: var(--odsv-eyebrow-tracking);
  text-transform: uppercase; color: var(--odsv-text-secondary);
}
${ON} .uebersicht-empty { border-radius: var(--odsv-radius-card-sm); }

/* Orchestrierung: Kacheln mit Karten-Radius, Chips als Pillen, Köpfe der Kacheln als Eyebrow. */
${ON} .uebersicht-tile { border-radius: var(--odsv-radius-card-sm); }
${ON} .uebersicht-orch-chip, ${ON} .uebersicht-orch-seg, ${ON} .uebersicht-tile-tag { border-radius: var(--odsv-radius-pill); }
${ON} .uebersicht-tile-status { font-size: var(--odsv-eyebrow-size); font-weight: 500; letter-spacing: .12em; text-transform: uppercase; }
${ON} .uebersicht-tile[data-status=running] .uebersicht-tile-status, ${ON} .uebersicht-ring[data-status=running] { color: var(--v2-state-fg-info); }

/* Subagenten in der Seitenleiste: Schalter wie Eyebrow, Agent als Pille-Text; Status in Info-Farbe, nicht gelb. */
${ON} .uebersicht-sub-toggle { letter-spacing: .04em; }
${ON} .uebersicht-sub-agent { letter-spacing: .02em; }
${ON} .uebersicht-sub-list .uebersicht-ring[data-status=running], ${ON} .uebersicht-sub-toggle .uebersicht-ring[data-status=running] { background: var(--v2-state-fg-info); }

/* „Läuft“ in Info-Farbe (Chip, Punkt, Aktivitätsring in der Seitenleiste). Gelb bleibt dem Fokus und dem Übersichts-Button vorbehalten. */
${ON} .uebersicht-chip[data-kind=running] { color: var(--v2-state-fg-info); }
${ON} .uebersicht-dot[data-status=running] { background: var(--v2-state-fg-info); }
${ON} [data-slot=sidebar-inbox-item] [data-component=activity-ring] { color: var(--v2-state-fg-info); }

/* Wochenverbrauch: Die Füllung ist das eine gelbe Element der Seitenleiste (nur im Soll und darüber; Warnung/Gefahr behalten ihre Statusfarbe). */
${ON} .uebersicht-week:is([data-status=ok], [data-status=ahead]) .uebersicht-week-fill { background: var(--odsv-accent); }
${ON} .uebersicht-week-track { border-radius: var(--odsv-radius-pill); }
${ON} .uebersicht-week-fill { border-radius: var(--odsv-radius-pill); }

/* Übersichts-Button: Zustände wie Suche und Neue Sitzung (inbox-style.ts); Gelb nur über den Fokusring der App. */
`
