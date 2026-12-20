// In-memory Supabase stand-in for Edge Function tests that care about order.
// Every Auth check and table read writes "start <name>" and "end <name>" to
// world.log, and can be slowed with world.delays[<auth|table>] (ms), so a test
// can tell reads that wait for each other from reads that run together.
// world.errors[table] makes a read return { error }; world.failures[table]
// makes it reject, as a dropped connection would.
// Like supabase-js, a query runs each time it is awaited (then() is called).
// Nothing here reaches the network.
export const world = { tables: {}, users: {}, delays: {}, errors: {}, failures: {}, log: [] }

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function timed(name, ms, work) {
  world.log.push(`start ${name}`)
  await wait(ms ?? 0)
  world.log.push(`end ${name}`)
  return work()
}

export function createClient(_url, _key, options = {}) {
  const authorization = options.global?.headers?.Authorization || ''
  return {
    auth: {
      getUser: () => timed('auth', world.delays.auth, () => {
        const id = world.users[authorization.replace(/^Bearer\s+/i, '')]
        return id ? { data: { user: { id } }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } }
      }),
    },
    from(table) {
      const tests = []
      const labels = []
      let window = null
      let counted = false
      let single = false
      const run = () => timed([table, ...labels].join(' '), world.delays[table], () => {
        if (world.failures[table]) throw new Error(`${table} connection dropped`)
        if (world.errors[table]) return { data: null, error: { message: world.errors[table] }, count: null }
        const rows = (world.tables[table] ?? []).filter((row) => tests.every((test) => test(row)))
        if (single) return { data: rows[0] ?? null, error: null }
        const data = window ? rows.slice(window[0], window[1] + 1) : rows
        return { data, error: null, count: counted ? rows.length : null }
      })
      const query = {
        select(_columns, settings) { counted = settings?.count === 'exact'; return query },
        order() { return query },
        limit() { return query },
        range(from, to) { window = [from, to]; return query },
        eq(column, value) { labels.push(`${column}=${value}`); tests.push((row) => String(row[column]) === String(value)); return query },
        is(column, value) { tests.push((row) => (value === null ? row[column] == null : row[column] === value)); return query },
        in(column, values) { const allowed = new Set(values.map(String)); tests.push((row) => allowed.has(String(row[column]))); return query },
        or() { return query },
        maybeSingle() { single = true; return query },
        then(resolve, reject) { return run().then(resolve, reject) },
      }
      return query
    },
  }
}
