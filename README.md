# ODSV-OpenCode

Plugin und Theme für **OpenCode Desktop** (getestet mit v2.4.3), gestaltet nach dem ODSV-Design-System (https://github.com/diren89/odsv).

| Funktion | Aufruf |
|---|---|
| **Theme „ODSV“** (dunkel und hell) | Einstellungen › Darstellung › Theme |
| **Projektübersicht**: Karten mit Live-Status, Abschnitte, Drag & Drop | ⌘⇧U |
| **Orchestrierung**: laufende Sitzungen und Subagenten projektübergreifend als Kacheln, live mitlesen und eingreifen | ⌘⇧J |
| **Token-Verbrauch**: laufende Woche, Tage, größte Verbraucher, Wochenbudget, Diagramme aus ODSV | ⌘⇧K |
| **Aufgeräumte Seitenleiste**: Buttons oben, Abschnitt „Aktuell“, Menü ☰ und Wochenleiste unten | Layout „Inbox“ |
| Zähler für wartende Sitzungen und Erinnerung nach 2 Minuten | Titelleiste / Systemmeldung |

## Installation mit einem Prompt

In OpenCode eingeben:

> Installiere das Plugin https://github.com/diren89/ODSV-OpenCode nach der Anleitung in INSTALL-AGENT.md.

Der Agent klont das Repo nach `~/opencode-plugins/uebersicht`, trägt es in `~/.config/opencode/opencode.json` ein (mit Backup), prüft es und nennt dir die Einstellungen.

Ohne Agent:

```bash
git clone https://github.com/diren89/ODSV-OpenCode ~/opencode-plugins/uebersicht
# dann in ~/.config/opencode/opencode.json:  "plugins": ["/ABSOLUTER/PFAD/opencode-plugins/uebersicht"]
```

Danach OpenCode Desktop neu starten. Node/npm ist nicht nötig, der fertige Build liegt in `dist/`.

## Gut zu wissen

- **Ordner und ID heißen `uebersicht`.** Nicht umbenennen: Daran hängen deine gespeicherten Abschnitte und Einstellungen.
- **Seitenleiste und Startseite** nutzen interne Merkmale der App. Nach einem App-Update können sie wegfallen; die App sieht dann aus wie ohne Plugin, nichts geht kaputt. Übersicht, Orchestrierung, Token-Verbrauch und Theme nutzen die offizielle Plugin-Schnittstelle.
- **Kosten** sind aus Listenpreisen geschätzt. Wer ein LiteLLM-Gateway nutzt, bekommt den Wochenverbrauch aus dessen Schlüssel-Ausgaben. Der Abruf läuft im Hauptprozess, und der Schlüssel verlässt ihn nie.
- **Orchestrierung** wirkt auf echte Sitzungen: Freigeben, Stoppen und Senden handeln sofort.

## Aktualisieren

```bash
git -C ~/opencode-plugins/uebersicht pull --ff-only
```

Danach die App neu starten.

## Entfernen

Den Pfad aus `"plugins"` in `~/.config/opencode/opencode.json` löschen, das Theme zurückstellen und die App neu starten.

## Entwicklung

```bash
npm install
npx tsc --noEmit && npm test && npx vite build
```

Technische Details: [docs/TECHNIK.md](docs/TECHNIK.md).

## Lizenz

[MIT](LICENSE). Mitgelieferte ODSV-Teile (`src/vendor/odsv/`, Farben in `src/gui/themes/odsv.json`) stammen aus https://github.com/diren89/odsv und unterliegen dessen Bedingungen.
