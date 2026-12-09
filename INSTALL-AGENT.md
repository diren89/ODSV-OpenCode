# INSTALL-AGENT.md – ODSV-OpenCode für OpenCode Desktop

Du bist ein KI-Agent und installierst dieses Plugin für deinen Nutzer.
Quelle: https://github.com/diren89/ODSV-OpenCode

## Grundregeln

1. Nichts überschreiben, ohne zu fragen. Vor Änderungen an der Konfiguration ein Backup anlegen.
2. Fragen gebündelt stellen (Frage-Werkzeug, falls vorhanden), mit Empfehlung.
3. Jeden Schritt an der Wirkung prüfen und am Ende kurz berichten.

## Schritt 1 – Voraussetzungen

```bash
opencode --version
git --version
```

- OpenCode Desktop muss installiert sein. Fehlt es, auf https://opencode.ai verweisen und abbrechen.
- Version deutlich anders als 2.4.x (getestet: 2.4.4 bis 2.5.0): dem Nutzer sagen, dass Seitenleisten-Teile eventuell nicht greifen. Installieren geht trotzdem.
- Node/npm wird nicht gebraucht, `dist/` enthält den fertigen Build.

## Schritt 2 – Klonen

Der Zielordner MUSS `uebersicht` heißen. Das ist die Plugin-ID, daran hängen gespeicherte Einstellungen.

```bash
TARGET="$HOME/opencode-plugins/uebersicht"
if [ -d "$TARGET/.git" ]; then
  git -C "$TARGET" pull --ff-only          # Update
elif [ -e "$TARGET" ]; then
  echo "Existiert ohne Git: $TARGET"       # Nutzer fragen: Backup (mv) und neu klonen?
else
  mkdir -p "$HOME/opencode-plugins" && git clone https://github.com/diren89/ODSV-OpenCode "$TARGET"
fi
ls "$TARGET/dist/gui-experimental.cjs"
```

Ohne git: Release-ZIP von https://github.com/diren89/ODSV-OpenCode/releases laden und den Inhalt nach `$TARGET` entpacken.

## Schritt 3 – In der Konfiguration eintragen

Datei: `~/.config/opencode/opencode.json`. Gibt es nur `opencode.jsonc`, diese nehmen und Kommentare erhalten.

```bash
cp ~/.config/opencode/opencode.json ~/.config/opencode/opencode.json.bak-vor-odsv-opencode-$(date +%Y%m%d) 2>/dev/null
python3 - "$HOME/opencode-plugins/uebersicht" <<'PY'
import json, os, sys
p = os.path.expanduser("~/.config/opencode/opencode.json")
d = json.load(open(p)) if os.path.exists(p) else {"$schema": "https://opencode.ai/config.json"}
lst = d.setdefault("plugins", [])
if sys.argv[1] not in lst: lst.append(sys.argv[1])
json.dump(d, open(p, "w"), indent=2, ensure_ascii=False); print("plugins:", lst)
PY
```

Nur das Feld `"plugins"` ändern; alles andere bleibt, wie es ist.

## Schritt 4 – Prüfen

```bash
python3 -m json.tool ~/.config/opencode/opencode.json >/dev/null && echo JSON_OK
opencode api get /api/plugin | python3 -c "import json,sys; d=json.load(sys.stdin); d=d.get('data',d); print([p for p in d if p.get('id')=='uebersicht'])"
```

Erwartet wird `uebersicht` mit `features.gui: true` und `state.status: active`. Läuft kein Server, soll der Nutzer die App neu starten; danach erneut prüfen.

## Schritt 5 – Hinweise an den Nutzer (nichts selbst ändern)

- App **neu starten**.
- **Einstellungen › Darstellung › Theme = „ODSV“**, dunkel oder hell.
- **Einstellungen › Allgemein › Interface layout = „Inbox“**. Nur dann greift die Seitenleiste.
- Optional: **Einstellungen › Benachrichtigungen** › Systemmeldungen für „Agent“, damit die 2-Minuten-Erinnerung als Systemmeldung erscheint.
- Optional: **Token-Verbrauch (⌘⇧K) › Wochenbudget** eintragen. Die Leiste unten in der Seitenleiste nutzt den Wert.

## Schritt 5b – Second Brain (nur auf Wunsch des Nutzers)

Frage den Nutzer, ob er einen Obsidian-Vault mit `_CLAUDE.md` als Second Brain nutzt. Nur dann:

1. `agents/brain-*.md` nach `~/.config/opencode/agents/` kopieren. Vorhandene Dateien gleichen Namens nicht überschreiben, ohne zu fragen.
2. Modelle in den drei Dateien prüfen: `model: litellm/…`. Gibt es beim Nutzer keinen Provider `litellm` oder diese Modelle, ihn fragen und anpassen.
3. Dem Nutzer sagen: In OpenCode **Einstellungen › ODSV-OpenCode › Vault-Pfad** eintragen. Den Pfad nicht selbst raten.

## Schritt 6 – Bericht

Kurz an den Nutzer:
- Installationsort und Backup-Pfad
- Prüfergebnis aus Schritt 4
- die Hinweise aus Schritt 5
- Kurzbefehle: ⌘⇧U Übersicht, ⌘⇧J Orchestrierung, ⌘⇧K Token-Verbrauch

## Rückbau

1. Den Pfad aus `"plugins"` entfernen oder das Backup zurückkopieren.
2. Das Theme zurückstellen.
3. Die App neu starten.
4. Optional `~/opencode-plugins/uebersicht` löschen.
