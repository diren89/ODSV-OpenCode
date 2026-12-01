import assert from "node:assert/strict"
import { test } from "node:test"
import { decide } from "./gui/inbox-current.ts"

const row = (o: Partial<Parameters<typeof decide>[0]>) => ({ fresh: false, marked: false, active: false, pending: false, ...o })

test("frisch fertig wird markiert und bleibt markiert", () => {
  assert.equal(decide(row({ fresh: true })), "mark")
  assert.equal(decide(row({ fresh: true, marked: true })), "keep")
})

test("gelesen, aber noch angesehen: bleibt in Aktuell", () => {
  assert.equal(decide(row({ marked: true, active: true })), "keep")
})

test("gelesen und abgewählt: Entfernen planen, nicht doppelt", () => {
  assert.equal(decide(row({ marked: true })), "schedule")
  assert.equal(decide(row({ marked: true, pending: true })), "none")
})

test("gewöhnliche Zeile bleibt unberührt", () => {
  assert.equal(decide(row({})), "none")
  assert.equal(decide(row({ active: true })), "none")
})
