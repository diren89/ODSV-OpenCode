# ODSV-OpenCode

Plugin und Theme für **OpenCode Desktop** (getestet mit v2.4.4), gestaltet nach dem ODSV-Design-System (https://github.com/diren89/odsv).

| Funktion | Aufruf |
|---|---|
| **Theme „ODSV“**, dunkel und hell | Einstellungen › Darstellung › Theme |
| **Projektübersicht**: Karten mit Live-Status, Abschnitte, Drag & Drop. Unterprojekte (z. B. Messläufe) erscheinen unter ihrem Hauptprojekt. | ⌘⇧U |
| **Orchestrierung**: laufende Sitzungen und Subagenten projektübergreifend als Kacheln. Live mitlesen und eingreifen. | ⌘⇧J |
| **Token-Verbrauch**: laufende Woche, Tage, größte Verbraucher, Wochenbudget. Diagramme aus ODSV. | ⌘⇧K |
| **Aufgeräumte Seitenleiste**: Buttons oben, Abschnitt „Aktuell“, Sitzungen nach Projekt gruppiert. Läufe und Subagenten klappbar unter ihrer Sitzung. Menü ☰ und Wochenleiste unten. | Layout „Inbox“ |
| Zähler für wartende Sitzungen und Erinnerung nach 2 Minuten | Titelleiste / Systemmeldung |

## Installation mit einem Prompt

In OpenCode eingeben:

> Installiere das Plugin https://github.com/diren89/ODSV-OpenCode nach der Anleitung in INSTALL-AGENT.md.

Der Agent:

1. klont das Repo nach `~/opencode-plugins/uebersicht`,
2. trägt es in `~/.config/opencode/opencode.json` ein (mit Backup),
3. prüft die Installation,
4. nennt dir die nötigen Einstellungen.

Ohne Agent:

```bash
git clone https://github.com/diren89/ODSV-OpenCode ~/opencode-plugins/uebersicht
# dann in ~/.config/opencode/opencode.json:  "plugins": ["/ABSOLUTER/PFAD/opencode-plugins/uebersicht"]
```

Danach OpenCode Desktop neu starten. Node und npm brauchst du nicht. Der fertige Build liegt in `dist/`.

## Gut zu wissen

- **Ordner und ID heißen `uebersicht`.** Nicht umbenennen. Deine gespeicherten Abschnitte und Einstellungen hängen an diesem Namen.
- **Seitenleiste und Startseite** nutzen interne Merkmale der App. Nach einem App-Update können sie wegfallen. Die App sieht dann aus wie ohne Plugin, und nichts geht kaputt. Übersicht, Orchestrierung, Token-Verbrauch und Theme nutzen die offizielle Plugin-Schnittstelle.
- **Kosten** sind aus Listenpreisen geschätzt. Nutzt du ein LiteLLM-Gateway, kommt der Wochenverbrauch aus den Ausgaben deines Schlüssels. Der Abruf läuft im Hauptprozess. Der Schlüssel verlässt den Hauptprozess nie.
- **Orchestrierung** wirkt auf echte Sitzungen: Freigeben, Stoppen und Senden handeln sofort.

## Aktualisieren

```bash
git -C ~/opencode-plugins/uebersicht pull --ff-only
```

Danach die App neu starten.

## Entfernen

1. Den Pfad aus `"plugins"` in `~/.config/opencode/opencode.json` löschen.
2. Das Theme zurückstellen.
3. Die App neu starten.

## Entwicklung

```bash
npm install
npm run check   # Typprüfung, Tests, Build und Rauchtest (startet setup() wie die App)
```

Technische Details: [docs/TECHNIK.md](docs/TECHNIK.md).

## Lizenz

[MIT](LICENSE). Mitgelieferte ODSV-Teile (`src/vendor/odsv/`, Farben in `src/gui/themes/odsv.json`) stammen aus https://github.com/diren89/odsv und unterliegen dessen Bedingungen.
