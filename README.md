# ODSV-OpenCode

Plugin und Theme für **OpenCode Desktop** (getestet mit v2.4.4 bis 2.5.0), gestaltet nach dem ODSV-Design-System (https://github.com/diren89/odsv).

| Funktion | Aufruf |
|---|---|
| **Theme „ODSV“**, dunkel und hell | Einstellungen › Darstellung › Theme |
| **Projektübersicht**: Karten mit Live-Status, Abschnitte, Drag & Drop. Unterprojekte (z. B. Messläufe) erscheinen unter ihrem Hauptprojekt. | ⌘⇧U |
| **Orchestrierung**: laufende Sitzungen und Subagenten projektübergreifend als Kacheln. Live mitlesen und eingreifen. | ⌘⇧J |
| **Token-Verbrauch**: laufende Woche, Tage, größte Verbraucher, Wochenbudget. Diagramme aus ODSV. | ⌘⇧K |
| **Aufgeräumte Seitenleiste**: Buttons oben, Abschnitt „Aktuell“, Sitzungen nach Projekt gruppiert. Läufe und Subagenten klappbar unter ihrer Sitzung. Menü ☰ und Wochenleiste unten. | Layout „Inbox“ |
| Zähler für wartende Sitzungen und Erinnerung nach 2 Minuten | Titelleiste / Systemmeldung |
| **Second Brain** (optional): fest oben angepinnter Block in der Seitenleiste mit Routinen-Status, Chats, Schnell-Eingabe und Archiv. Ein Wächter schützt den Vault (keine neuen Ordner, `raw/` nur neu, `Logs/` nur anhängen). | Einstellungen › ODSV-OpenCode |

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

## Second Brain (optional)

Für einen Obsidian-Vault mit Betriebshandbuch `_CLAUDE.md` (Ordnerkarte, Namensregeln, Ablage):

1. Die Agenten aus `agents/` nach `~/.config/opencode/agents/` kopieren:
   - `brain-chat`: deine Chats
   - `brain-routine`: Routine-Läufe
   - `brain-main`: Haupt-Sitzung der Routinen
2. Modelle in den Dateien an dein Gateway anpassen. Voreingestellt sind Modelle hinter einem Provider `litellm`.
   Die Agenten erlauben genau einen Shell-Befehl: `python3 .agents/brain_tools.py …`. Das ist ein **Beispiel** für ein Werkzeug-Skript im Vault. Hast du keins, lösche die Regel. Hast du ein anderes, passe den Pfad in den Agenten an. Der Wächter lässt nur diesen einen Befehl ohne Verkettung zu.
3. In OpenCode unter **Einstellungen › ODSV-OpenCode** den Vault-Pfad eintragen. Das Plugin prüft, ob dort `_CLAUDE.md` liegt. Die Einstellung landet in `~/.config/opencode/odsv-opencode.json`, nicht im Repo.

Danach erscheint über „In Arbeit“ der Block „Second Brain“. Chats sind eigene Sitzungen mit dem Agenten `brain-chat` im Vault. Die Inbox zeigt sie nicht, nur der Block.

Der **Wächter** gilt nur für `brain-chat` und `brain-routine`, nur im Vault, und blockiert:

- neue Ordner
- Änderungen an `.obsidian/`, `.agents/`, `Bases/`, `_CLAUDE.md`
- Überschreiben in `raw/`
- Umschreiben von `Logs/`
- das Leeren von Dateien

Optional in den Einstellungen (bzw. in `odsv-opencode.json` unter `brainGuard`):

- `clarifyFile`: Datei für offene Fragen, relativ zum Vault. Die Meldungen des Wächters nennen sie. Ohne das Feld verweisen sie auf `_CLAUDE.md`.
- `routinePrefixes`: Namenspräfixe deiner Routinen-Automationen. Standard ist `["Brain:"]`.

Ausschalten: Schalter in den Einstellungen, oder die Konfigurationsdatei löschen.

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
