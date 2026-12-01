// Anpassungen der App-Seitenleiste (Layout „Inbox“, vertikale Tabs).
// Hängt an internen data-Attributen der App (Stand 2.4.3). Ändert die App ihr Markup,
// greifen die Regeln nicht mehr und die App sieht aus wie ohne Plugin.

export const inboxCss = (currentLabel: string, searchLabel = "Suche") => `
/* 1) „In Arbeit“ direkt unter „Erfordert Aufmerksamkeit“.
   Die App setzt „In Arbeit“ entweder als eigenen Block unten (Standard „Unten angeheftet“)
   oder als Abschnitt über „Archiviert“. Damit beide Fälle gleich sortiert werden, wird der
   innere Scroll-Container aufgelöst und die ganze Inbox scrollt. */
[data-slot=sidebar-inbox] { overflow-y: auto; }
[data-slot=sidebar-inbox] > [data-slot=sidebar-inbox-scroll] { display: contents; }
[data-slot=sidebar-inbox] [aria-labelledby$="-working"],
[data-slot=sidebar-inbox] > [data-slot=sidebar-inbox-working] { order: 1; }
[data-slot=sidebar-inbox] [aria-labelledby$="-recent"],
[data-slot=sidebar-inbox] [aria-labelledby$="-archived"] { order: 2; }
[data-slot=sidebar-inbox] > [data-slot=sidebar-inbox-working] { max-height: none; padding-bottom: 10px; }

/* 2) Seitenleiste als Raster. Navigationsblock und Plugin-Leiste werden aufgelöst (display: contents),
   damit ihre Einträge einzeln platziert werden können:
   Zeile 1 Kopf · Zeile 2 drei Buttons nebeneinander (Suche, Übersicht, Neue Sitzung) · Zeile 3 Inbox (füllt den Rest) ·
   Zeilen 4–8 Menü-Einträge, nur offen (Orchestrierung, Token-Verbrauch, Startseite, Automatisierungen, Einstellungen) · Zeile 9 Menü-Icon · Zeile 10 Wochenverbrauch (week-bar.tsx). */
:has(> [data-slot=sidebar-header]):has([data-slot=vertical-tabs-footer]) {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: auto auto minmax(0, 1fr) auto auto auto auto auto auto auto;
  column-gap: 6px;
}
:has(> [data-slot=sidebar-header]):has([data-slot=vertical-tabs-footer]) > * { grid-column: 1 / -1; }
:has(> [data-slot=sidebar-header]) > div:has(> [data-titlebar-tab-action]),
:has(> [data-slot=sidebar-header]) > [data-slot=vertical-tabs-footer] { display: contents; }
:has(> [data-slot=sidebar-header]) > [data-slot=sidebar-header] { grid-row: 1; }
:has(> [data-slot=sidebar-header]) > :has([data-slot=sidebar-inbox]) { grid-row: 3; min-height: 0; }
[data-slot=vertical-tabs-footer] > [data-slot=titlebar-update] { grid-column: 1 / -1; }

/* Drei Buttons nebeneinander (Suche, Übersicht, Neue Sitzung): gleiche Größe und ein gemeinsamer Zustandssatz.
   Default: Ebene 1 mit feinem Rand, Text gedämpft · Hover: Ebene 2, Text hell ·
   Aktiv (Seite bzw. Dialog offen, gedrückt): Ebene 3 mit kräftigerem Rand, Text hell ·
   Tastaturfokus: Fokusring der App. Die Pill-Hülle der Übersicht wird neutralisiert. */
[data-action=vertical-tabs-search] { grid-column: 1; grid-row: 2; }
[data-slot=vertical-tabs-footer] > [data-slot=titlebar-update]:has(> :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"])) {
  grid-column: 2; grid-row: 2; width: 100%; height: auto; margin: 0; padding: 0;
  border-radius: 8px; background: transparent !important; box-shadow: none;
}
[data-action=vertical-tabs-new-session] { grid-column: 3; grid-row: 2; }

[data-slot=vertical-tabs-footer] :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]),
:is([data-action=vertical-tabs-search], [data-action=vertical-tabs-new-session]) {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
  box-sizing: border-box; width: 100%; height: 52px; margin: 0 0 8px; padding: 6px 4px;
  border-radius: 8px; border: 1px solid var(--v2-border-border-muted, transparent); box-shadow: none;
  background: var(--v2-background-bg-layer-01, transparent) !important;
  color: var(--v2-text-text-muted) !important;
  font-size: 11px; font-weight: 400; line-height: 14px; text-align: center;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]):hover,
:is([data-action=vertical-tabs-search], [data-action=vertical-tabs-new-session]):hover {
  background: var(--v2-background-bg-layer-02, transparent) !important;
  border-color: var(--v2-border-border-base, transparent);
  color: var(--v2-text-text-base) !important;
}
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]):is(:active, [aria-pressed=true], [data-state=pressed]),
:root[data-ueb-overview-open] [data-slot=vertical-tabs-footer] :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]),
:is([data-action=vertical-tabs-search], [data-action=vertical-tabs-new-session]):is(:active, [aria-pressed=true], [data-state=pressed], [aria-expanded=true]) {
  background: var(--v2-background-bg-layer-03, transparent) !important;
  border-color: var(--v2-border-border-strong, transparent);
  color: var(--v2-text-text-base) !important;
}
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]):focus-visible,
:is([data-action=vertical-tabs-search], [data-action=vertical-tabs-new-session]):focus-visible {
  outline: 2px solid var(--v2-border-border-focus); outline-offset: 1px;
}
/* Inhalt: Icon (16 px) über Text, eine Zeile, Kürzel ausblenden. */
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]) svg,
:is([data-action=vertical-tabs-search], [data-action=vertical-tabs-new-session]) > svg { width: 16px; height: 16px; flex: none; }
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]) > span:first-child { order: 0; width: 16px; height: 16px; margin: 0; }
[data-action=vertical-tabs-new-session] > div,
[data-action=vertical-tabs-search] > div,
[data-action=vertical-tabs-search] > span.ms-auto { display: none; }
:is([data-action=vertical-tabs-search], [data-action=vertical-tabs-new-session]) > span,
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]) > [data-slot=titlebar-update-label] {
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
/* Die App blendet das Label einer Pill nur bei Hover ein (opacity 0, verschoben) – hier immer sichtbar. */
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]) > [data-slot=titlebar-update-label] {
  order: 1; margin: 0; opacity: 1; translate: none; transform: none;
  font-size: 11px; font-weight: 400; color: inherit;
}

/* „Sitzungen durchsuchen“ heißt „Suche“ (sichtbarer Text; Bedienname und Kurzbefehl bleiben). */
[data-action=vertical-tabs-search] > span.truncate { font-size: 0; }
[data-action=vertical-tabs-search] > span.truncate::before { content: ${JSON.stringify(searchLabel)}; font-size: 11px; }

/* 3) Restliche Navigation (Startseite, Automatisierungen, Einstellungen) als Menü am unteren Ende.
   Geschlossen ausgeblendet; offen (html[data-ueb-nav-open], gesetzt von nav-menu.ts) als schlichte Zeilen ohne
   eigene Fläche direkt über dem Menü-Icon, mit einer Trennlinie darüber. */
[data-slot=vertical-tabs-footer] > [data-slot=titlebar-update]:has(> :is(button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"])) { grid-row: 4; }
[data-slot=vertical-tabs-footer] > [data-slot=titlebar-update]:has(> :is(button[aria-label^="Token-Verbrauch"], button[aria-label^="Token usage"])) { grid-row: 5; }
/* Volle Breite: Die Einträge sind über display: contents Rasterelemente, die Regel „> *“ erreicht sie nicht. */
:is([data-action=vertical-tabs-home], [data-action=vertical-tabs-automations], [data-action=vertical-tabs-settings]) { grid-column: 1 / -1; width: 100%; min-width: 0; }
[data-action=vertical-tabs-home] { grid-row: 6; }
[data-action=vertical-tabs-automations] { grid-row: 7; }
[data-action=vertical-tabs-settings] { grid-row: 8; }
:root:not([data-ueb-nav-open]) :is([data-action=vertical-tabs-home], [data-action=vertical-tabs-automations], [data-action=vertical-tabs-settings]),
:root:not([data-ueb-nav-open]) [data-slot=vertical-tabs-footer] > [data-slot=titlebar-update]:has(> :is(button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"], button[aria-label^="Token-Verbrauch"], button[aria-label^="Token usage"])) { display: none; }
/* Token-Verbrauch im Menü wie die Navigationszeilen der App: Icon, Text, keine Fläche. */
[data-slot=vertical-tabs-footer] > [data-slot=titlebar-update]:has(> :is(button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"], button[aria-label^="Token-Verbrauch"], button[aria-label^="Token usage"])) { width: 100%; height: 28px; margin: 0; border-radius: 6px; background: transparent; }
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"], button[aria-label^="Token-Verbrauch"], button[aria-label^="Token usage"]) {
  justify-content: flex-start; gap: 8px; height: 28px; padding-inline: 8px; border-radius: 6px;
  background: transparent; color: var(--v2-text-text-faint); font-size: 13px;
}
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"], button[aria-label^="Token-Verbrauch"], button[aria-label^="Token usage"]):hover { color: var(--v2-text-text-base); background: var(--v2-overlay-simple-overlay-hover, transparent); }
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"], button[aria-label^="Token-Verbrauch"], button[aria-label^="Token usage"]) > span:first-child { order: 0; width: 16px; height: 16px; margin: 0; }
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"], button[aria-label^="Token-Verbrauch"], button[aria-label^="Token usage"]) svg { width: 16px; height: 16px; }
[data-slot=vertical-tabs-footer] :is(button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"], button[aria-label^="Token-Verbrauch"], button[aria-label^="Token usage"]) > [data-slot=titlebar-update-label] {
  order: 1; margin: 0; opacity: 1; translate: none; transform: none; font-size: 13px; font-weight: 400; color: inherit;
}
:root[data-ueb-nav-open] [data-slot=vertical-tabs-footer] > [data-slot=titlebar-update]:has(> :is(button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"])) {
  margin-top: 8px; border-top: 1px solid var(--v2-border-border-muted, transparent); border-radius: 0; padding-top: 6px; height: 34px;
}
/* Menü-Icon (TitlebarItem „ODSV-Navigation“): ganz unten, nur Icon, links bündig. */
[data-slot=vertical-tabs-footer] > [data-slot=titlebar-update]:has(> button[aria-label^="ODSV-Navigation"]) {
  grid-column: 1; grid-row: 9; width: 28px; height: 28px; margin: 6px 0 4px; border-radius: 6px; background: transparent;
}
[data-slot=vertical-tabs-footer] button[aria-label^="ODSV-Navigation"] {
  justify-content: center; width: 28px; height: 28px; padding: 0; border-radius: 6px; background: transparent; color: var(--v2-icon-icon-muted);
}
[data-slot=vertical-tabs-footer] button[aria-label^="ODSV-Navigation"]:hover,
:root[data-ueb-nav-open] [data-slot=vertical-tabs-footer] button[aria-label^="ODSV-Navigation"] {
  background: var(--v2-overlay-simple-overlay-hover, transparent); color: var(--v2-text-text-base);
}
[data-slot=vertical-tabs-footer] button[aria-label^="ODSV-Navigation"] > [data-slot=titlebar-update-label] { display: none; }
[data-slot=vertical-tabs-footer] button[aria-label^="ODSV-Navigation"] > span:first-child { margin: 0; width: 16px; height: 16px; }

/* Wochenverbrauch (week-bar.tsx): eigener Knoten im Footer, ganz unten über die volle Breite. */
[data-slot=vertical-tabs-footer] > [data-ueb-week] { grid-column: 1 / -1; grid-row: 10; min-width: 0; }

/* 4) Abschnitte klar trennen: Abstand, Trennlinie, kräftigere Überschrift mit Farbmarke. */
[data-slot=sidebar-inbox] [role=group] {
  margin-top: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--v2-border-border-base, var(--v2-border-border-muted));
}
[data-slot=sidebar-inbox-working] > span[aria-hidden=true]:first-child { display: none; }
[data-slot=sidebar-inbox] :is([id$="-drafts"], [id$="-needs"], [id$="-working"], [id$="-recent"], [id$="-archived"]) {
  height: 22px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--v2-text-text-base);
}
[data-slot=sidebar-inbox] :is([id$="-needs"], [id$="-working"], [id$="-recent"], [id$="-archived"])::before {
  content: "";
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--v2-icon-icon-faint, currentColor);
}
[data-slot=sidebar-inbox] [id$="-needs"]::before { background: var(--v2-state-fg-warning); }
[data-slot=sidebar-inbox] [id$="-working"]::before { background: var(--v2-state-fg-info); }

/* 5) Statusanzeige (Aktivitätsring / Punkt) nach vorne: links in die Spalte unter dem Projekt-Avatar. */
[data-slot=sidebar-inbox-item] :is([data-component=activity-ring], span.rounded-full[aria-hidden=true]) {
  position: absolute;
  top: 50%;
  translate: 0 -50%;
}
[data-slot=sidebar-inbox-item] [data-component=activity-ring] {
  inset-inline-start: 1px;
  width: 14px;
  height: 14px;
  color: var(--v2-state-fg-info);
}
[data-slot=sidebar-inbox-item] span.rounded-full[aria-hidden=true] { inset-inline-start: 4px; }

/* 6) „Zuletzt“ und „Archiviert“ ans untere Ende der Inbox, direkt über den Navigationsblock.
   Der erste der beiden (Zuletzt, sonst Archiviert) schiebt sich per margin-top:auto nach unten;
   läuft die Liste über, ist der Abstand 0 und alles scrollt normal. */
[data-slot=sidebar-inbox] [aria-labelledby$="-recent"],
[data-slot=sidebar-inbox] [aria-labelledby$="-archived"]:not([aria-labelledby$="-recent"] ~ [aria-labelledby$="-archived"]) {
  margin-top: auto;
}

/* 7) Abschnitt „Aktuell“ über „Zuletzt“: gerade fertig gewordene (Fertig/Fehlgeschlagen, noch ungelesen).
   Die App führt sie in „Zuletzt“; die Zeilen werden innerhalb der Gruppe nach vorn sortiert und
   bekommen eine eigene Überschrift. Welche Zeilen dazugehören, setzt inbox-current.ts per
   data-ueb-current (bleibt, solange die Sitzung angesehen wird, und fällt 2 s nach dem Abwählen weg). */
[data-slot=sidebar-inbox] [aria-labelledby$="-recent"]:has([data-ueb-current]) > div:not([id]) { display: contents; }
[data-slot=sidebar-inbox] [aria-labelledby$="-recent"]:has([data-ueb-current]) {
  gap: 2px;
}
[data-slot=sidebar-inbox] [aria-labelledby$="-recent"]:has([data-ueb-current])::before {
  content: ${JSON.stringify(currentLabel)};
  order: 0;
  display: flex;
  align-items: center;
  height: 22px;
  margin-bottom: 6px;
  padding-inline: 8px 8px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--v2-text-text-base);
  /* Farbmarke wie bei den anderen Abschnitten (grün = fertig) */
  background: radial-gradient(circle at 11px 50%, var(--v2-state-fg-success) 3px, transparent 3.5px);
  padding-inline-start: 20px;
}

[data-slot=sidebar-inbox] [aria-labelledby$="-recent"]:has([data-ueb-current]) [id$="-recent"] {
  order: 2;
  margin-top: 12px;
  padding-top: 10px;
  height: 32px;
  border-top: 1px solid var(--v2-border-border-base, var(--v2-border-border-muted));
  border-radius: 0;
}
[data-slot=sidebar-inbox] [aria-labelledby$="-recent"]:has([data-ueb-current]) [data-slot=sidebar-inbox-item] { order: 3; }
/* Nach der allgemeinen Zeilenregel und spezifischer, damit sie gewinnt. */
[data-slot=sidebar-inbox] [aria-labelledby$="-recent"]:has([data-ueb-current]) [data-slot=sidebar-inbox-item][data-ueb-current] { order: 1; }
[data-slot=sidebar-inbox] [aria-labelledby$="-recent"]:has([data-ueb-current]) > :not([id]):not([data-slot]):last-child { order: 4; }
`
