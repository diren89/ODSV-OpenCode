// Lauf-Aufklapper: Zähltext und Zustand – rein, ohne DOM.
import type { RunBlock } from "./sidebar-groups.ts"

export const MAX_RUNS_OPEN = 200

/** „3 Läufe · 1 läuft · 1 wartet“. `plural(key, count)` kommt aus der App-Sprache (Schlüssel: runs.count, sub.running, waiting, sub.failed). */
export function runSummaryText(block: Pick<RunBlock, "total" | "running" | "waiting" | "failed">, plural: (key: string, count: number) => string): string {
  const parts = [plural("runs.count", block.total)]
  if (block.running > 0) parts.push(plural("sub.running", block.running))
  if (block.waiting > 0) parts.push(plural("waiting", block.waiting))
  if (block.failed > 0) parts.push(plural("sub.failed", block.failed))
  return parts.join(" · ")
}

/** Macht aus beliebigen gespeicherten Daten eine Liste von Schlüsseln (ohne Doppelte, höchstens MAX_RUNS_OPEN, die jüngsten bleiben). */
export function normalizeRunsOpen(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const list: string[] = []
  for (const item of raw) {
    if (typeof item !== "string" || !item.includes("|") || seen.has(item)) continue
    seen.add(item)
    list.push(item)
  }
  return list.slice(-MAX_RUNS_OPEN)
}

export function toggleRunOpen(list: readonly string[], key: string): string[] {
  const clean = normalizeRunsOpen(list)
  return clean.includes(key) ? clean.filter((item) => item !== key) : [...clean, key].slice(-MAX_RUNS_OPEN)
}
