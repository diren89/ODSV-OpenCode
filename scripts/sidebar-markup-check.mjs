// Prüft die Seitenleisten-Beschriftung im echten Chromium mit dem Zeilen-Markup der App (Stand 2.4.4):
// Zeile 1 = Sitzungstitel (span.truncate), Zeile 2 (span.ps-6) = Projektname (ebenfalls span.truncate).
// Erwartet: Bei Läufen ändert sich NUR Zeile 2 („Hauptprojekt › Lauf“), der Titel bleibt sichtbar.
// Aufruf: source ~/.config/opencode/odsv-env/env.sh && node scripts/sidebar-markup-check.mjs
import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
const require = createRequire(import.meta.url)
const { chromium } = require("playwright")
const { build } = await import("vite")

// Beobachter-Modul für den Browser bündeln (ohne App).
const out = await build({
  logLevel: "silent",
  configFile: false,
  build: { write: false, lib: { entry: decodeURIComponent(new URL("../src/gui/sidebar-groups.ts", import.meta.url).pathname), formats: ["iife"], name: "SG" }, minify: false },
})
const code = out[0].output[0].code
const css = (await import("../src/gui/inbox-style.ts")).inboxCss("Aktuell", "Suche") + (await import("../src/gui/brain-style.ts")).brainCss
const hideOut = await build({
  logLevel: "silent",
  configFile: false,
  build: { write: false, lib: { entry: decodeURIComponent(new URL("../src/gui/brain-hide.ts", import.meta.url).pathname), formats: ["iife"], name: "BH" }, minify: false },
})
const hideCode = hideOut[0].output[0].code

const row = (n, title, project) => `<button type="button" data-slot="sidebar-inbox-item" data-status="ready" data-n="${n}" class="group flex h-[54px] w-full shrink-0 flex-col gap-1.5" style="height:54px;width:100%">
  <span class="flex h-4 w-full min-w-0 shrink-0 items-center gap-2"><span class="flex size-4 shrink-0"></span><span dir="auto" class="min-w-0 flex-1 truncate">${title}</span></span>
  <span class="relative flex h-4 w-full min-w-0 shrink-0 items-center gap-2 ps-6"><span class="flex min-w-0 flex-1 items-center gap-2 overflow-hidden"><span dir="auto" class="min-w-0 truncate">${project}</span></span><span class="ms-auto">1 h</span></span>
</button>`
// Aufbau wie App 2.4.4: Abschnitte im Scroll-Container, „In Arbeit“ als eigener Block hinter dem Scroll-Container.
const html = `<!doctype html><html><head><style>.ueb-flex-col{display:flex;flex-direction:column}${css}</style></head><body style="width:240px"><div data-slot="sidebar-inbox" style="display:flex;flex-direction:column;height:900px">
<div role="group" aria-labelledby="x-needs" style="display:flex;flex-direction:column"><div id="x-needs">Erfordert Aufmerksamkeit</div><div class="flex flex-col gap-0.5">
${row(6, "Wartet-Frage", "brain")}
</div></div>
<div data-slot="sidebar-inbox-scroll" class="ueb-flex-col">
<div role="group" aria-labelledby="x-recent" style="display:flex;flex-direction:column"><div id="x-recent">Zuletzt</div><div class="flex flex-col gap-0.5">
${row(1, "Haupt-Titel", "haupt")}${row(2, "Lauf-Titel", "lauf-a")}${row(3, "Anderes", "blog")}
</div></div></div>
<div data-slot="sidebar-inbox-working" role="group" aria-labelledby="x-working" style="display:flex;flex-direction:column"><span aria-hidden="true"></span><div id="x-working">In Arbeit</div><div data-scrollable class="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
${row(4, "Haupt-Arbeit", "haupt")}${row(5, "Lauf-Arbeit", "lauf-b")}${row(7, "Arbeits-Chat", "brain")}
</div></div>
<div data-ueb-brain-block id="brain-node"><div class="uebersicht-brain">Brain-Block</div></div>
</div></body></html>`

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage()
await page.setContent(html)
await page.addScriptTag({ content: code })
await page.addScriptTag({ content: hideCode })
const result = await page.evaluate(async () => {
  // NUL im Attribut wie in der App (per setAttribute; im HTML-Text würde der Browser es ersetzen).
  for (const el of document.querySelectorAll('[data-n]')) el.setAttribute('data-focus-key', 'inbox:sidecar\u0000s' + el.getAttribute('data-n'))
  document.querySelector('[data-n="5"]').setAttribute('data-ueb-current', '')
  const projects = { s1: "P", s2: "L", s3: "B", s4: "P", s5: "M" }
  const lookup = { projectOf: (id) => projects[id], mainOf: (p) => (p === "L" || p === "M" ? "P" : p), isHelper: () => false, isChild: (p) => p === "L" || p === "M", nameOf: (p) => ({ P: "haupt", L: "lauf-a", M: "lauf-b", B: "blog" })[p] }
  // Lauf-Aufklapper in „Zuletzt“ offen, in „In Arbeit“ zu (Standard).
  const h = window.SG.watchSidebarGroups({ lookup, options: { runsOpen: new Set(["recent|P"]) }, mode: "groups" })
  await new Promise((r) => setTimeout(r, 50))
  const rows = [...document.querySelectorAll("[data-slot=sidebar-inbox-item]")].sort((a, b) => Number(a.dataset.n) - Number(b.dataset.n))
  const read = (el) => {
    const t = el.querySelectorAll("span.truncate")
    const before = (x) => getComputedStyle(x, "::before").content
    return { titleText: t[0].textContent, titleSize: getComputedStyle(t[0]).fontSize, titleBefore: before(t[0]), projectSize: getComputedStyle(t[1]).fontSize, projectBefore: before(t[1]) }
  }
  const vis = (el) => getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 0
  const r = {
    main: read(rows[0]),
    run: read(rows[1]),
    // In Arbeit (eigener Block): Hauptzeile sichtbar, Lauf eingeklappt (versteckt)
    workMainVisible: vis(rows[3]),
    workRunHidden: rows[4].hasAttribute("data-ueb-run-hidden") && !vis(rows[4]),
    workToggle: !!document.querySelector('[data-slot=sidebar-inbox-working] > [data-ueb-runs]') || 'kein Aufklapper (runs-Ansicht nicht im Test)',
    workRunHead: rows[4].getAttribute('data-ueb-group-head'),
    workSection: rows[4].closest("[role=group]")?.getAttribute("aria-labelledby"),
    workAttrs: [rows[3], rows[4]].map((x) => [...x.attributes].filter((a) => a.name.startsWith("data-ueb") || a.name === "style").map((a) => a.name + "=" + a.value).join(" | ")),
    // Zuletzt: Lauf offen → sichtbar und unter der Hauptzeile
    recentRunVisible: vis(rows[1]),
    recentOrderOk: Number(rows[1].style.order) > Number(rows[0].style.order),
  }
  h.stop()
  // Brain-Block: steht über „In Arbeit“ (Anordnung wie in der App: order), und Brain-Chats sind in der Inbox ausgeblendet.
  const ids = { s6: true, s7: true }
  const hide = window.BH.watchBrainRows()
  hide.update(new Set(["s6", "s7"]))
  await new Promise((r) => setTimeout(r, 50))
  const vis2 = (el) => getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 0
  const block = document.getElementById("brain-node")
  const working = document.querySelector("[data-slot=sidebar-inbox-working]")
  const needs = document.querySelector('[aria-labelledby="x-needs"]')
  const recent = document.querySelector('[aria-labelledby="x-recent"]')
  const top = (el) => el.getBoundingClientRect().top
  r.brain = {
    blockVisible: vis2(block),
    blockAboveWorking: top(block) < top(working),
    // Fest ganz oben: vor „Erfordert Aufmerksamkeit“ und allen anderen Abschnitten.
    blockAboveNeeds: top(block) < top(needs),
    blockAboveRecent: top(block) < top(recent),
    waitRowHidden: !vis2(document.querySelector('[data-n="6"]')),
    workRowHidden: !vis2(document.querySelector('[data-n="7"]')),
    otherRowsVisible: [1, 2, 3, 4].every((n) => vis2(document.querySelector(`[data-n="${n}"]`))) || 'Lauf-Zeilen nach h.stop() ohne Gruppierung',
    tops: { needs: top(needs), block: top(block), working: top(working), recent: top(recent), orders: [needs, block, working, recent].map((e) => getComputedStyle(e).order) },
    markedCount: document.querySelectorAll("[data-ueb-brain]").length,
  }
  // Angepinnt: Nach dem Scrollen der Inbox bleibt der Block oben sichtbar (sticky).
  const inbox = document.querySelector("[data-slot=sidebar-inbox]")
  inbox.style.height = "300px"; inbox.style.overflowY = "auto"
  const before = top(block)
  inbox.scrollTop = 400
  await new Promise((r) => setTimeout(r, 30))
  r.brain.stickyAfterScroll = Math.abs(top(block) - inbox.getBoundingClientRect().top) < 2 && inbox.scrollTop > 0
  r.brain.scrolled = { before, after: top(block), inboxTop: inbox.getBoundingClientRect().top, scrollTop: inbox.scrollTop }
  inbox.scrollTop = 0
  hide.update(new Set())
  await new Promise((r) => setTimeout(r, 50))
  r.brain.releasedWaitRow = vis2(document.querySelector('[data-n="6"]'))
  hide.stop()
  return r
})
await browser.close()
console.log(JSON.stringify(result, null, 1))
const ok =
  result.run.titleSize !== "0px" && result.run.titleBefore === "none" &&
  result.run.projectSize === "0px" && result.run.projectBefore.includes("haupt › lauf-a") &&
  result.main.titleSize !== "0px" && result.main.projectBefore === "none" &&
  result.workMainVisible && result.workRunHidden && result.recentRunVisible && result.recentOrderOk &&
  result.brain.blockVisible && result.brain.blockAboveWorking && result.brain.blockAboveNeeds && result.brain.stickyAfterScroll && result.brain.waitRowHidden && result.brain.workRowHidden && result.brain.markedCount === 2 && result.brain.releasedWaitRow
console.log(ok ? "MARKUP_OK" : "MARKUP_FEHLER")
process.exit(ok ? 0 : 1)
