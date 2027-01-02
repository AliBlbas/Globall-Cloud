export const fixtures = {}
async function createLogin(op, attrs) {
  (fixtures.__authAdmin ??= []).push({ op, attrs })
  // fixtures.__authAdminErrors = [error | null, ...] answers that many creations, in order.
  const error = fixtures.__authAdminErrors?.length ? fixtures.__authAdminErrors.shift() : fixtures.__authAdminError
  if (error) return { data: { user: null }, error: typeof error === 'string' ? { message: error } : error }
  const id = 'auth-' + (fixtures.__authCreated = (fixtures.__authCreated ?? 0) + 1)
  const user = { id, email: attrs.email }
  fixtures.__authUsers ??= {}
  fixtures.__authUsers[id] = user
  return { data: { user }, error: null }
}

export function createClient(url, key) {
  const isAnon = key === 'anon-key'
  return {
    auth: { getUser: async () => {
      const t = globalThis.__token
      if (!t) return { data: { user: null }, error: { message: 'no' } }
      // fixtures.__me adds what the signed-in person's login holds (email, phone, user_metadata).
      return { data: { user: { id: t, email: t + '@x.test', ...fixtures.__me } }, error: null }
    },
      // As in supabase-js: without a session that the client stored itself, nothing is sent to Auth.
      updateUser: async () => ({ data: { user: null }, error: { name: 'AuthSessionMissingError', status: 400, message: 'Auth session missing!' } }),
      // Password sign-in (anon client): records the attempt; fixtures.__signInError makes it fail.
      signInWithPassword: async ({ email, password }) => { (fixtures.__signIns ??= []).push({ email, password }); return fixtures.__signInError ? { data: { session: null, user: null }, error: { message: fixtures.__signInError } } : { data: { session: { access_token: 'at:' + email, refresh_token: 'rt:' + email, expires_in: 3600, expires_at: 4102444800, token_type: 'bearer' }, user: { email } }, error: null } },
      // Service-role Auth admin calls are recorded; fixtures.__authUsers holds the users getUserById can find.
      admin: {
        // New Auth users get ids auth-1, auth-2, … and become visible to getUserById.
        createUser: (attrs) => createLogin('create', attrs),
        inviteUserByEmail: (email, options) => createLogin('invite', { email, ...options }),
        deleteUser: async (id) => { (fixtures.__authAdmin ??= []).push({ op: 'delete', id }); return fixtures.__authAdminError ? { data: null, error: { message: fixtures.__authAdminError } } : { data: {}, error: null } },
        getUserById: async (id) => { (fixtures.__authAdmin ??= []).push({ op: 'get', id }); const user = (fixtures.__authUsers ?? {})[id]; return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'User not found' } } },
        // One page of all Auth users, as in the real answer (last_sign_in_at is absent before the first sign-in).
        listUsers: async ({ page = 1, perPage = 50 } = {}) => { (fixtures.__authAdmin ??= []).push({ op: 'list', page }); return fixtures.__authAdminError ? { data: { users: [] }, error: { message: fixtures.__authAdminError } } : { data: { users: Object.values(fixtures.__authUsers ?? {}).slice((page - 1) * perPage, page * perPage) }, error: null } },
        updateUserById: async (id, attrs) => { (fixtures.__authAdmin ??= []).push({ op: 'update', id, attrs }); const e = fixtures.__authAdminErrors?.length ? fixtures.__authAdminErrors.shift() : null; if (e) return { data: null, error: e }; return fixtures.__authAdminError ? { data: null, error: { message: fixtures.__authAdminError } } : { data: { user: { id, ...attrs } }, error: null } },
      },
    },
    // Echo the RPC arguments so tests can assert what was sent; a replayed idempotency key is not simulated here.
    rpc: async (name, args) => { (fixtures.__rpc ??= []).push({ name, args }); if (fixtures.__rpcError) return { data: null, error: { message: fixtures.__rpcError } }; if (fixtures.__rpcErrors?.[name]) return { data: null, error: fixtures.__rpcErrors[name] }; if (fixtures.__rpcResults && name in fixtures.__rpcResults) { const v = fixtures.__rpcResults[name]; return { data: typeof v === 'function' ? v(args) : v, error: null } } return { data: { id: 'tx1', invoice_id: args?.p_invoice_id ?? null, amount: args?.p_amount ?? null }, error: null } },
    // Private bucket stand-in: uploads and removals are recorded, signed URLs are fake.
    storage: { from(bucket) { return {
      upload: async (path) => { if (fixtures.__uploadError) return { data: null, error: { message: fixtures.__uploadError } }; (fixtures.__uploads ??= []).push({ bucket, path }); return { data: { path }, error: null } },
      remove: async (paths) => { (fixtures.__removed ??= []).push(...paths); return { data: [], error: null } },
      createSignedUrls: async (paths) => { (fixtures.__signed ??= []).push(...paths); if (fixtures.__signError) return { data: null, error: { message: fixtures.__signError } }; return { data: paths.map(path => ({ path, signedUrl: `https://signed.test/${bucket}/${path}` })), error: null } },
    } } },
    from(table) {
      let rows = [...(fixtures[table] ?? [])]
      let window = null, exact = false
      // Inserted and updated values are returned by select()/single(), like PostgREST's return=representation.
      let inserted = null, patch = null
      // fixtures.__insertErrors = { table: [error, ...] } fails that many inserts into the table, in order.
      // fixtures.__columns = { table: { column: required } } describes a live table. As in PostgREST, an insert
      // with any other column, or without a value in a required one, is refused.
      const misfit = v => {
        const columns = fixtures.__columns?.[table]
        for (const row of columns ? [v].flat() : []) {
          const unknown = Object.keys(row).find(name => !(name in columns))
          if (unknown) return { code:'PGRST204', message:`Could not find the '${unknown}' column of '${table}' in the schema cache` }
          const empty = Object.keys(columns).find(name => columns[name] && (row[name] ?? null) === null)
          if (empty) return { code:'23502', message:`null value in column "${empty}" of relation "${table}" violates not-null constraint` }
        }
        return null
      }
      let insertError = null
      // An awaited update or delete also keeps the rows it reached (not enumerable: comparisons of writes stay the same).
      let write = null
      // Postgres computes staff.active on writes. Leave raw read fixtures
      // alone so tests can still represent legacy inconsistent rows.
      const written = row => table === 'staff' ? { ...row, active:row.is_active } : row
      const shaped = () => inserted ? [written({ id: 'new-' + table, ...inserted })] : patch ? rows.map(r => written({ ...r, ...patch })) : rows
      const slice = () => window ? shaped().slice(window[0], window[1] + 1) : shaped()
      const q = {
        select(_fields, opt) { exact = opt?.count === 'exact'; return q }, order(col) { (fixtures.__orders ??= []).push({ table, col }); return q }, limit() { return q },
        is(col, val) { rows = rows.filter(r => val === null ? (r[col] === null || r[col] === undefined) : r[col] === val); return q },
        in(col, vals) { const set = new Set((vals ?? []).map(String)); rows = rows.filter(r => set.has(String(r[col]))); return q },
        range(from, to) { window = [from, to]; return q },
        overlaps(col, vals) { rows = rows.filter(r => r[col]?.some(d => vals.includes(d))); return q },
        gte(col, value) {
          // As in SQL, a row without the value is never "greater or equal".
          if (fixtures.__timeRanges) rows = rows.filter(r => r[col] !== null && r[col] !== undefined && String(r[col]) >= value)
          return q
        },
        lt(col, value) {
          if (fixtures.__timeRanges) rows = rows.filter(r => String(r[col]) < value)
          return q
        },
        gt(col, value) {
          if (col === 'id' || col === 'scanned') rows = rows.filter(r => r[col] > value)
          return q
        },
        not(col, op, val) { if (op === 'is' && val === null) rows = rows.filter(r => r[col] !== null && r[col] !== undefined); return q },
        or(expr) {
          (fixtures.__ors ??= []).push({ table, expr })
          // Only plain "col.eq.value" alternatives are evaluated; ilike/is.null alternatives are recorded but not applied.
          const parts = String(expr).split(',').map(p => p.match(/^(\w+)\.eq\.(.+)$/))
          if (parts.length && parts.every(Boolean)) rows = rows.filter(r => parts.some(m => String(r[m[1]]) === m[2]))
          return q
        }, ilike(col, val) { (fixtures.__ilikes ??= []).push({ table, col, val }); return q },
        eq(col, val) { (fixtures.__eqs ??= []).push({ table, col, val }); rows = rows.filter(r => String(r[col]) === String(val)); return q },
        neq(col, val) { rows = rows.filter(r => String(r[col]) !== String(val)); return q },
        maybeSingle: async () => {
          if (fixtures.__waitRead) await fixtures.__waitRead(table)
          return fixtures.__dbError === table ? { data:null, error:{ message:'relation "secret_table" does not exist' } } : { data: shaped()[0] ?? null, error: null }
        },
        single: async () => { if (insertError) return { data: null, error: insertError }; const row = shaped()[0]; return { data: row ?? null, error: row ? null : { message: 'none' } } },
        insert(v) { (fixtures.__writes ??= []).push({ table, op:'insert', v }); if (v && !Array.isArray(v)) inserted = v; insertError = fixtures.__insertErrors?.[table]?.shift() ?? misfit(v); return q }, update(v) { (fixtures.__writes ??= []).push(write = { table, op:'update', v }); patch = v; return q }, upsert(v) { (fixtures.__writes ??= []).push({ table, op:'upsert', v }); return q },
        delete() { (fixtures.__writes ??= []).push(write = { table, op:'delete' }); return q },
        then(res, reject) {
          const finish = () => {
            if (write) Object.defineProperty(write, 'rows', { value: [...rows], configurable: true })
            if (insertError) return res({ data: null, error: insertError })
            if (fixtures.__dbError === table) return res({ data: null, error: { message: 'relation "secret_table" does not exist' } })
            if (exact) {
              const page = slice(), total = shaped().length
              if (fixtures.__page) return res(fixtures.__page(table, window, page, total))
              return res({ data: page, count: total, error: null })
            }
            return res({ data: slice(), error: null })
          }
          if (fixtures.__waitRead && !inserted && !patch) return fixtures.__waitRead(table).then(finish, reject)
          return finish()
        },
      }
      return q
    },
  }
}
