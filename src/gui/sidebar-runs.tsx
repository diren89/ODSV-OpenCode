// Seitenleiste: Läufe (Kinderprojekte, Hilfsläufe) unter ihrem Hauptprojekt zusammenfassen – ein Aufklapper je Gruppe und Abschnitt.
// Die App-Zeilen der Läufe bleiben im DOM; eingeklappt blendet das CSS sie aus (`data-ueb-run-hidden`). Der Aufklapper ist ein
// eigener Knoten auf Abschnittsebene (wie bei den Subagenten, siehe sidebar-subagents.tsx), `order` kommt aus sidebar-groups.ts.
// Hängt an App-Interna (2.4.4): ohne passende Zeilen tut er nichts.
import { createRoot, createSignal, Show } from "solid-js"
import { render } from "solid-js/web"
import type { Plugin } from "@opencode/plugin/gui"
import type { definition } from "./definition.ts"
import { runKey, type RunBlock } from "../sidebar-groups.ts"
import { runSummaryText, toggleRunOpen } from "../sidebar-runs.ts"

type Ctx = Parameters<Plugin.Setup<typeof definition>>[0]
export const RUN_ATTR = "data-ueb-runs"
const SECTION_KEY = "data-ueb-runs-key"

export interface RunsView {
  /** Nach jedem Ordnen: Aufklapper anlegen, verschieben, entfernen. */
  sync(blocks: ReadonlyMap<Element, readonly RunBlock[]>, sectionKey: (section: Element) => string): void
  stop(): void
}

export function createRunsView(ctx: Ctx): RunsView {
  if (typeof document === "undefined") return { sync() {}, stop() {} }
  const store = ctx.stores.tree
  interface Entry {
    host: HTMLElement
    set: (block: RunBlock) => void
    dispose: () => void
  }
  const entries = new Map<string, Entry>()

  const Toggle = (props: { block: () => RunBlock; id: string; keyOf: string }) => {
    const opened = () => props.block().open
    const text = () => runSummaryText(props.block(), (key, count) => ctx.plural(key, count))
    const status = () => (props.block().waiting > 0 ? "waiting" : props.block().running > 0 ? "running" : props.block().failed > 0 ? "failed" : "idle")
    return (
      <button
        type="button"
        class="uebersicht-sub-toggle uebersicht-runs-toggle"
        aria-expanded={opened()}
        aria-label={`${props.block().head}: ${text()}`}
        onClick={() =>
          store.update((draft) => {
            draft.runsOpen = toggleRunOpen(draft.runsOpen, props.keyOf)
          })
        }
      >
        <ctx.ui.Icon name={opened() ? "chevron-down" : "chevron-right"} size="small" />
        <span class="uebersicht-ring" data-status={status()} role="img" aria-label={ctx.t(`orch.status.${status()}`)} />
        <span class="uebersicht-sub-text">{text()}</span>
      </button>
    )
  }

  const place = (id: string, keyOf: string, section: Element, block: RunBlock) => {
    let entry = entries.get(id)
    if (!entry) {
      const host = document.createElement("div")
      host.setAttribute(RUN_ATTR, block.group)
      host.setAttribute(SECTION_KEY, keyOf)
      const [current, set] = createSignal(block, { equals: false })
      const dispose = createRoot((disposeRoot) => {
        const stopRender = render(() => <Show when={current().total > 0}><Toggle block={current} id={id} keyOf={keyOf} /></Show>, host)
        return () => (stopRender(), disposeRoot())
      })
      entry = { host, set, dispose }
      entries.set(id, entry)
    }
    entry.set(block)
    // Gruppe ohne Hauptzeile: der Aufklapper trägt die Überschrift (CSS ::before wie bei Zeilen, siehe inbox-style.ts).
    if (block.showHead) {
      if (entry.host.getAttribute("data-ueb-group-head") !== block.head) entry.host.setAttribute("data-ueb-group-head", block.head)
    } else if (entry.host.hasAttribute("data-ueb-group-head")) entry.host.removeAttribute("data-ueb-group-head")
    const order = String(block.order)
    if (entry.host.style.order !== order) entry.host.style.order = order
    if (entry.host.parentElement !== section) section.appendChild(entry.host)
  }

  const drop = (id: string) => {
    const entry = entries.get(id)
    if (!entry) return
    entry.dispose()
    entry.host.remove()
    entries.delete(id)
  }

  return {
    sync(blocks, sectionKey) {
      const wanted = new Set<string>()
      for (const [section, list] of blocks) {
        const key = sectionKey(section)
        for (const block of list) {
          const keyOf = runKey(key, block.group)
          // Zeilen können in mehreren Abschnitten dieselbe Gruppe haben: Der Knoten gehört zum Abschnitt (Schlüssel enthält ihn).
          const id = `${keyOf}@${[...document.querySelectorAll("[data-slot=sidebar-inbox] [role=group]")].indexOf(section)}`
          wanted.add(id)
          place(id, keyOf, section, block)
        }
      }
      for (const id of [...entries.keys()]) if (!wanted.has(id)) drop(id)
    },
    stop() {
      for (const id of [...entries.keys()]) drop(id)
    },
  }
}
