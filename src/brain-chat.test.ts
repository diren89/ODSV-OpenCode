import assert from "node:assert/strict"
import { test } from "node:test"
import {
  chatIds,
  clampChats,
  formatNext,
  inVault,
  isBrainRoutine,
  pickTarget,
  quickAction,
  routineHealth,
  routineRows,
  scheduleText,
  selectChats,
  summarizeRoutines,
  titleFromQuestion,
  type Automation,
  type BrainSession,
} from "./brain-chat.ts"

// Nur erfundene Pfade und Namen.
const VAULT = "/home/x/vault"
const session = (id: string, over: Partial<BrainSession> = {}): BrainSession => ({
  id,
  agent: "brain-chat",
  title: id,
  time: { created: 1, updated: 100 },
  location: { directory: VAULT },
  ...over,
})
const select = (list: BrainSession[], extra: Partial<Parameters<typeof selectChats>[1]> = {}) => selectChats(list, { vault: VAULT, archived: false, ...extra })

test("Chat-Auswahl: nur Chat-Agent, nur Wurzeln, nur im Vault", () => {
  const list = [
    session("a"),
    session("b", { agent: "coordinator" }),
    session("c", { parentID: "a" }),
    session("d", { location: { directory: "/home/x/anderswo" } }),
    session("e", { location: { directory: `${VAULT}/wiki` } }),
    session("f", { location: { directory: "/home/x/vault-zwei" } }),
  ]
  assert.deepEqual(select(list).map((c) => c.id).sort(), ["a", "e"])
})

test("Chat-Auswahl: jüngste zuerst, Grenze, stabile Reihenfolge bei Gleichstand", () => {
  const list = [session("a", { time: { created: 1, updated: 10 } }), session("b", { time: { created: 1, updated: 30 } }), session("c", { time: { created: 1, updated: 20 } }), session("d", { time: { created: 1, updated: 20 } })]
  assert.deepEqual(select(list).map((c) => c.id), ["b", "c", "d", "a"])
  assert.deepEqual(select(list, { limit: 2 }).map((c) => c.id), ["b", "c"])
  assert.deepEqual(select(list, { limit: 0 }), [])
})

test("Chat-Auswahl: aktive und archivierte getrennt, archivierte nach Archivzeit", () => {
  const list = [
    session("a"),
    session("b", { time: { created: 1, updated: 500, archived: 200 } }),
    session("c", { time: { created: 1, updated: 50, archived: 300 } }),
  ]
  assert.deepEqual(select(list).map((c) => c.id), ["a"])
  assert.deepEqual(select(list, { archived: true }).map((c) => c.id), ["c", "b"])
  assert.equal(select(list, { archived: true })[0]!.archived, true)
})

test("Chat-Auswahl: Suche im Titel ohne Groß/Klein", () => {
  const list = [session("a", { title: "Mail-Ordnung klären" }), session("b", { title: "Vorbereitung GLT" })]
  assert.deepEqual(select(list, { query: "mail" }).map((c) => c.id), ["a"])
  assert.deepEqual(select(list, { query: "  glt " }).map((c) => c.id), ["b"])
  assert.equal(select(list, { query: "xyz" }).length, 0)
})

test("Status: wartet vor läuft vor fertig vor ruhend", () => {
  const list = [
    session("w"),
    session("r"),
    session("d", { outcome: "succeeded", time: { created: 1, updated: 100, idle: 90 } }),
    session("i", { outcome: "succeeded", time: { created: 1, updated: 100, idle: 90, viewed: 95 } }),
  ]
  const status = (id: string) => select(list, { running: new Set(["w", "r"]), waiting: new Set(["w"]) }).find((c) => c.id === id)!.status
  assert.equal(status("w"), "waiting")
  assert.equal(status("r"), "running")
  assert.equal(status("d"), "done")
  assert.equal(status("i"), "idle")
})

test("Inbox-Filter: alle Chat-Ids, auch archivierte, nicht Kinder und fremde Agenten", () => {
  const list = [session("a"), session("b", { time: { created: 1, updated: 2, archived: 3 } }), session("c", { agent: "coordinator" }), session("d", { parentID: "a" })]
  assert.deepEqual([...chatIds(list, VAULT)].sort(), ["a", "b"])
  assert.equal(chatIds(list, "").size, 0)
})

test("Vault-Vergleich: Teilpfad, Schrägstrich am Ende, ähnlicher Name, leerer Vault", () => {
  assert.equal(inVault(VAULT, VAULT), true)
  assert.equal(inVault(`${VAULT}/`, VAULT), true)
  assert.equal(inVault(`${VAULT}/wiki/a`, `${VAULT}/`), true)
  assert.equal(inVault("/home/x/vault-zwei", VAULT), false)
  assert.equal(inVault("/home/x", VAULT), false)
  assert.equal(inVault(VAULT, ""), false)
})

test("Titel aus der Frage: erste Zeile, Leerraum, Kürzung an der Wortgrenze", () => {
  assert.equal(titleFromQuestion("  Wie viele   Hubs gibt es?\nZweite Zeile"), "Wie viele Hubs gibt es?")
  assert.equal(titleFromQuestion("\n\n  Was ist offen?  "), "Was ist offen?")
  assert.equal(titleFromQuestion(""), "")
  const long = "Bitte fasse alle offenen Punkte aus den Meetings dieser Woche zusammen und ordne sie nach Thema"
  const cut = titleFromQuestion(long, 40)
  assert.ok(cut.length <= 40 && cut.endsWith("…"), cut)
  assert.ok(!cut.includes("  "))
  assert.equal(titleFromQuestion("x".repeat(100), 20), "x".repeat(19) + "…")
})

test("Schnell-Eingabe: Ziel ist der zuletzt genutzte aktive Chat, sonst der jüngste", () => {
  const chats = select([session("a", { time: { created: 1, updated: 10 } }), session("b", { time: { created: 1, updated: 20 } })])
  assert.equal(pickTarget(chats, "a"), "a")
  assert.equal(pickTarget(chats, "weg"), "b")
  assert.equal(pickTarget(chats, undefined), "b")
  assert.equal(pickTarget([], "a"), undefined)
})

test("Schnell-Eingabe: Enter sendet, ⌘Enter oder kein Chat legt neu an, leer tut nichts", () => {
  assert.deepEqual(quickAction(" Frage ", false, "c1"), { kind: "send", chatID: "c1", text: "Frage" })
  assert.deepEqual(quickAction("Frage", true, "c1"), { kind: "new", text: "Frage" })
  assert.deepEqual(quickAction("Frage", false, undefined), { kind: "new", text: "Frage" })
  assert.deepEqual(quickAction("   ", false, "c1"), { kind: "none" })
})

test("Anzahl Chats: Grenzen 1 bis 10, Standard 5", () => {
  assert.equal(clampChats(undefined), 5)
  assert.equal(clampChats("x"), 5)
  assert.equal(clampChats(0), 1)
  assert.equal(clampChats(99), 10)
  assert.equal(clampChats(3.6), 4)
})

const auto = (name: string, over: Partial<Automation> = {}): Automation => ({
  id: name,
  name,
  directory: "/home/x/other",
  status: "active",
  trigger: { type: "cron", cron: "0 9 * * 1-5", tz: "Europe/Berlin" },
  runCount: 0,
  ...over,
})

test("Routinen-Filter: Namenspräfix, Ordner im Vault, Ordner „Second Brain“; fremde nicht", () => {
  assert.equal(isBrainRoutine(auto("Brain: Morgen"), VAULT), true)
  assert.equal(isBrainRoutine(auto("Team Brain: Report"), VAULT), false, "nicht im Standard")
  assert.equal(isBrainRoutine(auto("Team Brain: Report"), VAULT, ["Brain:", "Team Brain:"]), true)
  assert.equal(isBrainRoutine(auto("Obsidian Tasks", { directory: `${VAULT}/mails` }), VAULT), true)
  assert.equal(isBrainRoutine(auto("Obsidian Tasks", { directory: "/home/x/Projekte/Second Brain/mails" }), ""), true)
  assert.equal(isBrainRoutine(auto("Build nachts"), VAULT), false)
  assert.equal(isBrainRoutine(auto("Brainstorm"), VAULT), false)
})

test("Routinen-Zusammenfassung: aktive, nächster Lauf, Fehler, Warnungen", () => {
  const list = [
    auto("Brain: A", { nextDueAt: 3000, lastOutcome: "fired" }),
    auto("Brain: B", { nextDueAt: 2000 }),
    auto("Brain: C", { status: "paused", nextDueAt: 1000 }),
    auto("Brain: D", { status: "done", lastOutcome: "failed" }),
    auto("Brain: E", { lastOutcome: "late" }),
    auto("Fremd", { nextDueAt: 10 }),
  ]
  const s = summarizeRoutines(list, VAULT)
  assert.equal(s.total, 5)
  assert.equal(s.active, 3)
  assert.equal(s.paused, 1)
  assert.equal(s.next, 2000)
  assert.equal(s.nextName, "Brain: B")
  assert.deepEqual(s.errors.map((a) => a.name), ["Brain: D"])
  assert.deepEqual(s.warnings.map((a) => a.name), ["Brain: E"])
  assert.equal(s.health, "error")
})

test("Routinen-Zusammenfassung: nichts geplant, keine Fehler, leere Liste", () => {
  assert.equal(summarizeRoutines([], VAULT).next, undefined)
  assert.equal(summarizeRoutines([], VAULT).health, "ok")
  const s = summarizeRoutines([auto("Brain: A", { lastOutcome: "fired" })], VAULT)
  assert.equal(s.next, undefined)
  assert.equal(s.health, "ok")
})

test("Gesundheit: failed und expired Fehler, late, skipped, disabled Warnung, fired und leer ok", () => {
  assert.equal(routineHealth("failed"), "error")
  assert.equal(routineHealth("expired"), "error")
  assert.equal(routineHealth("late"), "warn")
  assert.equal(routineHealth("skipped"), "warn")
  assert.equal(routineHealth("disabled"), "warn")
  assert.equal(routineHealth("fired"), "ok")
  assert.equal(routineHealth(undefined), "ok")
})

test("Routinen-Zeilen: Fehler zuerst, dann nächster Lauf, ohne Plan zuletzt", () => {
  const list = [
    auto("Brain: Spät", { nextDueAt: 9000 }),
    auto("Brain: Bald", { nextDueAt: 1000 }),
    auto("Brain: Fehler", { nextDueAt: 5000, lastOutcome: "failed" }),
    auto("Brain: Einmalig", { status: "done" }),
  ]
  assert.deepEqual(routineRows(list, VAULT).map((r) => r.name), ["Brain: Fehler", "Brain: Bald", "Brain: Spät", "Brain: Einmalig"])
})

test("Zeitplan-Text", () => {
  assert.equal(scheduleText({ type: "every", every: "5 minutes" }), "alle 5 minutes")
  assert.equal(scheduleText({ type: "every", every: "1 hour" }), "alle hour")
  assert.equal(scheduleText({ type: "cron", cron: "30 8 * * 1-5" }), "30 8 * * 1-5")
  assert.equal(scheduleText({ type: "at", at: "2027-01-15T09:00" }), "2027-01-15 09:00")
  assert.equal(scheduleText({ type: "event" }), "event")
})

test("Nächster Lauf: heute nur Uhrzeit, in den nächsten Tagen mit Wochentag, später mit Datum", () => {
  const tz = "UTC"
  const now = Date.UTC(2026, 11, 9, 10, 0)
  assert.equal(formatNext(Date.UTC(2026, 11, 9, 16, 0), now, "de", tz), "16:00")
  assert.match(formatNext(Date.UTC(2026, 11, 11, 16, 0), now, "de", tz), /^Fr\.? 16:00$/)
  assert.equal(formatNext(Date.UTC(2027, 0, 15, 9, 0), now, "de", tz), "15.01. 09:00")
})

import { buildOverview } from "./status.ts"
import { brainRowAction } from "./gui/brain-hide.ts"

test("Wartet auf dich: ein wartender Brain-Chat bleibt im Zähler der Übersicht (das Ausblenden betrifft nur Zeilen)", () => {
  const sessions = [
    { id: "chat1", projectID: "p1", title: "Frage", time: { created: 1, updated: 100 } },
    { id: "andere", projectID: "p1", title: "Anderes", time: { created: 1, updated: 90 } },
  ]
  const overview = buildOverview({ sessions, projects: [{ id: "p1", canonical: "/home/x/vault" }], running: [], waiting: ["chat1"] })
  assert.equal(overview.waitingCount, 1)
  assert.equal(overview.waiting[0]!.id, "chat1")
})

test("Ausblenden: Zeile markieren, wieder freigeben, sonst nichts tun", () => {
  const hidden = new Set(["chat1"])
  assert.equal(brainRowAction("chat1", hidden, false), "mark")
  assert.equal(brainRowAction("chat1", hidden, true), "none")
  assert.equal(brainRowAction("andere", hidden, true), "unmark")
  assert.equal(brainRowAction("andere", hidden, false), "none")
  assert.equal(brainRowAction(undefined, hidden, true), "unmark")
  assert.equal(brainRowAction("chat1", new Set(), true), "unmark")
})

test("Routinen-Präfixe: Standard nur `Brain:`, eigene Liste, leerer Eintrag zählt nicht, Ordner-Filter bleibt", () => {
  const other = auto("Team Brain: Bericht")
  assert.equal(isBrainRoutine(other, VAULT), false)
  assert.equal(isBrainRoutine(other, VAULT, ["Team Brain:"]), true)
  assert.equal(isBrainRoutine(auto("Irgendwas"), VAULT, [""]), false)
  assert.equal(isBrainRoutine(auto("Irgendwas", { directory: `${VAULT}/mails` }), VAULT, ["Team Brain:"]), true)
  const list = [auto("Brain: A"), auto("Team Brain: B"), auto("Fremd")]
  assert.equal(summarizeRoutines(list, VAULT).total, 1)
  assert.equal(summarizeRoutines(list, VAULT, ["Brain:", "Team Brain:"]).total, 2)
  assert.deepEqual(routineRows(list, VAULT, ["Brain:", "Team Brain:"]).map((r) => r.name), ["Brain: A", "Team Brain: B"])
})
