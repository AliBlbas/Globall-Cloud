// The homepage recovery core (gc-csp-scripts/index-inline-2.js) still calls renderAdminGate() when the Supabase SDK
// becomes ready, but the current homepage has no legacy admin gate. It must return quietly instead of throwing
// "Cannot read properties of null (reading 'style')" (seen by the live homepage smoke test on 2026-12-10).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(join(ROOT, 'gc-csp-scripts/index-inline-2.js'), 'utf8')
const start = source.indexOf('async function renderAdminGate(){')
if (start < 0) { console.error('FAIL renderAdminGate not found'); process.exit(1) }
// Take the function on its own (balanced braces) and run it with a page that has no admin gate elements.
let depth = 0, end = -1
for (let i = source.indexOf('{', start); i < source.length; i++) {
  if (source[i] === '{') depth++
  else if (source[i] === '}' && --depth === 0) { end = i + 1; break }
}
const fn = source.slice(start, end)
let failures = 0
for (const sbValue of ['null', '{ auth: { getSession: async () => ({ data: { session: null } }) } }']) {
  const context = { document: { getElementById: () => null }, showLockoutMessage() {}, result: null }
  vm.createContext(context)
  try {
    await vm.runInContext(`const sb = ${sbValue};\n${fn}\nrenderAdminGate()`, context)
    console.log(`  ✓ renderAdminGate with sb=${sbValue === 'null' ? 'null' : 'client'} and no admin gate elements returns without throwing`)
  } catch (error) {
    failures++
    console.error(`FAIL renderAdminGate with sb=${sbValue === 'null' ? 'null' : 'client'} threw: ${error.message}`)
  }
}
if (failures) process.exit(1)
console.log('Public admin gate null safety: all checks passed.')
