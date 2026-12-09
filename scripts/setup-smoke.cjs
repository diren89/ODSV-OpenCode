// Rauchtest: lädt das gebaute Bundle mit Attrappen und führt setup() mit einem Schein-ctx aus,
// der Style-/Item-Funktionen sofort auswertet (wie die App).
const Module = require('module')
const path = require('path')
const origLoad = Module._load
const deep = () => new Proxy(function(){}, { get: (t,k) => k === Symbol.toPrimitive ? () => '' : (k==='then'?undefined:deep()), apply: () => deep(), construct: () => deep() })
Module._load = function (req, parent, isMain) {
  if (req.startsWith('@opencode/plugin')) {
    const reg = (name) => ({ kind: 'registry', id: name })
    return new Proxy({}, { get: (t, k) => {
      if (k === '__esModule') return true
      if (k === 'Plugin') return { define: (d) => d }
      if (k === 'Store') return { global: (s, i) => ({ schema: s, initial: i }), session: (s,i)=>({schema:s,initial:i}) }
      if (k === 'Ipc') return { define: (d) => ({ kind:'ipc', id:d.id, spec:d }) }
      if (k === 'createKeyed') return (src, fn) => { try { const v = src(); if (v) fn(v) } catch (e) { throw e } }
      if (k === 'bindPlugin' || k === 'usePlugin') return () => ({})
      return reg(String(k))
    } })
  }
  return origLoad.apply(this, arguments)
}
// Minimaler DOM-Ersatz: genug, damit Solid lädt und die Beobachter starten (ohne echte Seite).
const el = () => new Proxy({ style: {}, dataset: {}, classList: { add(){}, remove(){}, toggle(){}, contains(){return false} }, children: [], childNodes: [] }, { get: (t,k) => k in t ? t[k] : (typeof k === 'string' && /^(add|remove|set|get|append|insert|replace|query|has|contains|dispatch|focus|blur|closest|matches|observe|disconnect)/.test(k) ? (() => k.startsWith('query') ? (k==='querySelectorAll'?[]:null) : undefined) : undefined) })
global.window = global; global.document = el(); global.document.documentElement = el(); global.document.body = el()
global.document.createElement = el; global.document.createTextNode = el; global.document.createComment = el; global.document.importNode = el
global.MutationObserver = class { observe(){} disconnect(){} takeRecords(){ return [] } }
global.ResizeObserver = class { observe(){} disconnect(){} unobserve(){} }
global.requestAnimationFrame = (f) => setTimeout(f, 0); global.matchMedia = () => ({ matches:false, addEventListener(){}, removeEventListener(){} })
global.document.hidden = false; global.document.addEventListener = () => {}; global.document.removeEventListener = () => {}
global.addEventListener = () => {}; global.removeEventListener = () => {}
const def = require(path.resolve('dist/gui-experimental.cjs'))
const plugin = def.default || def
const added = []
const store = (v) => ({ value: v, update(f) { f(this.value) }, set(n) { this.value = n } })
const ctx = new Proxy({
  add: (registry, item) => { added.push(registry.id); if (typeof item === 'function') item(); return () => {} },
  t: (k) => k, plural: (k) => k, id: 'uebersicht',
  stores: { sections: store({ sections: [], assign: {}, unsortedCollapsed: false, order: {} }), tree: store({ showChildren: false }), usage: store({ weeklyBudget: 0 }), orchestra: store({}), brain: store({ show: true, chats: 5, last: '' }) },
  servers: { get: () => undefined }, locale: { locale: () => 'de' }, icons: {},
  client: deep(), dialogs: deep(), tabs: deep(), toast: deep(), attention: { notify: async () => ({}) }, main: () => deep(),
  onCleanup: () => {},
}, { get: (t, k) => (k in t ? t[k] : deep()) })
let cleanup
try { cleanup = plugin.setup(ctx); console.log('SETUP_OK', added.length, 'Beiträge:', [...new Set(added)].join(',')) }
catch (e) { console.log('SETUP_FEHLER', e && e.message); process.exitCode = 1 }
setTimeout(()=>process.exit(process.exitCode||0), 50)
try { if (typeof cleanup === 'function') cleanup(); console.log('CLEANUP_OK') } catch (e) { console.log('CLEANUP_FEHLER', e.message); process.exitCode = 1 }
