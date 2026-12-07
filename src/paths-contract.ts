// Ipc: Pfade im Hauptprozess auflösen (`fs.realpathSync` gibt es nur dort). Es kreuzen nur Pfade die Brücke, nichts Geheimes.
import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

export const Paths = Ipc.define({
  id: "uebersicht.paths",
  methods: {
    /** Echte Pfade (Symlinks aufgelöst) zu den gegebenen Pfaden. Nicht auflösbare Pfade fehlen im Ergebnis. */
    resolve: { input: Schema.Array(Schema.String), output: Schema.Record(Schema.String, Schema.String) },
  },
})
