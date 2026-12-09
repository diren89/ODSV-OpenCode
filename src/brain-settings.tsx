// Einstellungsseite „ODSV-OpenCode“: Brain-Block und Schreibwächter. Der Vault-Pfad wird vom Hauptprozess gelesen, geprüft
// (Ordner existiert, enthält _CLAUDE.md) und in die Konfigurationsdatei geschrieben (brain-main.ts); hier steht er nicht im Speicher des Plugins.
import { createSignal, onMount, Show } from "solid-js"
import type { Plugin } from "@opencode/plugin/gui"
import type { definition } from "./gui/definition.ts"
import { BrainConfig, type BrainSettingsWire } from "./brain-contract.ts"
import { clampChats, MAX_CHATS } from "./brain-chat.ts"

type Ctx = Parameters<Plugin.Setup<typeof definition>>[0]

export function BrainSettings(props: { ctx: Ctx; onSaved: () => void }) {
  const ctx = props.ctx
  const ui = ctx.ui
  const store = ctx.stores.brain
  const [current, setCurrent] = createSignal<BrainSettingsWire | undefined>()
  const [path, setPath] = createSignal("")
  const [clarify, setClarify] = createSignal("")
  const [prefixes, setPrefixes] = createSignal("")
  const [error, setError] = createSignal("")
  const [saved, setSaved] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const brain = () => ctx.main(BrainConfig)

  const load = async () => {
    try {
      const value = await brain().read()
      setCurrent(value)
      setPath(value.vault)
      setClarify(value.clarifyFile)
      setPrefixes(value.routinePrefixes.join(", "))
    } catch (failure) {
      console.warn("[uebersicht] brain settings", failure)
    }
  }
  onMount(() => void load())

  const guard = () => current()?.guard ?? true
  const save = async () => {
    setBusy(true)
    setSaved(false)
    try {
      const result = await brain().save({ vault: path(), guard: guard(), clarifyFile: clarify(), routinePrefixes: prefixes().split(",").map((part) => part.trim()).filter((part) => part !== "") })
      setError(result.ok ? "" : result.error)
      if (result.ok) {
        setSaved(true)
        await load()
        props.onSaved()
      }
    } catch {
      setError("WRITE")
    } finally {
      setBusy(false)
    }
  }
  const setGuard = async (on: boolean) => {
    const before = current()
    if (before) setCurrent({ ...before, guard: on })
    try {
      const result = await brain().setGuard(on)
      if (!result.ok) {
        setError(result.error)
        await load()
      } else setError("")
    } catch {
      await load()
    }
  }
  const dirty = () => path().trim() !== (current()?.vault ?? "") || clarify().trim() !== (current()?.clarifyFile ?? "") || prefixes().trim() !== (current()?.routinePrefixes.join(", ") ?? "")

  return (
    <ui.SettingsLayout title={ctx.t("brain.settings.title")} description={ctx.t("brain.settings.description")}>
      <ui.SettingsSection title={ctx.t("brain.settings.section")} footer={<Show when={error() || saved()}>{error() ? ctx.t(`brain.err.${error()}`) : ctx.t("brain.settings.vault.saved")}</Show>}>
        <ui.SettingsRow id="brain-show" title={ctx.t("brain.settings.show")} description={ctx.t("brain.settings.show.description")}>
          <ui.Switch
            label={ctx.t("brain.settings.show")}
            hideLabel
            checked={store.value.show !== false}
            onChange={(on) =>
              store.update((draft) => {
                draft.show = on
              })
            }
          />
        </ui.SettingsRow>
        <ui.SettingsRow id="brain-vault" title={ctx.t("brain.settings.vault")} description={ctx.t("brain.settings.vault.description")}>
          <div style={{ display: "flex", gap: "8px", "align-items": "center", "min-width": "0" }}>
            <ui.TextInput label={ctx.t("brain.settings.vault")} value={path()} onInput={(value) => (setPath(value), setSaved(false))} onSubmit={() => void save()} invalid={!!error()} class="uebersicht-brain-path" />
            <ui.Button variant="contrast" busy={busy()} onClick={() => void save()} disabled={!dirty()}>
              {ctx.t("brain.settings.vault.save")}
            </ui.Button>
          </div>
        </ui.SettingsRow>
        <ui.SettingsRow id="brain-clarify" title={ctx.t("brain.settings.clarify")} description={ctx.t("brain.settings.clarify.description")}>
          <ui.TextInput label={ctx.t("brain.settings.clarify")} placeholder={ctx.t("brain.settings.clarify.placeholder")} value={clarify()} onInput={(value) => (setClarify(value), setSaved(false))} onSubmit={() => void save()} class="uebersicht-brain-path" />
        </ui.SettingsRow>
        <ui.SettingsRow id="brain-prefixes" title={ctx.t("brain.settings.prefixes")} description={ctx.t("brain.settings.prefixes.description")}>
          <ui.TextInput label={ctx.t("brain.settings.prefixes")} placeholder="Brain:" value={prefixes()} onInput={(value) => (setPrefixes(value), setSaved(false))} onSubmit={() => void save()} class="uebersicht-brain-path" />
        </ui.SettingsRow>
        <ui.SettingsRow id="brain-guard" title={ctx.t("brain.settings.guard")} description={ctx.t("brain.settings.guard.description")}>
          <ui.Switch label={ctx.t("brain.settings.guard")} hideLabel checked={guard()} disabled={!current()?.configured} onChange={(on) => void setGuard(on)} />
        </ui.SettingsRow>
        <ui.SettingsRow id="brain-chats" title={ctx.t("brain.settings.chats")} description={ctx.t("brain.settings.chats.description")}>
          <ui.Select
            label={ctx.t("brain.settings.chats")}
            options={Array.from({ length: MAX_CHATS }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))}
            value={String(clampChats(store.value.chats))}
            onChange={(value) =>
              store.update((draft) => {
                draft.chats = clampChats(Number(value))
              })
            }
          />
        </ui.SettingsRow>
      </ui.SettingsSection>
    </ui.SettingsLayout>
  )
}
