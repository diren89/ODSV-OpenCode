// Gestaltung des Brain-Blocks (brain-view.tsx) und der ausgeblendeten Brain-Chats. Nur Variablen des App-Themes (--v2-*).
// Der Block steckt in der Inbox (flex column), damit er über „In Arbeit“ steht, ohne das Raster zu ändern.

export const BRAIN_NODE_ATTR = "data-ueb-brain-block"

export const brainCss = `
/* Brain-Chats gehören in den Brain-Block, nicht in die Inbox. Ihre Zeilen bleiben im DOM (Tastaturnavigation der App unverändert). */
[data-slot=sidebar-inbox] [data-slot=sidebar-inbox-item][data-ueb-brain] { display: none; }

/* Brain-Block: letztes Kind der Inbox (brain-view.tsx), per order ganz nach oben. Das Raster der Seitenleiste bleibt unberührt. */
/* Fest oben angepinnt: vor allen Abschnitten (order −1 000 000, kleiner als jede Zeilen-/Abschnitts-order) und beim Scrollen der Inbox
   oben haftend (sticky). Hintergrund der Seitenleiste, damit darunter scrollende Zeilen nicht durchscheinen. */
[data-slot=sidebar-inbox] > [${BRAIN_NODE_ATTR}] {
  order: -1000000; flex: none; min-width: 0;
  position: sticky; top: 0; z-index: 5;
  background: var(--v2-background-bg-base, var(--background-base, transparent));
}
[data-slot=sidebar-inbox] > [${BRAIN_NODE_ATTR}] .uebersicht-brain { margin-top: 0; border-top: 0; border-bottom: 1px solid var(--v2-border-border-base, var(--v2-border-border-muted)); }

.uebersicht-brain { display: flex; flex-direction: column; gap: 2px; margin-top: 6px; padding: 10px 0 10px; border-top: 1px solid var(--v2-border-border-base, var(--v2-border-border-muted)); }
.uebersicht-brain-head { display: flex; align-items: center; gap: 6px; min-height: 22px; padding-inline: 8px 2px; }
.uebersicht-brain-title { flex: 1; min-width: 0; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--v2-text-text-base); }
.uebersicht-brain-title::before { content: ""; display: inline-block; width: 6px; height: 6px; margin-inline-end: 8px; border-radius: 50%; background: var(--v2-icon-icon-faint, currentColor); vertical-align: 1px; }
.uebersicht-brain-btn, .uebersicht-brain-row, .uebersicht-brain-routines, .uebersicht-brain-link, .uebersicht-brain-setup {
  display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 24px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent;
  color: var(--v2-text-text-muted); font: inherit; font-size: 12px; line-height: 16px; text-align: start; cursor: pointer;
}
.uebersicht-brain-btn { width: 24px; height: 24px; padding: 0; justify-content: center; flex: none; }
:is(.uebersicht-brain-btn, .uebersicht-brain-row, .uebersicht-brain-routines, .uebersicht-brain-link, .uebersicht-brain-setup):hover { background: var(--v2-overlay-simple-overlay-hover, transparent); color: var(--v2-text-text-base); }
:is(.uebersicht-brain-btn, .uebersicht-brain-row, .uebersicht-brain-routines, .uebersicht-brain-link, .uebersicht-brain-setup):focus-visible { outline: 2px solid var(--v2-border-border-focus); outline-offset: -2px; }
.uebersicht-brain-routines { width: 100%; }
.uebersicht-brain-routines[data-health=error] .uebersicht-brain-text { color: var(--v2-state-fg-danger); }
.uebersicht-brain-routines[data-health=warn] .uebersicht-brain-text { color: var(--v2-state-fg-warning); }
.uebersicht-brain-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uebersicht-brain-row-wrap { display: flex; align-items: center; min-width: 0; padding-inline-end: 2px; }
.uebersicht-brain-row { flex: 1; width: 100%; }
.uebersicht-brain-row[aria-current=true] { background: var(--v2-overlay-simple-overlay-hover, transparent); color: var(--v2-text-text-base); }
.uebersicht-brain-time { flex: none; font-variant-numeric: tabular-nums; color: var(--v2-text-text-faint); }
.uebersicht-brain-state { flex: none; font-size: 10px; color: var(--v2-text-text-faint); }
.uebersicht-brain-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding-inline-end: 2px; }
.uebersicht-brain-link { flex: 1; width: auto; }
.uebersicht-brain-link.uebersicht-brain-more { flex: none; color: var(--v2-text-text-faint); }
.uebersicht-brain-input { display: flex; align-items: center; gap: 6px; margin: 4px 8px 0; padding: 0 4px 0 8px; height: 28px; border: 1px solid var(--v2-border-border-muted, transparent); border-radius: 6px; background: var(--v2-background-bg-layer-01, transparent); }
.uebersicht-brain-input:focus-within { border-color: var(--v2-border-border-focus); }
.uebersicht-brain-input input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; color: var(--v2-text-text-base); font: inherit; font-size: 12px; }
.uebersicht-brain-input input::placeholder { color: var(--v2-text-text-faint); }
.uebersicht-brain-hint { padding: 0 10px; font-size: 10px; line-height: 14px; color: var(--v2-text-text-faint); }
.uebersicht-brain-empty { padding: 2px 8px; font-size: 12px; color: var(--v2-text-text-faint); }

/* Dialoge: Chat- und Routinenlisten */
.uebersicht-brain-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.uebersicht-brain-item { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 6px 0 8px; border-radius: 6px; }
.uebersicht-brain-item:hover { background: var(--v2-overlay-simple-overlay-hover, transparent); }
.uebersicht-brain-item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; border: 0; background: none; padding: 4px 0; font: inherit; text-align: start; color: var(--v2-text-text-base); cursor: pointer; }
.uebersicht-brain-item-main small { color: var(--v2-text-text-faint); font-size: 11px; }
.uebersicht-brain-tabs { display: flex; gap: 4px; margin-bottom: 8px; }
.uebersicht-brain-tab { padding: 4px 10px; border: 1px solid var(--v2-border-border-muted, transparent); border-radius: 6px; background: transparent; color: var(--v2-text-text-muted); font: inherit; font-size: 12px; cursor: pointer; }
.uebersicht-brain-tab[aria-pressed=true] { background: var(--v2-overlay-simple-overlay-hover, transparent); color: var(--v2-text-text-base); border-color: var(--v2-border-border-base, transparent); }
.uebersicht-brain-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.uebersicht-brain-table th { text-align: start; font-weight: 600; color: var(--v2-text-text-faint); padding: 4px 8px; }
.uebersicht-brain-table td { padding: 6px 8px; border-top: 1px solid var(--v2-border-border-muted, transparent); vertical-align: top; color: var(--v2-text-text-base); }
.uebersicht-brain-table td[data-health=error] { color: var(--v2-state-fg-danger); }
.uebersicht-brain-table td[data-health=warn] { color: var(--v2-state-fg-warning); }
@media (prefers-reduced-motion: reduce) { .uebersicht-brain-row { transition: none; } }
`
