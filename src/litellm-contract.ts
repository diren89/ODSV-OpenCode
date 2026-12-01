// Ipc zwischen Hauptprozess (Abruf) und Fenstern (Leiste). Es kreuzen nur Zahlen und kurze Fehlercodes die Brücke –
// nie Schlüssel, Pfade oder Header.
import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

export const SpendReading = Schema.Struct({
  ok: Schema.Boolean,
  /** Fehlercode, wenn `ok` falsch ist. */
  error: Schema.String,
  /** Gesamtverbrauch des Schlüssels (USD) und Zeitpunkt der Messung. */
  spend: Schema.Number,
  at: Schema.Number,
  /** Verbrauch dieser Woche seit der ersten Messung (USD) und deren Zeitpunkt. */
  measured: Schema.Number,
  since: Schema.Number,
  /** Die erste Messung lag nach Montag 00:00; `gapFrom`…`gapTo` ist der Bereich ohne Messung (aus der Schätzung zu ergänzen). */
  partial: Schema.Boolean,
  gapFrom: Schema.Number,
  gapTo: Schema.Number,
  /** Provider-ID und Modell des Messaufrufs (keine Geheimnisse). */
  provider: Schema.String,
  model: Schema.String,
  /** Kosten des Messaufrufs selbst (USD). */
  callCost: Schema.Number,
})
export type SpendReading = typeof SpendReading.Type

export const LitellmSpend = Ipc.define({
  id: "uebersicht.litellm",
  methods: {
    /** Letzter Stand; ruft höchstens alle 10 Minuten neu ab. */
    spend: { output: SpendReading },
    /** Sofort neu abrufen (nur nach ausdrücklicher Aktion). */
    refresh: { output: SpendReading },
  },
})

export const emptyReading = (): SpendReading => ({
  ok: false,
  error: "",
  spend: 0,
  at: 0,
  measured: 0,
  since: 0,
  partial: false,
  gapFrom: 0,
  gapTo: 0,
  provider: "",
  model: "",
  callCost: 0,
})
