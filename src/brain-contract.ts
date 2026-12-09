// Ipc zwischen Hauptprozess und Fenstern für die Brain-Einstellungen. Der Vault-Pfad liegt nur in der Konfigurationsdatei
// (brain-config.ts, geschrieben und gelesen im Hauptprozess); das Fenster bekommt ihn zur Anzeige und schickt Änderungen zurück.
import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

export const BrainSettingsWire = Schema.Struct({
  vault: Schema.String,
  guard: Schema.Boolean,
  configured: Schema.Boolean,
  clarifyFile: Schema.String,
  routinePrefixes: Schema.Array(Schema.String),
})
export type BrainSettingsWire = typeof BrainSettingsWire.Type

/** `ok` oder ein Fehlercode (EMPTY, NOT_ABSOLUTE, NOT_FOUND, NOT_A_DIR, NO_CLAUDE_MD, WRITE). */
export const BrainSaveWire = Schema.Struct({ ok: Schema.Boolean, error: Schema.String })
export type BrainSaveWire = typeof BrainSaveWire.Type

export const BrainSave = Schema.Struct({ vault: Schema.String, guard: Schema.Boolean, clarifyFile: Schema.String, routinePrefixes: Schema.Array(Schema.String) })

export const BrainConfig = Ipc.define({
  id: "uebersicht.brain",
  methods: {
    read: { output: BrainSettingsWire },
    /** Prüft den Pfad (existiert, Ordner, enthält `_CLAUDE.md`) und speichert nur bei Erfolg. */
    save: { input: BrainSave, output: BrainSaveWire },
    /** Nur den Wächter-Schalter ändern. */
    setGuard: { input: Schema.Boolean, output: BrainSaveWire },
  },
})
