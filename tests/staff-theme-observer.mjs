// Regression test: the Staff OS theme script must not feed its own MutationObserver.
// gc-staff-preferences-20261003.js calls mount() on every DOM change under <body>. If mount() changes the DOM again even
// when nothing is different (for example by re-assigning the button text), the observer fires forever and the signed-in
// Staff OS freezes. This runs the script with a small DOM whose observer delivers a record for every text change and
// checks that the theme button settles after its first render.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(join(ROOT, 'gc-staff-preferences-20261003.js'), 'utf8')

let failures = 0
const ok = (label, passed, detail = '') => {
  if (passed) console.log(`  ✓ ${label}`)
  else { failures++; console.error(`FAIL ${label}${detail ? ' ' + detail : ''}`) }
}

const run = (storedTheme) => {
  const observers = []
  let pending = false
  let textWrites = 0
  let deliveries = 0
  // Like the browser: a childList change queues one observer delivery; changes made during a delivery queue another.
  const notify = () => { pending = true }
  const makeButton = () => {
    const attributes = {}
    let text = ''
    return {
      dataset: {},
      handlers: {},
      title: '',
      get textContent() { return text },
      set textContent(value) { textWrites++; text = String(value); notify() },
      getAttribute(name) { return Object.hasOwn(attributes, name) ? attributes[name] : null },
      setAttribute(name, value) { attributes[name] = String(value) },
      addEventListener(type, handler) { this.handlers[type] = handler },
    }
  }
  let button = null
  const top = {
    get firstChild() { return null },
    querySelector(selector) { return selector === 'button[data-staff-theme]' ? button : null },
    insertBefore(element) { button = element; notify() },
  }
  const shell = { querySelector(selector) { return selector === '.top-actions' ? top : null } }
  const document = {
    readyState: 'complete',
    body: {},
    documentElement: { dataset: {}, style: {} },
    querySelector(selector) {
      if (selector === '.gc-shell') return shell
      if (selector === 'button[data-staff-theme]') return button
      return null
    },
    createElement() { return makeButton() },
    addEventListener() {},
  }
  const values = { 'gc-staff-theme': storedTheme }
  const localStorage = { getItem: (key) => values[key] ?? null, setItem: (key, value) => { values[key] = value } }
  class MutationObserver {
    constructor(callback) { this.callback = callback; observers.push(this) }
    observe() {}
    disconnect() {}
  }
  runInNewContext(source, { document, localStorage, MutationObserver })
  // Deliver queued records until the page is quiet, with a hard cap so a loop shows up as a failure, not a hang.
  while (pending && deliveries < 50) {
    pending = false
    deliveries++
    for (const observer of observers) observer.callback([])
  }
  const settled = !pending
  // A later, unrelated DOM change (for example another panel re-rendering) must not rewrite the button either.
  const before = textWrites
  for (const observer of observers) observer.callback([])
  return { settled, deliveries, textWrites, rewroteOnUnrelatedChange: textWrites !== before, button, values }
}

console.log('Staff theme toggle and DOM observer')
for (const theme of ['dark', 'light']) {
  const r = run(theme)
  ok(`${theme} theme: the observer settles instead of looping (${r.deliveries} deliveries)`, r.settled && r.deliveries <= 3, JSON.stringify({ deliveries: r.deliveries, textWrites: r.textWrites }))
  ok(`${theme} theme: the button text is written once`, r.textWrites === 1, `writes=${r.textWrites}`)
  ok(`${theme} theme: an unrelated DOM change does not rewrite the button`, !r.rewroteOnUnrelatedChange)
  ok(`${theme} theme: label and pressed state are correct`,
    r.button?.textContent === (theme === 'dark' ? '☼ ڕووناک' : '☾ تاریک') && r.button?.getAttribute('aria-pressed') === String(theme === 'light'))
}
const toggled = run('dark')
toggled.button.handlers.click()
ok('clicking the toggle still switches dark → light and saves it',
  toggled.button.textContent === '☾ تاریک' && toggled.values['gc-staff-theme'] === 'light' && toggled.button.getAttribute('aria-pressed') === 'true')

if (failures) { console.error(`${failures} staff theme observer check(s) failed.`); process.exit(1) }
console.log('Staff theme toggle and DOM observer: all checks passed.')
