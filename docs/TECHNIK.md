# ODSV-OpenCode (OpenCode GUI-Plugin)

> Interne ID und Ordner bleiben `uebersicht` (daran hängen die gespeicherten Abschnitte, Store-Key `plugin.uebersicht.*`). Nur der Anzeigename ist „ODSV-OpenCode“.

Enthält: **Projektübersicht** (Dialog), **ODSV-Theme**, Seitenleisten- und Startseiten-Anpassungen.

Projektübersicht als Dialog: oben „Wartet auf dich“, darunter eine Gruppe je Projekt mit Status-Punkt, Titel und relativer Zeit (max. 5, Rest als „+N weitere“). Ein Klick öffnet die Sitzung.

- Befehl: „Projektübersicht öffnen“ (`uebersicht.open`), Kürzel `mod+shift+u` (`mod+shift+o` ist von „Projekt wählen“ belegt).
- Titelleiste: immer sichtbarer Knopf „Übersicht“; bei wartenden Sitzungen „N warten“ / „1 wartet“ mit Zähler-Icon.
- Status: orange = wartet (offene Freigabe/Rückfrage, auch von Subagenten, der Eltern-Sitzung zugerechnet), blau = läuft, grün = fertig und nicht angesehen, grau = ruhend.
- Aktualisierung: Server-Ereignisse (300 ms entprellt) plus Abfrage alle 30 s.

## Abschnitte

Projekte lassen sich im Dialog in frei benennbare Abschnitte ordnen. „Wartet auf dich“ bleibt immer oben; darunter folgen die Abschnitte in eigener Reihenfolge, zuletzt „Ohne Abschnitt“ (nur wenn nicht leer; so bleibt neu Hinzukommendes sichtbar, ohne die eigene Ordnung nach unten zu schieben). Innerhalb eines Abschnitts: wartend zuerst, dann zuletzt aktiv.

- **Überschrift:** Name, Anzahl Projekte, „N warten“; Klick klappt auf/zu (Zustand wird gespeichert). Leere Abschnitte bleiben sichtbar.
- **Menü am Projekt (⋯):** „In Abschnitt verschieben“ (Liste + „Neuer Abschnitt…“), „Aus Abschnitt entfernen“.
- **Menü am Abschnitt (⋯):** Umbenennen…, Nach oben, Nach unten, Löschen (mit Rückfrage, wenn Projekte darin sind; sie fallen nach „Ohne Abschnitt“).
- **Neu:** Button „Abschnitt hinzufügen“ im Dialog-Footer oder Befehl „Abschnitt hinzufügen“ (`uebersicht.section.add`). Leere Namen werden abgelehnt.
- Solange es keinen Abschnitt gibt, bleibt die Liste flach wie bisher.
- **Speicher:** `Store.global` „sections“ (`sections[]`, `assign{projectID→Abschnitts-Id}`, `unsortedCollapsed`, `order{Abschnitts-Id|__unsorted→projectID[]}`). Logik in `src/sections.ts`.

## ODSV-Theme

Einstellungen › Darstellung › Theme › **ODSV** (dunkel und hell). Das Theme leitet nur **Farben** aus dem ODSV-Design-System ab (Quelle: https://github.com/diren89/odsv, `catalog/tokens.flat.json`); Schriften, Layout und Komponenten des Designsystems sind nicht Teil davon.
- Datei: `src/gui/themes/odsv.json` (Palette: Schwarz/Weiß als Grund, `v2Overrides` für Ebenen, Ränder, Text, Status, Fokus, Akzent). `v2-background-bg-base` wird bewusst nicht überschrieben (sonst entfällt das Legacy-Mapping der App); der Grund kommt aus `palette.neutral`.
- **Ein** gelber Akzent: Text, Fokusring und Icons (dunkel `#FFE94D`; hell nur `#6B5800` als Text bzw. `#8A7200` als Linie/Icon). Akzent*flächen* der App (Häkchen, Schalter, Primärbutton) sind neutral (`surface-inverse`), weil die App dort ihre eigene Schriftfarbe setzt; so bleibt der Kontrast sicher.
- Feinschliff nur bei aktivem Theme (`:root[data-theme="uebersicht:odsv"]`, `src/gui/themes/odsv-style.ts`): Karten mit 20-px-Radius, Chips als Pillen, Abschnittsköpfe als Eyebrow, „Läuft“ in Info-Farbe, Übersichts-Button mit gelbem Hover.
- Test (`src/theme.test.ts`): jeder Farbwert steht in `tokens.flat.json`; Kontraste der Texte ≥ 4,5:1.

## Token-Verbrauch

Menüpunkt unter „Neue Sitzung“ (Titelleisten-/Seitenleisten-Button „Token-Verbrauch“) oder Befehl „ODSV-OpenCode: Token-Verbrauch“, Kürzel `mod+shift+k` (im App-Bundle frei).
- **Kopf:** Zeitraum 7/30/90 Tage oder dieser Monat, Filter Projekt, Aktualisieren.
- **Kennzahlen:** Kosten (als „geschätzt“ gekennzeichnet, aus Modellpreisen), Tokens gesamt, Ausgabe-Tokens, Cache-Anteil, Schritte, Sitzungen; je mit Vergleich zum Vorzeitraum (Pfeil und Wort, nicht nur Farbe).
- **Verlauf:** täglich gestapelte Tokens je Art (ohne Cache-Lesen), **Cache-Lesen als eigene Grafik** (≈ 100× größer, sonst sieht man nichts), Kosten je Tag, Kosten und Tokens je ISO-Woche (grau = unvollständige Woche).
- **Größte Verbraucher:** Balken nach Modell (mit Variante), Projekt, Sitzung (Top 10, Klick öffnet), Agent; umschaltbar Kosten/Tokens; darunter Tabelle. „Sonstige“ fasst den Rest zusammen.
- **Daten:** `experimental.session.stats` je Tag (lokale Tagesgrenzen, höchstens 6 parallel; vergangene Tage dauerhaft im Speicher, heute 60 s), Gesamt- und Vorzeitraum-Aufruf, je Projekt ein Aufruf, `session.list` für Sitzungen/Agenten. Logik: `src/usage.ts`, `src/usage-data.ts`, `src/usage-view.ts`.
- **Sitzungs-/Agentenwerte** sind Lebensdauerwerte der Sitzung inklusive ihrer Subagenten (die Kosten einer Wurzelsitzung enthalten Subagenten nicht; sie werden deshalb addiert). Gezeigt werden Sitzungen, die im Zeitraum aktiv waren; die Statistik-Schnittstelle kann nicht auf eine Sitzung eingrenzen. Das steht auch auf der Seite.
- **ODSV:** `src/vendor/odsv/` wird von `npm run extract-odsv` (`scripts/extract-odsv.mjs`) aus dem ODSV-Ordner erzeugt (Version 1.2.0): Diagramm-Helfer plus **nur gescopte** CSS (jede Regel unter `.odsv-scope`, Tokens nicht an `:root`, hell über `:root[data-color-scheme=light]`). Test: `src/odsv-scope.test.ts`.

## Wochenverbrauch (Leiste in der Seitenleiste)

Ganz unten in der Seitenleiste (Zeile 10 des Rasters, volle Breite): Kosten Mo–heute gegen ein **Wochenbudget in USD**.
- **Budget:** eigene Karte „Wochenbudget“ auf der Token-Seite (bei „Laufende Woche“ als erste Karte, sonst als letzte): Feld in USD (tolerant: „150“, „150,50“, „150 $“, „1.200,00“), „Übernehmen“ (Enter geht auch) mit Bestätigung, „Automatisch“ und Mini-Leiste. Ein Klick auf die Leiste in der Seitenleiste öffnet die Seite mit Zeitraum „Laufende Woche“ und Fokus im Feld. Automatisch = Durchschnitt der letzten 4 vollen Wochen (Mo–So), nur Wochen mit Verbrauch > 0; ohne solche Wochen nur der Betrag mit „Budget festlegen“. Einstellbar auf der Token-Seite („Wochenbudget (USD)“, „Automatisch“); gespeichert im Store `usage`.
- **Anzeige:** Betrag und Prozent (ungekappt, Füllung bei 100 % gekappt), Soll-Strich = vergangene Tage plus heutiger anteilig nach Uhrzeit, durch 7. Ab 90 % Warnfarbe + „Budget fast erreicht“, über 100 % Gefahrfarbe + „über Budget“ (immer mit Wort). `role="progressbar"`, Tooltip mit Woche, Budgetquelle, Vorwoche zur gleichen Zeit. Klick öffnet den Token-Verbrauch mit Zeitraum „Laufende Woche“.
- **Aktualisierung:** bei `session.step.ended`/`session.execution.succeeded` (höchstens alle 30 s), alle 5 min, nie bei verborgenem Fenster. Daten: ein `stats`-Aufruf je Bereich; vergangene Wochen bleiben im Speicher.
- **Echte Kosten (LiteLLM):** Der Verbrauch kommt, wenn möglich, vom Gateway statt aus der Schätzung. Jede LiteLLM-Antwort trägt den Header `x-litellm-key-spend` (Gesamtverbrauch des Schlüssels). Der **Hauptprozess** (`src/litellm-main.ts`, `src/litellm-service.ts`) macht dafür höchstens alle 10 min einen Minimalaufruf (`/embeddings` mit `text-embedding-3-small`, ca. 0,00000002 USD; Rückfall: Chat mit `max_tokens:1` und dem günstigsten Modell) und legt je ISO-Woche den ersten Messwert ab; Wochenverbrauch = jetzt − Wochenstart. Liegt der erste Messpunkt nach Montag 00:00, wird die Lücke aus der OpenCode-Schätzung ergänzt und das im Tooltip genannt („ab Di 14:10 aus LiteLLM, davor geschätzt“); Schätzungen tragen den Zusatz „geschätzt“. Warum im Hauptprozess: Der Header steht nicht in `access-control-expose-headers`, ein Fenster kann ihn per `fetch` nicht lesen; außerdem bleibt der Schlüssel dort. Er geht nie ans Fenster (nur Zahlen und Fehlercodes per Ipc `uebersicht.litellm`).
- **Provider:** Standard ist die Provider-ID `litellm` aus `opencode.json` (`options.baseURL`, `options.apiKey` mit `{file:…}`, `{env:…}` oder Klartext); sonst der erste Provider mit baseURL, der sich am Header `x-litellm-version` als LiteLLM zu erkennen gibt. Optional in den Plugin-Optionen: `litellmProvider`, `litellmModel`. Ohne LiteLLM oder bei Fehlern (offline, 401/403, Header fehlt) bleibt es still bei der Schätzung. Ein Budget ist über den Schlüssel nicht abrufbar (Verwaltungsrouten gesperrt): Es bleibt manuell.
- Mechanik: eigener DOM-Knoten im Footer (`src/week-bar.tsx`, `render()` + MutationObserver). Nur in der Seitenleiste; im ODSV-Theme ist die Füllung das eine gelbe Element.

## Orchestrierung

Befehl „ODSV-OpenCode: Orchestrierung“, Kürzel `mod+shift+j` (im App-Bundle frei), außerdem Eintrag im Menü ☰ über „Token-Verbrauch“ (kein eigener Button). Fast fensterfüllender Dialog mit Kacheln, jede zeigt eine laufende Sitzung live (Idee: cmux, aber mit OpenCode-Sitzungen statt Terminals).
- **Sitzungen:** laufende Wurzelsitzungen samt Subagenten als Gruppe (Wurzel zuerst), dazu manuell anheften/lösen. Gruppen-Umschalter oben („Alle laufenden“ oder eine Wurzel). Fertige Subagenten bleiben gedimmt sichtbar, bis sie gelöst werden. Höchstens 8 Kacheln.
- **Layouts:** 1+N, 2×2, Spalten, Fokus. Teiler per Ziehen (Pointer-Events) oder Pfeiltasten verstellbar, mindestens 15 %. Layout, Pins, Teiler und Gruppe stehen im Store `orchestra` (tolerant, Defaults).
- **Kachel:** Kopf mit Status (Ring, Wort, Icon), Titel, Agent, Modell, Laufzeit, Kosten; Inhalt: Assistenttext als Markdown, Werkzeuge in einer Zeile (Name, Kurzinfo, Status, „mehr“ für gekürzte Ausgabe), scrollt automatisch mit, solange nicht hochgescrollt wurde.
- **Eingriffe (wirken auf echte Sitzungen):** Freigabe einmal/immer/ablehnen, Rückfrage beantworten oder abbrechen, Stopp, Nachricht senden, in Tab öffnen.
- **Live:** Der App-Datenspeicher (`servers.get("sidecar").data`) reduziert Text-/Werkzeug-Ereignisse bereits; die Kachel synchronisiert ihre Sitzung und liest ihn gedrosselt (100 ms). Eingeklappte Kacheln laden nur den Status. Logik und Tests: `src/orchestra.ts`, `src/orchestra.test.ts`.
- **Projektübergreifend:** Laufende Sitzungen kommen aus dem App-Speicher und zusätzlich global aus `client.session.active()` (alle Projekte); fehlende Infos lädt `session.get` und legt sie per `remember` im Speicher ab. Gruppen zeigen Projekt (Avatar, Name) vor dem Titel, jede Kachel den Projektnamen; Filter „Projekt: Alle / …“ (Store `orchestra.project`). Anheften listet die Wurzelsitzungen **aller** Projekte (`session.list`, limit 200, jüngste zuerst, mit Projektname). Läuft eine Sitzung laut globaler API, lädt die sichtbare Kachel ihre Nachrichten alle 5 s nach (Rückfall, falls Ereignisse eines anderen Verzeichnisses nicht ankommen). Der Befehl und `mod+shift+j` haben kein `enabled`/`scope` und gelten auf jeder Seite.
- **Tastatur:** ⌘/Strg+1–9 wählt Kachel n, Pfeile wechseln zwischen Kacheln, Esc schließt.

## Großer Dialog, Karten, Drag & Drop

- **Größe:** `size="x-large"` (API-Maximum 880×680) plus CSS auf `min(1280px, 92vw)` × `min(860px, 88vh)`. Anker: unser Rahmen `.uebersicht-frame` per `:has()` → `[data-component=dialog-v2][data-size=x-large] [data-slot=dialog-container]` (App-Interna 2.4.3; ohne Treffer bleibt es bei x-large).
- **Karten** im Raster (`repeat(auto-fill, minmax(300px, 1fr))`) unter den Abschnitten: Avatar, Name, Chips „Wartet“ (gelb), „Läuft“ (blau, Puls), „Aktuell“ (grün: fertig/fehlgeschlagen, ungelesen); Ordner (`~`), Branch + geänderte Dateien, letzte Aktivität, Anzahl Sitzungen; darunter bis zu 3 Sitzungen.
- **Git-Infos:** `vcs.get`/`vcs.status` je Ordner, höchstens 4 parallel, 60 s Cache (`src/vcs.ts`), Fehler still („–“); nur solange der Dialog offen ist. Ohne Git: „Kein Git“.
- **Drag & Drop (HTML5):** Karte am Kopf ziehen → innerhalb eines Abschnitts umsortieren (Einfügelinie), auf eine andere Karte/Überschrift/leere Fläche eines Abschnitts oder auf „Ohne Abschnitt“ ablegen (beim Ziehen immer sichtbar). Abschnitte am Griff (⠿) der Überschrift umsortieren. Die manuelle Reihenfolge (`order` im Store) gilt vor „wartend zuerst“; nicht eingeordnete Projekte stehen dahinter. Die ⋯-Menüs bleiben als Tastatur-Alternative.

## Seitenleiste (Inbox)

„In Arbeit“ steht unter „Erfordert Aufmerksamkeit“, und die Plugin-Buttons (u. a. Projektübersicht) stehen oben unter dem Kopf. Rein per CSS (`src/gui/inbox-style.ts`); hängt an App-Interna (Stand 2.4.3) und greift nach App-Updates möglicherweise nicht mehr – dann sieht die Seitenleiste aus wie ohne Plugin.

- Oben stehen **Suche, Übersicht, Neue Sitzung und Token-Verbrauch**.
- **Startseite, Automatisierungen und Einstellungen** liegen im Menü (☰, „ODSV-Navigation“) unten (`src/gui/nav-menu.ts`); in der horizontalen Titelleiste erscheint dieser Knopf nicht.
- „Sitzungen durchsuchen“ heißt jetzt **„Suche“** (nur der sichtbare Text; Bedienname und Kurzbefehl bleiben).

## Entwickeln

```sh
npm install
npm test            # Status-, Abschnitts-, VCS-, Inbox- und Theme-Logik (node --test)
npm run typecheck
npm run build       # erzeugt dist/gui-experimental.cjs
```

Registrierung: Pfad des Ordners in `plugins` der `opencode.json`. Nach `vite build` lädt die GUI neu.

## Phase 2

- **Startseite:** Projektnamen kräftiger, Gruppenköpfe mit Trennlinie, Sitzungen mit Status bekommen links einen farbigen Balken (gelb = wartet, zusätzlich hinterlegt; blau = läuft; grün = fertig, ungelesen). Rein per CSS (`Style`), hängt an `data-*`-Attributen der App und kann nach App-Updates ins Leere laufen – dann passiert nichts Schlimmes, die Markierung fehlt nur.
- **Erinnerung:** Wartet eine Sitzung länger als 2 Minuten, kommt eine Systemmeldung (`ctx.attention.notify`). Den Beginn einer Freigabe/Rückfrage meldet die App selbst (Einstellungen › Benachrichtigungen › Berechtigungen/Fragen, standardmäßig an).
