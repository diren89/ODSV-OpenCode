import assert from "node:assert/strict"
import { test } from "node:test"
import { createVcsCache } from "./vcs.ts"

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

test("lädt je Schlüssel einmal, begrenzt die Parallelität und meldet Änderungen", async () => {
  let active = 0
  let peak = 0
  const calls: string[] = []
  let changes = 0
  const cache = createVcsCache(
    async (key: string) => {
      calls.push(key)
      active++
      peak = Math.max(peak, active)
      await tick()
      active--
      return key.toUpperCase()
    },
    { concurrency: 2, onChange: () => changes++ },
  )
  cache.request(["a", "b", "c", "d", "a"])
  cache.request(["a"])
  assert.equal(cache.peek("a")?.state, "loading")
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(calls.sort(), ["a", "b", "c", "d"])
  assert.equal(peak, 2)
  assert.equal(changes, 4)
  const entry = cache.peek("c")
  assert.equal(entry?.state === "ready" && entry.value, "C")
  cache.request(["a", "b"]) // frisch: kein erneutes Laden
  await tick()
  assert.equal(calls.length, 4)
})

test("Ergebnisse gelten nach TTL nicht mehr; alter Wert bleibt bis zum neuen sichtbar", async () => {
  let time = 0
  let n = 0
  const cache = createVcsCache(async () => ++n, { ttl: 60_000, now: () => time })
  cache.request(["a"])
  await tick()
  time = 59_000
  cache.request(["a"])
  await tick()
  assert.equal(n, 1)
  time = 61_000
  cache.request(["a"])
  const old = cache.peek("a")
  assert.equal(old?.state === "ready" && old.value, 1)
  await tick()
  const next = cache.peek("a")
  assert.equal(next?.state === "ready" && next.value, 2)
})

test("Fehler werden still gemerkt und erst nach TTL wiederholt", async () => {
  let time = 0
  let n = 0
  const cache = createVcsCache(async () => { n++; throw new Error("x") }, { ttl: 1000, now: () => time })
  cache.request(["a"])
  await tick()
  assert.equal(cache.peek("a")?.state, "error")
  cache.request(["a"])
  await tick()
  assert.equal(n, 1)
  time = 2000
  cache.request(["a"])
  await tick()
  assert.equal(n, 2)
})

test("nach dispose kommt nichts mehr", async () => {
  let changes = 0
  const cache = createVcsCache(async () => 1, { onChange: () => changes++ })
  cache.request(["a"])
  cache.dispose()
  await tick()
  assert.equal(changes, 0)
  assert.equal(cache.peek("a"), undefined)
})
