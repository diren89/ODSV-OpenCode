export const css = `
/* Dialog größer als x-large (880×680): stabiler Anker ist unser Rahmen .uebersicht-frame → Host-Container [data-slot=dialog-container]. Greift die App-Struktur nicht mehr, bleibt es bei x-large. */
[data-component=dialog-v2][data-size=x-large]:has(.uebersicht-frame) [data-slot=dialog-container] { --dialog-height: min(860px, calc(100vh - 96px), 88vh); width: min(1280px, 92vw); }
.uebersicht-frame { display: flex; flex: 1 1 auto; flex-direction: column; width: 100%; min-height: 0; }
/* max-height als Netz, falls der Host dem Inhalt keine feste Höhe gibt (Dialoghöhe minus Kopf und Fuß). */
.uebersicht { display: flex; flex: 1 1 auto; flex-direction: column; gap: 20px; min-height: 0; max-height: calc(min(680px, 100vh - 96px) - 150px); overflow-y: auto; padding: 12px 10px; }
[data-component=dialog-v2][data-size=x-large]:has(.uebersicht-frame) .uebersicht { max-height: calc(min(860px, 88vh, 100vh - 96px) - 150px); }
.uebersicht-section { display: flex; flex-direction: column; gap: 4px; }
.uebersicht-head { display: flex; align-items: center; gap: 8px; padding: 0 8px 4px; font-size: 12px; font-weight: 500; color: var(--v2-text-text-muted, var(--text-weak)); }
.uebersicht-head-name { color: var(--v2-text-text-base, var(--text-strong)); font-size: 13px; }
.uebersicht-avatar { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 6px; font-size: 11px; font-weight: 600; background: var(--v2-background-bg-layer-02, var(--surface-raised-base)); color: var(--v2-text-text-base, var(--text-base)); flex: none; }
.uebersicht-count { margin-inline-start: auto; color: var(--v2-text-text-faint, var(--text-weaker)); font-weight: 400; }
.uebersicht-count[data-warn] { color: var(--v2-state-fg-warning, var(--icon-warning-base)); font-weight: 500; }
.uebersicht-row { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 8px; border: 0; border-radius: 8px; background: transparent; color: var(--v2-text-text-base, var(--text-base)); font: inherit; font-size: 13px; text-align: start; cursor: pointer; }
.uebersicht-row:hover, .uebersicht-row:focus-visible { background: var(--v2-background-bg-layer-03, var(--surface-raised-base-hover)); }
.uebersicht-row:focus-visible { outline: 2px solid var(--v2-border-border-focus, var(--border-weak-focus)); outline-offset: -2px; }
.uebersicht-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uebersicht-sub { flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--v2-text-text-faint, var(--text-weaker)); }
.uebersicht-time { flex: none; font-size: 12px; color: var(--v2-text-text-faint, var(--text-weaker)); font-variant-numeric: tabular-nums; }
.uebersicht-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: transparent; box-shadow: inset 0 0 0 1.5px var(--v2-icon-icon-faint, var(--text-weaker)); }
.uebersicht-dot[data-status] { box-shadow: none; }
.uebersicht-dot[data-status="idle"] { background: transparent; box-shadow: inset 0 0 0 1.5px var(--v2-icon-icon-faint, var(--text-weaker)); }
.uebersicht-dot[data-status="waiting"] { background: var(--v2-state-fg-warning, var(--icon-warning-base)); opacity: 1; }
.uebersicht-dot[data-status="running"] { background: var(--v2-state-fg-info, var(--icon-info-base)); opacity: 1; animation: uebersicht-pulse 1.6s ease-in-out infinite; }
.uebersicht-dot[data-status="unread"] { background: var(--v2-state-fg-success, var(--icon-success-base)); opacity: 1; }
.uebersicht-menu { display: inline-flex; flex: none; }
.uebersicht-menu[data-push] { margin-inline-start: auto; }
.uebersicht-block { display: flex; flex-direction: column; gap: 8px; }
.uebersicht-block-head { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid var(--v2-border-border-muted, var(--border-weak-base)); padding-bottom: 2px; }
.uebersicht-toggle { display: flex; flex: 1; min-width: 0; align-items: center; gap: 8px; padding: 4px 8px; border: 0; border-radius: 8px; background: transparent; color: var(--v2-text-text-muted, var(--text-weak)); font: inherit; font-size: 12px; text-align: start; cursor: pointer; }
.uebersicht-toggle:hover, .uebersicht-toggle:focus-visible { background: var(--v2-background-bg-layer-03, var(--surface-raised-base-hover)); }
.uebersicht-toggle:focus-visible { outline: 2px solid var(--v2-border-border-focus, var(--border-weak-focus)); outline-offset: -2px; }
.uebersicht-toggle .uebersicht-count { margin-inline-start: 0; }
.uebersicht-toggle .uebersicht-sub { max-width: none; }
.uebersicht-block-name { color: var(--v2-text-text-base, var(--text-strong)); font-size: 13px; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uebersicht-projects { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); grid-auto-rows: 1fr; gap: 12px; align-items: stretch; }
.uebersicht-empty { padding: 10px 12px; border: 1px dashed var(--v2-border-border-muted, var(--border-weak-base)); border-radius: 8px; }
.uebersicht-block { position: relative; border-radius: 10px; }
.uebersicht-block[data-over] { background: color-mix(in srgb, var(--v2-state-fg-info, var(--icon-info-base)) 8%, transparent); outline: 2px dashed var(--v2-state-fg-info, var(--icon-info-base)); outline-offset: 4px; }
.uebersicht-block[data-dragging] { opacity: .45; }
.uebersicht-block[data-drop=before]::before, .uebersicht-block[data-drop=after]::after { content: ""; position: absolute; inset-inline: 0; height: 3px; border-radius: 2px; background: var(--v2-state-fg-info, var(--icon-info-base)); }
.uebersicht-block[data-drop=before]::before { top: -10px; }
.uebersicht-block[data-drop=after]::after { bottom: -10px; }
.uebersicht-grip { display: inline-flex; flex: none; align-items: center; padding: 4px; border-radius: 6px; color: var(--v2-icon-icon-faint, var(--text-weaker)); cursor: grab; }
.uebersicht-grip:hover { color: var(--v2-text-text-base, var(--text-base)); background: var(--v2-background-bg-layer-03, var(--surface-raised-base-hover)); }
.uebersicht-grip:active, .uebersicht-card-head:active { cursor: grabbing; }

/* Token-Verbrauch (Inhalt in .odsv-scope; ODSV-Komponenten kommen aus der gescopten ODSV-CSS) */
.uebersicht-usage { gap: 16px; }
.uebersicht-usage-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.uebersicht-usage-spacer { flex: 1 1 auto; }
.uebersicht-budget-card { border-color: var(--odsv-color-border-strong, var(--v2-border-border-strong)); }
.uebersicht-budget-field { display: flex; align-items: center; gap: 6px; min-width: 0; }
.uebersicht-budget-field > :first-child { flex: 1; min-width: 0; }
.uebersicht-budget-mini { display: flex; flex-direction: column; gap: 6px; }
.uebersicht-budget-mini .uebersicht-week-track { display: block; }
.uebersicht-budget-card .uebersicht-week-fill { background: var(--odsv-color-text-muted); }
.uebersicht-budget-card [data-status=ahead] .uebersicht-week-fill { background: var(--odsv-color-status-info-text); }
.uebersicht-budget-card [data-status=near] .uebersicht-week-fill { background: var(--odsv-color-status-warning-text); }
.uebersicht-budget-card [data-status=over] .uebersicht-week-fill { background: var(--odsv-color-status-danger-text); }
.uebersicht-budget-card .uebersicht-week-pace { background: var(--odsv-color-text-primary); }
.uebersicht-usage-select { min-width: 200px; max-width: 320px; }
.uebersicht-usage-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 1100px) { .uebersicht-usage-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
/* Kompakte Kennzahlen: weniger Innenabstand, kleinerer Wert, Trend in einer Zeile. */
.uebersicht-usage .odsv-kpi { gap: 2px; padding: 10px 12px; border-radius: 14px; }
.uebersicht-usage .odsv-kpi__label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* Zusatz „geschätzt“: eigene Zeile unter dem Kostenwert, in Größe und Farbe der Einheit (wie „Tokens“). */
.uebersicht-usage .uebersicht-usage-estimate {
  flex-basis: 100%; font-family: var(--odsv-font-family-text); font-size: var(--odsv-font-size-15, 15px);
  font-weight: var(--odsv-font-weight-medium, 500); line-height: 20px; letter-spacing: 0;
  color: var(--odsv-color-text-muted); white-space: nowrap; cursor: help;
}
.uebersicht-usage .odsv-kpi__value { font-size: 22px; line-height: 28px; }
.uebersicht-usage .odsv-kpi__row { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* Diagramme im Raster, kompakte Karten. */
.uebersicht-usage-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.uebersicht-usage-grid > :last-child:nth-child(odd) { grid-column: 1 / -1; }
.uebersicht-usage .odsv-chart { gap: 8px; padding: 12px 14px; border-radius: 16px; }
.uebersicht-usage .odsv-chart__title { font-size: 14px; line-height: 18px; }
.uebersicht-usage .odsv-chart__subtitle { margin-top: 2px; font-size: 12px; }
.uebersicht-usage .odsv-chart .odsv-eyebrow { margin: 0 0 2px; font-size: 10px; }
.uebersicht-usage .odsv-chart__footer { font-size: 11px; }
.uebersicht-usage .odsv-legend { gap: 4px 10px; font-size: 12px; }
.uebersicht-usage-stack { display: flex; flex-direction: column; gap: 10px; padding-top: 8px; }
.uebersicht-usage-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.uebersicht-usage-arrow { display: inline-flex; }
.uebersicht-usage-arrow[data-dir=down] { transform: rotate(180deg); }
.uebersicht-usage-expand { display: inline-flex; vertical-align: middle; margin-inline-end: 4px; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; border-radius: 4px; }
.uebersicht-usage-expand:focus-visible { outline: 2px solid var(--odsv-color-focus-ring, currentColor); outline-offset: 2px; }
.uebersicht-usage-subrow > th { padding-inline-start: 36px; font-weight: 400; }
.uebersicht-usage-sub { color: var(--odsv-color-text-muted); }
.uebersicht-usage-link { border: 0; background: none; padding: 0; color: inherit; font: inherit; text-align: start; text-decoration: underline; text-decoration-color: var(--odsv-color-border-strong); text-underline-offset: 3px; cursor: pointer; }
.uebersicht-usage-link:hover { text-decoration-color: currentColor; }
.uebersicht-usage-link:focus-visible { outline: 2px solid var(--odsv-color-focus-ring, currentColor); outline-offset: 2px; border-radius: 4px; }

/* Orchestrierung: fast fensterfüllender Dialog (größer als die Übersicht) */
/* Abstand zum Fensterrand: oben Platz für Titelleiste und Ampel-Knöpfe (macOS), sonst 16 px. Nie breiter/höher als das Fenster. */
[data-component=dialog-v2][data-size=x-large]:has(.uebersicht-orch-frame) [data-slot=dialog-container] {
  --orch-h: min(940px, calc(100vh - 72px));
  --dialog-height: var(--orch-h);
  width: min(1680px, calc(100vw - 32px)); max-width: calc(100vw - 32px);
  height: var(--orch-h); max-height: var(--orch-h);
  margin: 48px 0 16px; align-self: center;
}
[data-component=dialog-v2][data-size=x-large]:has(.uebersicht-orch-frame) .uebersicht-frame { min-height: 0; }
.uebersicht-orch { display: flex; flex-direction: column; gap: 8px; flex: 1 1 auto; min-width: 0; min-height: 0; height: calc(min(940px, 100vh - 72px) - 150px); padding: 8px 12px 4px; box-sizing: border-box; }
/* Kleine Fenster: Kopftext kürzen, Leiste umbrechen, Kacheln dürfen nicht über den Rand wachsen. */
[data-component=dialog-v2]:has(.uebersicht-orch-frame) [data-slot=dialog-container] :is(h1, h2, p) { min-width: 0; max-width: 100%; }
.uebersicht-orch-frame, .uebersicht-orch-area, .uebersicht-orch-cell, .uebersicht-tile { max-width: 100%; }
@media (max-width: 1000px), (max-height: 700px) {
  [data-component=dialog-v2]:has(.uebersicht-orch-frame) [data-slot=dialog-container] { --orch-h: calc(100vh - 64px); margin-top: 44px; }
  .uebersicht-orch { height: calc(100vh - 64px - 120px); padding: 4px 8px; }
  .uebersicht-orch-keys, .uebersicht-orch-hint { display: none; }
  .uebersicht-orch-chip, .uebersicht-orch-seg { padding: 2px 8px; font-size: 12px; }
  .uebersicht-tile-meta { gap: 2px 8px; }
  .uebersicht-tile-title { font-size: 12px; }
}
.uebersicht-orch-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.uebersicht-orch-groups { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.uebersicht-orch-chip, .uebersicht-orch-seg { display: inline-flex; align-items: center; gap: 6px; box-sizing: border-box; height: 28px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--v2-border-border-muted, transparent); background: transparent; color: var(--v2-text-text-muted); font: inherit; font-size: 12px; line-height: 16px; cursor: pointer; max-width: 320px; min-width: 0; white-space: nowrap; overflow: hidden; }
/* Gruppen-Chip: Projekt und Titel kürzen innerhalb des Chips, Ring/Avatar/Zahl behalten ihre Größe. */
.uebersicht-orch-chip > :is(.uebersicht-ring, .uebersicht-orch-avatar, .uebersicht-orch-count) { flex: none; }
.uebersicht-orch-chip-project { flex: 0 1 auto; max-width: 120px; overflow: hidden; text-overflow: ellipsis; }
.uebersicht-orch-chip-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--v2-text-text-base); }
.uebersicht-orch-chip:hover, .uebersicht-orch-seg:hover { background: var(--v2-background-bg-layer-02, transparent); color: var(--v2-text-text-base); }
.uebersicht-orch-chip[aria-selected=true], .uebersicht-orch-seg[aria-checked=true] { background: var(--v2-background-bg-layer-03, transparent); color: var(--v2-text-text-base); border-color: var(--v2-border-border-strong, transparent); }
.uebersicht-orch-chip:focus-visible, .uebersicht-orch-seg:focus-visible, .uebersicht-tile:focus-visible, .uebersicht-orch-divider:focus-visible { outline: 2px solid var(--v2-border-border-focus); outline-offset: 1px; }
.uebersicht-orch-count { color: var(--v2-text-text-faint); font-variant-numeric: tabular-nums; }
.uebersicht-orch-project { flex: none; min-width: 180px; max-width: 280px; }
.uebersicht-orch-chip-project { color: var(--v2-text-text-muted); font-size: 11px; }
.uebersicht-orch-chip-project::after { margin-inline-end: 0; }
.uebersicht-orch-chip-project::after { content: "·"; margin-inline-start: 6px; color: var(--v2-text-text-faint); }
.uebersicht-orch-avatar { width: 16px; height: 16px; font-size: 10px; border-radius: 4px; }
.uebersicht-tile-project { padding: 0 6px; border-radius: 999px; background: var(--v2-background-bg-layer-02, transparent); color: var(--v2-text-text-muted); }
.odsv-segmented-lite { display: inline-flex; gap: 4px; }
.uebersicht-orch-hint { margin: 0; font-size: 12px; color: var(--v2-text-text-faint); }
.uebersicht-orch-keys { margin-inline-end: auto; font-size: 12px; color: var(--v2-text-text-faint); align-self: center; }
.uebersicht-orch-empty { flex: 1; flex-direction: column; }
.uebersicht-orch-area { position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden; }
.uebersicht-orch-area[data-dragging] { cursor: grabbing; user-select: none; }
.uebersicht-orch-area[data-dragging] .uebersicht-tile-body { pointer-events: none; }
.uebersicht-orch-cell { position: absolute; padding: 3px; box-sizing: border-box; min-width: 0; min-height: 0; }

/* Teiler: 10 px Trefferfläche, 2 px sichtbare Linie in der Mitte */
.uebersicht-orch-divider { position: absolute; z-index: 3; touch-action: none; }
.uebersicht-orch-divider[data-axis=v] { width: 10px; margin-left: -5px; cursor: col-resize; }
.uebersicht-orch-divider[data-axis=h] { height: 10px; margin-top: -5px; cursor: row-resize; }
.uebersicht-orch-divider::after { content: ""; position: absolute; border-radius: 2px; background: transparent; transition: background-color 120ms ease; }
.uebersicht-orch-divider[data-axis=v]::after { top: 8px; bottom: 8px; left: 4px; width: 2px; }
.uebersicht-orch-divider[data-axis=h]::after { left: 8px; right: 8px; top: 4px; height: 2px; }
.uebersicht-orch-divider:hover::after, .uebersicht-orch-divider[data-active]::after, .uebersicht-orch-divider:focus-visible::after { background: var(--v2-border-border-focus, currentColor); }

/* Kachel */
.uebersicht-tile { display: flex; flex-direction: column; height: 100%; min-height: 0; box-sizing: border-box; border-radius: 10px; border: 1px solid var(--v2-border-border-muted, transparent); background: var(--v2-background-bg-layer-01, transparent); overflow: hidden; position: relative; }
.uebersicht-tile[data-focused] { border-color: var(--v2-border-border-strong, transparent); }
.uebersicht-tile[data-dim] { opacity: .62; }
.uebersicht-tile[data-collapsed] { height: auto; }
.uebersicht-tile[data-status=running] { border-color: color-mix(in srgb, var(--v2-state-fg-info) 55%, transparent); }
.uebersicht-tile[data-status=failed] { border-color: color-mix(in srgb, var(--v2-state-fg-danger) 55%, transparent); }
.uebersicht-tile[data-status=done] { border-color: color-mix(in srgb, var(--v2-state-fg-success) 45%, transparent); }
/* Wartet: leuchtender Ring wie die cmux-Benachrichtigungsringe */
.uebersicht-tile[data-status=waiting] { border-color: var(--v2-state-fg-warning); animation: uebersicht-glow 1.8s ease-in-out infinite; }
@keyframes uebersicht-glow { 0%, 100% { box-shadow: inset 0 0 0 1px var(--v2-state-fg-warning), inset 0 0 6px 0 color-mix(in srgb, var(--v2-state-fg-warning) 35%, transparent); } 50% { box-shadow: inset 0 0 0 2px var(--v2-state-fg-warning), inset 0 0 16px 2px color-mix(in srgb, var(--v2-state-fg-warning) 30%, transparent); } }
.uebersicht-tile-head { display: flex; align-items: center; gap: 8px; padding: 6px 8px 2px 10px; min-width: 0; }
.uebersicht-tile-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--v2-text-text-base); }
.uebersicht-tile-status { display: inline-flex; align-items: center; gap: 4px; flex: none; font-size: 11px; color: var(--v2-text-text-muted); }
.uebersicht-tile[data-status=running] .uebersicht-tile-status { color: var(--v2-state-fg-info); }
.uebersicht-tile[data-status=waiting] .uebersicht-tile-status { color: var(--v2-state-fg-warning); }
.uebersicht-tile[data-status=done] .uebersicht-tile-status { color: var(--v2-state-fg-success); }
.uebersicht-tile[data-status=failed] .uebersicht-tile-status { color: var(--v2-state-fg-danger); }
.uebersicht-tile-tag { flex: none; padding: 0 6px; border-radius: 999px; border: 1px solid var(--v2-border-border-muted, transparent); font-size: 10px; color: var(--v2-text-text-faint); }
.uebersicht-tile-keys { flex: none; font-size: 11px; color: var(--v2-text-text-faint); font-variant-numeric: tabular-nums; }
.uebersicht-tile-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; padding: 0 10px 6px; font-size: 11px; color: var(--v2-text-text-faint); }
.uebersicht-tile-num { font-variant-numeric: tabular-nums; }
.uebersicht-ring { flex: none; width: 10px; height: 10px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--v2-icon-icon-faint); }
.uebersicht-ring[data-status=running] { background: var(--v2-state-fg-info); box-shadow: none; animation: uebersicht-pulse 1.6s ease-in-out infinite; }
.uebersicht-ring[data-status=waiting] { background: var(--v2-state-fg-warning); box-shadow: 0 0 0 3px color-mix(in srgb, var(--v2-state-fg-warning) 35%, transparent); }
.uebersicht-ring[data-status=done] { background: var(--v2-state-fg-success); box-shadow: none; }
.uebersicht-ring[data-status=failed] { background: var(--v2-state-fg-danger); box-shadow: none; }
.uebersicht-tile-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 4px 10px 8px; display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; }
.uebersicht-tile-empty { margin: 0; color: var(--v2-text-text-faint); font-size: 12px; }
.uebersicht-msg { min-width: 0; overflow-wrap: anywhere; }
.uebersicht-msg-who { display: block; font-size: 10px; letter-spacing: .06em; text-transform: uppercase; color: var(--v2-text-text-faint); }
.uebersicht-msg[data-kind=user] { padding: 4px 8px; border-radius: 8px; background: var(--v2-background-bg-layer-02, transparent); }
.uebersicht-msg[data-kind=reasoning] .uebersicht-msg-plain { color: var(--v2-text-text-faint); font-style: italic; }
.uebersicht-msg-plain { margin: 0; white-space: pre-wrap; }
.uebersicht-tool { min-width: 0; font-size: 12px; }
.uebersicht-tool-line { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--v2-text-text-muted); }
.uebersicht-tool[data-status=running] .uebersicht-tool-line, .uebersicht-tool[data-status=streaming] .uebersicht-tool-line { color: var(--v2-state-fg-info); }
.uebersicht-tool[data-status=error] .uebersicht-tool-line { color: var(--v2-state-fg-danger); }
.uebersicht-tool-name { flex: none; font-weight: 600; }
.uebersicht-tool-info { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--v2-text-text-faint); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }
.uebersicht-tool-state { flex: none; font-weight: 700; }
.uebersicht-tool-more { flex: none; border: 0; background: none; padding: 0 2px; color: var(--v2-text-text-muted); font: inherit; font-size: 11px; text-decoration: underline; cursor: pointer; }
.uebersicht-tool-out { margin: 4px 0 0; padding: 6px 8px; max-height: 160px; overflow: auto; border-radius: 6px; background: var(--v2-background-bg-layer-02, transparent); color: var(--v2-text-text-muted); font-size: 11px; white-space: pre-wrap; overflow-wrap: anywhere; }
.uebersicht-tile-follow { position: absolute; right: 12px; bottom: 56px; display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 999px; border: 1px solid var(--v2-border-border-strong, transparent); background: var(--v2-background-bg-layer-03, transparent); color: var(--v2-text-text-base); font: inherit; font-size: 11px; cursor: pointer; z-index: 2; }
.uebersicht-ask { margin: 0 8px 6px; padding: 8px; border-radius: 8px; border: 1px solid var(--v2-state-border-warning, var(--v2-state-fg-warning)); background: var(--v2-state-bg-warning, transparent); display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.uebersicht-ask-title { margin: 0; display: flex; align-items: center; gap: 6px; color: var(--v2-text-text-base); }
.uebersicht-ask-detail { margin: 0; color: var(--v2-text-text-muted); overflow-wrap: anywhere; }
.uebersicht-ask-buttons { display: flex; flex-wrap: wrap; gap: 6px; }
.uebersicht-ask-field { display: flex; flex-direction: column; gap: 4px; }
.uebersicht-tile-foot { display: flex; align-items: center; gap: 4px; padding: 6px 8px; border-top: 1px solid var(--v2-border-border-muted, transparent); }
.uebersicht-send { display: flex; flex: 1; min-width: 0; gap: 6px; align-items: center; }
.uebersicht-send > :first-child { flex: 1; min-width: 0; }
@media (prefers-reduced-motion: reduce) { .uebersicht-tile[data-status=waiting], .uebersicht-ring[data-status=running] { animation: none; } }

/* Unterprojekte / Läufe unter dem Hauptprojekt (Übersicht) */
.uebersicht-children { display: flex; flex-direction: column; gap: 2px; padding-top: 6px; border-top: 1px dashed var(--v2-border-border-muted, transparent); }
.uebersicht-children-toggle { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; width: 100%; padding: 4px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--v2-text-text-muted); font: inherit; font-size: 12px; text-align: start; cursor: pointer; }
.uebersicht-children-toggle:hover, .uebersicht-children-toggle:focus-visible { background: var(--v2-background-bg-layer-03, transparent); }
.uebersicht-children-toggle:focus-visible, .uebersicht-child:focus-visible { outline: 2px solid var(--v2-border-border-focus); outline-offset: -2px; }
.uebersicht-child { display: flex; align-items: center; gap: 8px; width: 100%; padding: 4px 6px 4px 22px; border: 0; border-radius: 6px; background: transparent; color: var(--v2-text-text-base); font: inherit; font-size: 12px; text-align: start; cursor: pointer; min-width: 0; }
.uebersicht-child:hover:not(:disabled) { background: var(--v2-background-bg-layer-03, transparent); }
.uebersicht-child:disabled { cursor: default; color: var(--v2-text-text-faint); }
.uebersicht-tree-switch { margin-inline-end: auto; display: inline-flex; align-items: center; }
.uebersicht-helpers { margin-top: 4px; }
.uebersicht-note-in { font-size: 11px; color: var(--v2-text-text-faint); }

/* Projektkarte */
.uebersicht-card { position: relative; display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 10px; border-radius: 10px; background: var(--v2-background-bg-layer-01, var(--surface-raised-base)); border: 1px solid var(--v2-border-border-muted, var(--border-weak-base)); }
.uebersicht-card[data-dragging] { opacity: .45; }
.uebersicht-card[data-drop]::before { content: ""; position: absolute; background: var(--v2-state-fg-info, var(--icon-info-base)); border-radius: 2px; }
.uebersicht-card[data-drop][data-axis=x]::before { top: 0; bottom: 0; width: 3px; }
.uebersicht-card[data-drop=before][data-axis=x]::before { inset-inline-start: -8px; }
.uebersicht-card[data-drop=after][data-axis=x]::before { inset-inline-end: -8px; }
.uebersicht-card[data-drop][data-axis=y]::before { inset-inline: 0; height: 3px; }
.uebersicht-card[data-drop=before][data-axis=y]::before { top: -8px; }
.uebersicht-card[data-drop=after][data-axis=y]::before { bottom: -8px; }
.uebersicht-card-head { display: flex; align-items: center; gap: 8px; min-width: 0; cursor: grab; }
.uebersicht-card-head .uebersicht-head-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.uebersicht-chips { display: flex; flex: none; flex-wrap: wrap; justify-content: flex-end; gap: 4px; margin-inline-start: auto; }
.uebersicht-chip { display: inline-flex; align-items: center; gap: 5px; padding: 1px 7px 1px 6px; border-radius: 999px; font-size: 11px; font-weight: 500; white-space: nowrap; font-variant-numeric: tabular-nums; }
.uebersicht-chip[data-kind=waiting] { color: var(--v2-state-fg-warning, var(--icon-warning-base)); background: color-mix(in srgb, var(--v2-state-fg-warning, var(--icon-warning-base)) 14%, transparent); }
.uebersicht-chip[data-kind=running] { color: var(--v2-state-fg-info, var(--icon-info-base)); background: color-mix(in srgb, var(--v2-state-fg-info, var(--icon-info-base)) 14%, transparent); }
.uebersicht-chip[data-kind=unread] { color: var(--v2-state-fg-success, var(--icon-success-base)); background: color-mix(in srgb, var(--v2-state-fg-success, var(--icon-success-base)) 14%, transparent); }
.uebersicht-chip .uebersicht-dot { width: 6px; height: 6px; }
.uebersicht-details { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.uebersicht-detail { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12px; color: var(--v2-text-text-muted, var(--text-weak)); }
.uebersicht-detail > svg, .uebersicht-detail > [data-component=icon] { flex: none; color: var(--v2-icon-icon-faint, var(--text-weaker)); }
.uebersicht-detail > span:not(.uebersicht-detail-extra) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uebersicht-detail-extra { flex: none; margin-inline-start: auto; color: var(--v2-text-text-faint, var(--text-weaker)); white-space: nowrap; }
.uebersicht-rows { flex: 1; display: flex; flex-direction: column; gap: 1px; padding-top: 6px; border-top: 1px solid var(--v2-border-border-muted, var(--border-weak-base)); }
.uebersicht-rows .uebersicht-more { padding-inline-start: 26px; margin-top: auto; }
.uebersicht-more { padding: 2px 8px 0 26px; font-size: 12px; color: var(--v2-text-text-faint, var(--text-weaker)); }
.uebersicht-note { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 24px 8px; color: var(--v2-text-text-muted, var(--text-weak)); font-size: 13px; }
@keyframes uebersicht-pulse { 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .uebersicht-dot[data-status="running"] { animation: none; } }

/* Titlebar-Pill der Übersicht. Host: Pill 20px, Label mit me-px direkt am Icon. Nur unsere Pill (aria-label-Präfix). */
:is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]) > [data-slot=titlebar-update-label] { margin-inline: 10px 6px; }
:is(button[aria-label^="Projektübersicht"], button[aria-label^="Project overview"]) > span:last-child svg { width: 13px; height: 13px; }

/* Navigations-Menü-Button („ODSV-Navigation“) gehört nur in die vertikale Seitenleiste; in der horizontalen Titelleiste ausblenden. */
[data-slot=titlebar-update]:has(> :is(button[aria-label^="ODSV-Navigation"], button[aria-label^="Orchestrierung"], button[aria-label^="Orchestration"])):not([data-slot=vertical-tabs-footer] *) { display: none; }
/* Orchestrierung hat keinen eigenen Knopf in der Titelleiste (nur Befehl, Kürzel und Menü ☰ in der Seitenleiste). */

/* Darstellung des Übersichts-Buttons in der Seitenleiste: siehe inbox-style.ts (Button-Reihe). */

/* Startseite: Unterprojekte und Hilfsläufe (home-children.ts markiert sie) ausblenden. Ein Hinweis am Listenende nennt die Zahl
   (ohne App-Komponenten anzufassen: ::after am Viewport; die Zahl kommt als Zähler aus --ueb-hidden-count, die Satzteile aus --ueb-hidden-before/-after). */
[data-slot=home-projects-viewport] [data-home-row][data-ueb-child] { display: none; }
[data-slot=home-projects-viewport][style*="--ueb-hidden-count"] { counter-reset: ueb-hidden var(--ueb-hidden-count, 0); }
[data-slot=home-projects-viewport][style*="--ueb-hidden-count"]:not([style*="--ueb-hidden-count: 0"])::after { content: var(--ueb-hidden-before, "") counter(ueb-hidden) var(--ueb-hidden-after, ""); display: block; padding: 6px 12px 8px; font-size: 11px; color: var(--v2-text-text-faint); }

/* ── Phase 2: Startseite lesbarer ─────────────────────────────── */
/* Projektliste links: Namen kräftiger, Zeilen etwas luftiger. */
[data-slot=home-projects-viewport] [data-home-row] { min-height: 30px; }
[data-slot=home-projects-viewport] [data-slot=home-row-label] { color: var(--v2-text-text-base); font-weight: 500; }
/* Gruppenkopf der Sitzungsliste (Projekt/Zeitraum): deutlicher, mit Trennlinie. */
[data-slot=home-sessions-list] .sticky.pointer-events-none { border-bottom: 1px solid var(--v2-border-border-muted); margin-top: 14px; }
[data-slot=home-sessions-list] .sticky.pointer-events-none > div:first-child { color: var(--v2-text-text-base); font-weight: 600; font-size: 12px; letter-spacing: .02em; }
/* Projektname in Sitzungszeilen gut lesbar, aber leiser als der Titel. */
[data-component=home-session-project-name] { color: var(--v2-text-text-muted); }
/* Statusmarke an Sitzungszeilen (Selektoren erzeugt homeStatusCss). */
[data-component=home-session-row-container] > [data-component=home-session-row] { transition: box-shadow 120ms ease-in-out, background-color 120ms ease-in-out; }

/* Wochenverbrauch in der Seitenleiste (week-bar.tsx). 32 px: Zeile 1 Text, Zeile 2 Leiste 4 px.
   Füllung neutral; über Soll Info, ab 90 % Warnung, über 100 % Gefahr – dazu immer ein Wort. In der Titelleiste gibt es den Knoten nicht. */
.uebersicht-week { display: flex; flex-direction: column; gap: 4px; width: 100%; box-sizing: border-box; min-height: 32px; margin: 0 0 6px; padding: 2px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--v2-text-text-muted); font: inherit; text-align: start; cursor: pointer; }
.uebersicht-week:hover { background: var(--v2-overlay-simple-overlay-hover, transparent); }
.uebersicht-week:focus-visible { outline: 2px solid var(--v2-border-border-focus); outline-offset: 1px; }
.uebersicht-week-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; font-size: 11px; line-height: 14px; }
.uebersicht-week-line { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uebersicht-week-pct { flex: none; font-variant-numeric: tabular-nums; }
.uebersicht-week-pct[data-warn=near] { color: var(--v2-state-fg-warning); font-weight: 600; }
.uebersicht-week-pct[data-warn=over] { color: var(--v2-state-fg-danger); font-weight: 600; }
.uebersicht-week-track { position: relative; height: 4px; border-radius: 2px; background: var(--v2-background-bg-layer-03, var(--v2-border-border-muted)); overflow: visible; }
.uebersicht-week-fill { position: absolute; inset: 0 auto 0 0; border-radius: 2px; background: var(--v2-text-text-muted); transition: width 240ms ease; }
.uebersicht-week[data-status=ahead] .uebersicht-week-fill { background: var(--v2-state-fg-info); }
.uebersicht-week[data-status=near] .uebersicht-week-fill { background: var(--v2-state-fg-warning); }
.uebersicht-week[data-status=over] .uebersicht-week-fill { background: var(--v2-state-fg-danger); }
.uebersicht-week-pace { position: absolute; top: -2px; bottom: -2px; width: 1px; background: var(--v2-text-text-base); opacity: .7; }
@media (prefers-reduced-motion: reduce) { .uebersicht-week-fill { transition: none; } }
`

const SEL = (id: string) => `[data-component=home-session-row-container][data-session-id="${id}"] > [data-component=home-session-row]`
const COLOR = {
  waiting: "var(--v2-state-fg-warning, var(--icon-warning-base))",
  running: "var(--v2-state-fg-info, var(--icon-info-base))",
  unread: "var(--v2-state-fg-success, var(--icon-success-base))",
} as const

/** Markiert Sitzungen auf der Startseite: farbiger Balken links, „wartet“ zusätzlich hinterlegt. */
export function homeStatusCss(entries: { id: string; status: string }[]): string {
  const rules: string[] = []
  for (const key of ["waiting", "running", "unread"] as const) {
    const ids = entries.filter((entry) => entry.status === key && /^[\w-]+$/.test(entry.id)).map((entry) => SEL(entry.id))
    if (ids.length === 0) continue
    const tint = key === "waiting" ? ` background-color: color-mix(in srgb, ${COLOR[key]} 12%, transparent);` : ""
    rules.push(`${ids.join(",\n")} { box-shadow: inset 3px 0 0 ${COLOR[key]};${tint} }`)
  }
  return rules.join("\n")
}
