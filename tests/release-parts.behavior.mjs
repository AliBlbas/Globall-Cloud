// The browser checks of a release run on several machines at once. Together they must still be every check in
// every browser, and nothing may be published unless all of them passed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const list = (env = {}) => spawnSync('bash', ['scripts/test-warehouse-release.sh'], {
  cwd: ROOT, encoding: 'utf8', timeout: 20_000, env: { PATH: process.env.PATH, GC_RELEASE_LIST: '1', ...env },
})
const names = (env) => {
  const run = list(env)
  assert.equal(run.status, 0, run.stderr)
  return run.stdout.trim().split('\n')
}

// Alone the script checks everything: both browsers, every file once.
const all = names()
assert.equal(new Set(all).size, all.length, 'a check is listed twice')
for (const line of all) {
  const [engine, file] = line.split(' ')
  assert.ok(['chromium', 'webkit'].includes(engine) && existsSync(join(ROOT, file)), line)
}
const files = (engine) => all.filter((line) => line.startsWith(engine + ' ')).map((line) => line.split(' ')[1])
assert.deepEqual(files('chromium'), files('webkit'), 'both browsers check the same files')
for (const file of ['tests/e2e/customer-session-switch.mjs', 'tests/account-navigation.browser.mjs', 'tests/scanner-lifecycle.browser.mjs',
  'tests/public-pages.browser.mjs', 'tests/staff-inventory.browser.mjs', 'tests/rack-label.browser.mjs']) assert.ok(files('webkit').includes(file), file)
assert.ok(files('chromium').length >= 80)

// The machines of the workflow share exactly this list.
const workflow = readFileSync(join(ROOT, '.github/workflows/cloudflare-pages-deploy.yml'), 'utf8')
const jobs = workflow.slice(workflow.indexOf('\njobs:\n'))
const job = (name) => {
  const start = jobs.indexOf(`\n  ${name}:\n`)
  assert.ok(start >= 0, `the job ${name}`)
  const rest = jobs.slice(start + 1), end = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/)
  return end < 0 ? rest : rest.slice(0, end + 1)
}
const browsers = job('browser-checks'), publish = job('verify-and-deploy')
const axis = (name) => (browsers.match(new RegExp(`\\n {8}${name}: \\[(.+)\\]\\n`))?.[1] ?? '').split(',').map((v) => v.trim().replaceAll("'", ''))
const engines = axis('engine'), parts = axis('part')
assert.match(browsers, /GC_RELEASE_ENGINES: \$\{\{ matrix\.engine \}\}\n {10}GC_RELEASE_PART: \$\{\{ matrix\.part \}\}\n {8}run: bash scripts\/test-warehouse-release\.sh\n/)
const shared = engines.flatMap((engine) => parts.flatMap((part) => names({ GC_RELEASE_ENGINES: engine, GC_RELEASE_PART: part })))
assert.deepEqual([...shared].sort(), [...all].sort(), 'the machines leave a check out or do it twice')
assert.ok(!/\bexclude:|\binclude:|continue-on-error/.test(browsers), 'no machine is left out and none may fail quietly')

// A wrong share is an error, never a short green run.
for (const env of [{ GC_RELEASE_PART: '4/3' }, { GC_RELEASE_PART: '0/3' }, { GC_RELEASE_PART: '1' }, { GC_RELEASE_PART: 'x/y' },
  { GC_RELEASE_ENGINES: 'firefox' }, { GC_RELEASE_ENGINES: ' ' }]) {
  const run = list(env)
  assert.equal(run.status, 2, JSON.stringify(env))
  assert.equal(run.stdout, '')
}

// Nothing is published before or without the browser checks.
const when = "github.event_name == 'pull_request' || (github.ref == 'refs/heads/Product' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch'))"
assert.ok(browsers.includes(`\n    if: ${when}\n`), 'pull requests and Product are checked in the browsers')
assert.ok(!/secrets\.|wrangler/.test(browsers), 'the browser machines hold no deployment credentials')
assert.ok(publish.includes('\n    needs: browser-checks\n    if: ${{ !cancelled() }}\n'))
const first = publish.split('\n    steps:\n')[1].split(/\n(?= {6}- name: )/)[0]
assert.ok(first.startsWith('      - name: Stop unless every browser check passed\n') && !/\n {8}(if|continue-on-error):/.test(first), 'the first step always decides')
assert.ok(first.includes('RESULT: ${{ needs.browser-checks.result }}') && first.includes(`EXPECTED: \${{ (${when}) && 'success' || 'skipped' }}`))
const decide = first.match(/\n {8}run: (.+)$/m)?.[1]
for (const [result, expected, ok] of [['success', 'success', true], ['skipped', 'skipped', true], ['failure', 'success', false],
  ['cancelled', 'success', false], ['skipped', 'success', false], ['', 'success', false]]) {
  const run = spawnSync('bash', ['-e', '-c', decide], { env: { PATH: process.env.PATH, RESULT: result, EXPECTED: expected } })
  assert.equal(run.status === 0, ok, `${result || 'nothing'} where ${expected} is needed`)
}
// What goes live is, file by file, what the browsers were shown.
const sum = 'bash scripts/bundle-checksum.sh'
const order = (text, ...steps) => steps.map((step) => text.indexOf(step)).every((at, i, all) => at > (all[i - 1] ?? -1))
assert.ok(browsers.includes('\n    outputs:\n      bundle: ${{ steps.bundle.outputs.sum }}\n'))
assert.ok(browsers.includes(`\n        id: bundle\n        run: echo "sum=$(${sum})" >> "$GITHUB_OUTPUT"\n`))
assert.ok(order(browsers, 'run: npm run build\n', sum, 'run: bash scripts/test-warehouse-release.sh\n'), 'the tested files are noted before the checks')
const same = publish.split(/\n(?= {6}- name: )/).find((step) => step.includes(sum))
assert.match(same, /\n {8}if: needs\.browser-checks\.result == 'success'\n {8}env:\n {10}TESTED: \$\{\{ needs\.browser-checks\.outputs\.bundle \}\}\n {8}run: test "\$\(bash scripts\/bundle-checksum\.sh\)" = "\$TESTED"\n/)
assert.ok(order(publish, 'run: npm run build\n', sum, "Path('public/release.json')", 'pages deploy public'), 'compared after the build and before anything is added or published')
const folder = mkdtempSync(join(tmpdir(), 'gc-bundle-'))
try {
  const checksum = () => {
    const run = spawnSync('bash', ['scripts/bundle-checksum.sh', folder], { cwd: ROOT, encoding: 'utf8' })
    return run.status === 0 ? run.stdout.trim() : `exit ${run.status}`
  }
  assert.notEqual(checksum().length, 64, 'an empty bundle has no checksum')
  mkdirSync(join(folder, 'a'))
  writeFileSync(join(folder, 'a/one.js'), '1')
  writeFileSync(join(folder, 'two words.js'), '2')
  const before = checksum()
  assert.match(before, /^[0-9a-f]{64}$/)
  assert.equal(checksum(), before)
  writeFileSync(join(folder, 'a/one.js'), '3')
  assert.notEqual(checksum(), before, 'another content')
  writeFileSync(join(folder, 'a/one.js'), '1')
  renameSync(join(folder, 'a/one.js'), join(folder, 'a/two.js'))
  assert.notEqual(checksum(), before, 'another name')
  renameSync(join(folder, 'a/two.js'), join(folder, 'a/one.js'))
  assert.equal(checksum(), before)
  writeFileSync(join(folder, 'three.js'), '')
  assert.notEqual(checksum(), before, 'one file more')
} finally { rmSync(folder, { recursive: true, force: true }) }
assert.equal(workflow.match(/wrangler@4 pages deploy/g)?.length, 1)
console.log(`Release checks: ${all.length} checks on ${engines.length * parts.length} machines, none left out, nothing published without them.`)
