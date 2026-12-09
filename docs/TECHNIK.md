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

## Projektbaum (Läufe und Hilfsläufe unter dem Hauptprojekt)

OpenCode legt je Git-Ordner ein Projekt an. Messläufe liegen oft als eigene Git-Ordner unter dem Ordner eines anderen Projekts, Probeläufe in Temp-Ordnern. Das Plugin gruppiert sie automatisch (`src/project-tree.ts`, ohne Pflege):
1. **Ordner:** Liegt der Pfad echt unterhalb des Pfads eines gültigen Elternprojekts (Pfadgrenze, nicht nur Zeichenpräfix), ist es dessen Kind; der tiefste Kandidat gewinnt.
2. **Elternsitzung:** Sonst: Wurzelsitzungen mit `parentID` in einem anderen Projekt machen es zum Kind dieses Projekts (Mehrheit).
3. **Rest in Temp-Ordnern:** virtuelle Gruppe „Hilfsläufe“.
Ketten werden zum Hauptprojekt aufgelöst, Zyklen abgefangen. **Elternprojekt ist nur, wer nicht Home, nicht `/`, nicht Elternordner von Home und nicht der Temp-Ordner ist und mindestens 3 Pfadsegmente tief liegt.** Sonst fiele alles unter das Home-Projekt (ohne diese Regel hätten alle 31 Projekte der Entwicklungsumgebung ein Elternprojekt). Das Temp-Verzeichnis liefert `server.info()`, Home wird aus den Projektpfaden abgeleitet (die App liefert ihn nicht); die Mindesttiefe schützt Home auch ohne diese Ableitung.
- **Übersicht:** Kinder erscheinen nicht als Karte, sondern als aufklappbare Zeile „N Unterprojekte / Läufe“ (Zustand gemerkt) unter dem Hauptprojekt; laufende/wartende/ungelesene Kinder zählen in eigenen, gekennzeichneten Chips. „Wartet auf dich“ bleibt vollständig, Kinder mit „in <Hauptprojekt>“. „Hilfsläufe“ ist eine eigene, eingeklappte Karte ganz am Ende (kein Abschnitt, nicht ziehbar). Abschnitte und Drag & Drop gelten nur für Hauptprojekte; alte Zuordnungen von Kindern werden ignoriert.
- **Orchestrierung:** Chips und Projektfilter zeigen das Hauptprojekt; Kinder-Kacheln tragen „Hauptprojekt › Unterprojekt“.
- **Token-Verbrauch:** „Projekt“ summiert Kinder ins Hauptprojekt (aufklappbare Unterzeilen); der Filter listet nur Hauptprojekte („Name (+N)“) und zählt bei Auswahl die Kinder mit (je Kind ein `stats`-Aufruf, höchstens 6 parallel).
- **App-Startseite:** `src/gui/home-children.ts` markiert Zeilen in `[data-slot=home-projects-viewport]`, deren Beschriftung (`[data-slot=home-row-label]`) genau dem Anzeigenamen eines Kindes entspricht (`data-ueb-child`), das CSS blendet sie aus. **Nur eindeutige Namen:** Hat ein Hauptprojekt denselben Anzeigenamen, bleibt die Zeile. Ein Hinweis „N Unterprojekte ausgeblendet“ steht per `::after` am Listenende (Zahl als CSS-Zähler, kein Eingriff in App-Komponenten). Hängt an App-Interna (2.4.3); greifen die Selektoren nicht, passiert nichts.
- **Schalter** „Unterprojekte einzeln anzeigen“ im Fuß der Übersicht (Store `tree.showChildren`, Standard gruppiert).
- **Grenze:** Projekte, die per Symlink auf denselben Ordner zeigen (z. B. ein Alias im Home-Ordner), erkennt der Pfadvergleich nicht als dasselbe; ihre Läufe hängen dann am Alias-Projekt statt am Hauptprojekt.

## Seitenleiste nach Projekt gruppieren

In jedem Inbox-Abschnitt (Erfordert Aufmerksamkeit, In Arbeit, Aktuell, Zuletzt, Archiviert) stehen die Sitzungen nach Projekt zusammen, mit einer kleinen Projekt-Überschrift. Sitzungen aus Läufen und Hilfsläufen zählen zum Hauptprojekt (siehe Projektbaum) und zeigen „Hauptprojekt › Lauf“. Nicht einklappbar. Die Zeilen bleiben die Zeilen der App; das Plugin ordnet und beschriftet nur (`src/gui/sidebar-groups.ts`, Logik und Tests in `src/sidebar-groups.ts`).
- **Zuordnung Zeile → Projekt:** über die **Session-ID** aus `data-focus-key` (`inbox:<Server>\0<ID>`), dann `projectID` der Sitzung (App-Speicher), dann Hauptprojekt aus dem Baum. Der sichtbare Projektname in Zeile 2 taugt nicht als Schlüssel (Namen sind nicht eindeutig); er dient nur als Rückfall bei eindeutigem Namen. Das `id` der Zeile ist nur ein Zähler der App (`cl-N`) und trägt keine Sitzung.
- **Ordnung ohne DOM-Umbau:** Jede Zeile bekommt eine Inline-`order` (die Abschnitts-Gruppe ist schon Flex-Spalte). Je Gruppe ein Block von 1000 Plätzen, innerhalb die Reihenfolge der App; Gruppen stehen in der Reihenfolge ihrer ersten Zeile (jüngste zuerst).
- **Zusammenspiel mit „Aktuell“:** „Zuletzt“ nutzt `order` 0 (Kopf „Aktuell“, jetzt −1 000 000), 1 (aktuelle Zeilen), 2 (Kopf „Zuletzt“), 3 (übrige), 4 („Mehr“, jetzt 1 000 000). Projektgruppen verwenden für aktuelle Zeilen Werte ab −900 000 (also unter dem Kopf „Zuletzt“, hinter „Aktuell“), für übrige Zeilen ab 10. Gerade fertig Gewordene stehen weiter oben.
- **Überschrift:** `::before` an der **ersten Zeile** jeder Gruppe (Attribut `data-ueb-group-head`), im Rand über der Zeile (`margin-top`), `pointer-events: none`: ein Klick darauf trifft die Zeile nicht. Eigene Knoten wären beim Neu-Rendern der App verloren gegangen (im Chromium-Test belegt: Knoten im Zeilencontainer verschwinden). Nur bei **mindestens 2 Projekten** im Abschnitt. Läufe: `span.truncate` bekommt `data-ueb-run-label`, das CSS ersetzt die Anzeige per `::before` (App-Text bleibt im DOM).
- **Schalter:** Der Store `tree.showChildren` gilt (an = Läufe als eigene Projekte). Aus-/Einschalten über den Befehl „Seitenleiste nach Projekt gruppieren“ (Store `tree.sidebarGroups`, Standard an). Greifen die Selektoren nicht (App-Update), passiert nichts.

## Subagenten unter der Haupt-Sitzung (Seitenleiste)

**Fertige ausblenden (ab 0.5.9):** Laufende und wartende Subagenten sind immer sichtbar. Fertige verschwinden, sobald die Haupt-Sitzung (oder der Subagent) nach ihrem Ende angesehen wurde, spätestens 10 Minuten nach dem Ende. Fehlgeschlagene bleiben ohne Zeitgrenze, bis sie angesehen wurden. Ausgeblendete zählt der Link „+ N fertig“ unter dem Aufklapper; ein Klick zeigt sie wieder (bis zum Neustart). Hat eine Sitzung keinen sichtbaren Subagenten mehr, entfällt der Aufklapper. Logik: `isVisible`/`splitVisible` in `src/sidebar-subagents.ts`.

Unter jeder Haupt-Sitzung in der Inbox, die Subagenten hat, steht ein dezenter Schalter „▸ 3 Subagenten · 1 läuft · 1 wartet“ mit Statuspunkt (immer mit Wort/`aria-label`). Aufgeklappt: Liste mit Statuspunkt, Agent, Titel, Laufzeit bzw. relativer Zeit; Klick öffnet den Subagenten im Tab. Enkel stehen eingerückt (höchstens 3 Ebenen). **Standard: eingeklappt**, auch wenn Subagenten laufen. Der Zustand je Haupt-Sitzung steht im Store `tree.subOpen` (tolerant, höchstens 200). Ein- und Ausschalten: Befehl „Subagenten in der Seitenleiste anzeigen“ (`tree.sidebarSubagents`, Standard an).
- **DOM-Variante:** Je Haupt-Zeile ein eigener Knoten (`div[data-ueb-sub]`) auf **Abschnittsebene**, als Geschwister des Zeilencontainers, mit Solid `render()`. Der Zeilencontainer der App wird per CSS aufgelöst (`display: contents`), damit Zeilen und unsere Knoten im Flex-Fluss des Abschnitts liegen und per `order` sortiert werden. Warum das das Neu-Rendern übersteht (im Chromium-Nachbau belegt): Die App ersetzt die Kinder des Zeilencontainers; Knoten darin gingen verloren, Knoten am Abschnitt nicht. Wird der ganze Abschnitt neu aufgebaut, hängt der Beobachter die Knoten wieder ein; der aufgeklappte Zustand liegt im Store, nicht im Knoten. Ein `::after` an der Zeile wäre nicht klickbar, absolut positionierte Knoten würden bei Ordnungsänderungen springen.
- **Daten:** Ein `session.list` ohne `parentID` liefert Wurzeln **und** Subagenten (nach `updated` absteigend). Es wird geblättert, bis die älteste geladene Änderung älter ist als die älteste sichtbare Wurzel: Dann sind alle Kinder aller sichtbaren Wurzeln geladen, in 2–3 Abrufen statt einem je Wurzel plus Enkel. Cache 60 s (mit laufenden 10 s). Status: App-Speicher (`session.active()`, Freigaben/Rückfragen) ist immer frisch; laufende Nachfahren ohne Eintrag werden einmal per `permission.list`/`form.list` geprüft. Ereignisse der Übersicht (`session.execution.*`, `permission.*`, `form.*`, `session.created`) lösen aus: Statusänderungen rechnen nur neu (300 ms gedrosselt, kein Abruf), Anlage/Löschen lädt neu (höchstens alle 5 s).
- **Ordnung mit Gruppen und „Aktuell“:** Zeilen liegen im Abstand 10 (`order` = Basis + Gruppe·10 000 + Zeile·10); der Aufklapper bekommt Zeile + 1. Damit bleibt er bei Gruppierung und bei „Aktuell“ (negative Werte unter dem Kopf „Zuletzt“) direkt unter seiner Zeile. Sind die Gruppen aus, setzt der Beobachter nur die Reihenfolge-Werte (Modus „order“).
- **Tastatur:** Schalter = `button` mit `aria-expanded` und `aria-controls`; Liste `role="list"` mit Buttons; normale Tab-Stopps (die Roving-Pfeiltasten der App gelten nur für `[data-slot=sidebar-inbox-item]`).

## Läufe unter dem Hauptprojekt (Seitenleiste, klappbar)

Sitzungen aus Kinderprojekten (Messläufe, von Agenten gestartete Unterprojekte, laut Projektbaum) stehen in der Gruppe ihres Hauptprojekts **unter** dessen eigenen Zeilen, zusammengefasst unter „▸ N Läufe · 1 läuft · 1 wartet“ (Statuspunkt und Wort). **Eingeklappt (Standard)** blendet das CSS die App-Zeilen aus (`data-ueb-run-hidden`, `display: none`, nichts wird entfernt). Ein **wartender** Lauf (Freigabe/Rückfrage) bleibt sichtbar und steht im Zähler. **Aufgeklappt** stehen die Läufe eingerückt mit Linie direkt unter dem Aufklapper, jeweils mit ihrem eigenen Subagenten-Aufklapper darunter. Der Zustand je Abschnitt und Hauptprojekt steht im Store `tree.runsOpen` (Schlüssel „Abschnitt|Hauptprojekt“, höchstens 200, Standard eingeklappt). „Aktuell“ bleibt oben und wird nie eingeklappt (Läufe dort zeigen „Hauptprojekt › Lauf“). Hat ein Abschnitt Läufe, aber keine Zeile des Hauptprojekts, trägt der Aufklapper die Gruppenüberschrift. Der Befehl „Seitenleiste nach Projekt gruppieren“ schaltet beides; „Unterprojekte einzeln anzeigen“ (`tree.showChildren`) macht Läufe zu eigenen Projekten ohne Aufklapper.
- **Ordnung:** Je Gruppe `Basis + Gruppe·10 000 + Platz·10`: Hauptzeilen zuerst, dann der Lauf-Aufklapper (`+1` auf dem Platz nach der letzten Hauptzeile), dann die Läufe; jede Zeile hat darunter `+1` frei für ihren Subagenten-Aufklapper (bei Läufen zusätzlich eingerückt).
- **Warum die Gruppierung in v0.5.6 in der echten App nicht griff:** Die Inbox füllt ihre Zeilen aus einer eigenen Abfrage (`inbox-sessions`, `session.list` mit `parentID: null`), nicht aus dem App-Speicher; `data.session.get(id)` war für die meisten Zeilen leer, also fehlte die Projekt-Id (keine Überschriften, kein „Hauptprojekt › Lauf“). Jetzt lädt ein eigener **Sitzungsindex** (`src/sidebar-index.ts`) die Wurzelsitzungen (ein Abruf, 30 s) und fehlende Einzelsitzungen per `session.get` (höchstens 20 je Lauf, Negativ-Cache 60 s); `projectOf` = App-Speicher, sonst Index.
- **Alias-Projekte (Symlink):** Der Hauptprozess löst Projektpfade per `fs.realpathSync` auf (Ipc `uebersicht.paths`, nur Pfade). Projekte mit gleichem echten Pfad werden zusammengeführt (`mergeAliases`, `aliasTree`): das Projekt mit dem echten Pfad gilt als kanonisch, Alias-Ids verhalten sich wie dieses (kein Kind, kein Lauf).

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

## Second Brain: Block in der Seitenleiste (ab 0.7.0)

Ein Block „Second Brain“ ist in der Seitenleiste **fest ganz oben angepinnt** (vor allen Abschnitten, bleibt beim Scrollen der Inbox oben) (letztes Kind der Inbox, `order: -1000000` und `position: sticky`, siehe `src/gui/brain-style.ts`; eingehängt wie die Wochenleiste, mit MutationObserver). Er zeigt:

- **Routinen:** „Routinen: N aktiv · nächste HH:MM“, Fehler rot mit Wort (`fehlgeschlagen`), Verspätungen gelb mit Wort. Quelle sind die bestehenden Automationen (`experimental.automation.list`), gefiltert nach Namenspräfix (Standard `Brain:`, einstellbar mit `brainGuard.routinePrefixes`), Ordner im Vault oder ein Ordner „Second Brain“ im Pfad. Klick öffnet eine **nur lesbare** Liste (Zeitplan, nächster und letzter Lauf, Ergebnis).
- **Chats:** die jüngsten 5 (einstellbar 1–10) Wurzelsitzungen mit dem Agenten `brain-chat` im Vault. Status wie in der Seitenleiste (wartet, läuft, fertig, ruhend), nie nur Farbe. Menü je Chat: Umbenennen, „Ergebnis ablegen und archivieren“ (sendet den festen Prompt, archiviert erst auf Klick im Hinweis), Archivieren. „Alle Chats …“: Dialog mit Tabs Aktiv/Archiviert, Suche, Wiederherstellen. „+ Neuer Chat“ und Befehl „Neuer Brain-Chat“ (kein Kurzbefehl: `mod+shift+b` ist von der App belegt).
- **Schnell-Eingabe:** Enter sendet an den zuletzt genutzten aktiven Chat und öffnet ihn; ⌘Enter oder fehlender Chat legt einen neuen an. Neue Chats bekommen ihren Namen automatisch: OpenCode erzeugt ihn nach der ersten Nachricht (bis dahin „Neuer Chat“). Umbenennen geht im Menü ⋯.
- **Inbox:** Brain-Chats werden dort ausgeblendet (Attribut `data-ueb-brain`, nur die Zeile; Zähler und Erinnerung „wartet“ bleiben). Wartende Brain-Chats zählen weiter im Titelleisten-Zähler.
- **Einstellungen** (Seite „ODSV-OpenCode“): Block anzeigen, Vault-Pfad (nur speichern, wenn der Ordner existiert und `_CLAUDE.md` enthält), Datei für offene Fragen, Routinen-Präfixe, Wächter an/aus, Anzahl Chats. Es gibt **eine** Quelle für den Vault-Pfad: `~/.config/opencode/odsv-opencode.json` (`brainGuard.vault`), gelesen und geschrieben vom Hauptprozess (`src/brain-main.ts`). Ohne Pfad zeigt der Block nur „Second Brain einrichten“.

## Brain-Wächter (Server-Teil, ab 0.6.0)

Der Server-Teil (`src/server.ts`, Plugin-ID bleibt `uebersicht`) prüft vor jedem Schreibzugriff der Agenten `brain-chat` und `brain-routine` in einem Vault. Alle anderen Agenten und Ordner bleiben unberührt (kein Eingriff, kein Log).

- **Aus, solange nichts konfiguriert ist.** Konfiguration: `~/.config/opencode/odsv-opencode.json` (oder `ODSV_OPENCODE_CONFIG`), Beispiel `{ "brainGuard": { "vault": "/absoluter/pfad/zum/vault" } }`. Optionale Felder in `brainGuard`:
  - `agents`: Liste der Agenten, für die der Wächter gilt (Standard `["brain-chat", "brain-routine"]`).
  - `enabled`: `false` schaltet den Wächter aus.
  - `clarifyFile`: Datei für offene Fragen, relativ zum Vault, z. B. `"wiki/offene-fragen.md"`. Ist sie gesetzt, nennen alle Ablehnungsmeldungen genau diesen Pfad. **Standard: kein fester Pfad**; die Meldungen sagen dann „trage die Frage dort ein, wo `_CLAUDE.md` offene Fragen vorsieht“. Nur einfache relative Pfade ohne `..` zählen.
  - `routinePrefixes`: Liste von Namenspräfixen der Routinen für den Brain-Block (Standard `["Brain:"]`, Beispiel `["Brain:", "Team Brain:"]`). Der Ordner-Filter (Vault oder Ordner „Second Brain“ im Pfad) bleibt unverändert.
  - `clarifyFile` und `routinePrefixes` lassen sich auch auf der Einstellungsseite setzen (werden mit dem Vault-Ordner gespeichert; leer = Standard). Die Datei wird bei jeder Änderung neu gelesen; ein Neustart ist dafür nicht nötig. Der Vault-Pfad steht nie im Code.
- **Regeln** (`src/brain-guard.ts`): Pfad im Vault (realpath, kein Symlink hinaus), kein neuer Ordner, nicht in `.obsidian`, `.agents`, `.claude`, `.opencode`, `Bases`, `boards`, nicht `_CLAUDE.md`, `raw/` nur neue Dateien, `Logs/` nur anhängen, keine Datei (>200 Byte) leeren, Shell nur `python3 .agents/brain_tools.py …`, kein `patch` mit Delete/Move, Schreib-Warteschlange je Datei (30 s). Jede Ablehnung nennt dem Agenten, was er stattdessen tun soll.
- **Log:** `~/.local/share/opencode-odsv/brain-guard.log` (JSON-Zeilen, ohne Inhalte, höchstens 1 MB, dann `.1`).
- Tests: `src/brain-guard*.test.ts` (nur erfundene Pfade).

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
