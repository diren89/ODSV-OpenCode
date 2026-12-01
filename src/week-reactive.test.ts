import assert from "node:assert/strict"
import { test } from "node:test"
import { createMemo, createRoot, createSignal } from "solid-js"
import { createStore, produce, reconcile } from "solid-js/store"
import { parseBudgetInput, resolveBudget, weekState } from "./usage.ts"
import { makeFormat, weekTexts } from "./usage-view.ts"

// Nachbau des Host-Speichers (vVt im App-Bundle): Solid-Store, `value` als Getter, update per produce.
function hostStore() {
  const [store, setStore] = createStore({ weeklyBudget: 0 })
  return {
    get value() { return store },
    update(fn: (draft: { weeklyBudget: number }) => void) { setStore(produce(fn)) },
    set(next: { weeklyBudget: number }) { setStore(reconcile(next)) },
  }
}

const t = (key: string, p: Record<string, string | number> = {}) => (key === "week.line" ? `Woche · ${p.spent} von ${p.budget}` : key === "week.tip.budget.manual" ? `Budget: manuell ${p.budget}` : key === "week.tip.budget.auto" ? `Budget: automatisch ${p.budget}` : key)

// Läuft nur mit der Browser-Bedingung von solid-js (`node --conditions=browser`): Der Server-Build von Solid ist nicht reaktiv.
test("Wochenleiste rechnet neu, wenn das Budget im Speicher geändert wird (ohne Owner wie in week-bar.tsx)", () => {
  const store = hostStore()
  const [auto] = createSignal<number | undefined>(98.58)
  const now = new Date(2026, 11, 2, 12)
  const lines: string[] = []
  const tips: string[] = []
  createRoot((dispose) => {
    const budget = createMemo(() => resolveBudget(store.value.weeklyBudget, auto()))
    const state = createMemo(() => weekState(156.1, budget().value, now))
    const texts = createMemo(() => weekTexts({ spent: 156.1, budget: budget().value, source: budget().source, state: state(), now, weeks: 4, cost: "litellm" }, makeFormat("de-DE"), t, "de-DE"))
    const read = () => (lines.push(texts().percent), tips.push(texts().tooltip.split("\n").find((l) => l.startsWith("Budget")) ?? ""))
    read()
    store.update((d) => { d.weeklyBudget = 150 })
    read()
    const parsed = parseBudgetInput("1.200,00")
    if (parsed.kind === "value") store.update((d) => { d.weeklyBudget = parsed.value })
    read()
    store.set({ weeklyBudget: 0 })
    read()
    dispose()
  })
  assert.deepEqual(lines, ["158 % · week.over", "104 % · week.over", "13 %", "158 % · week.over"])
  assert.match(tips[0]!, /automatisch/)
  assert.match(tips[1]!, /manuell 150/)
  assert.match(tips[2]!, /manuell 1\.200/)
  assert.match(tips[3]!, /automatisch/)
})
