export const fixtures = {}
export function createClient(url, key) {
  const isAnon = key === 'anon-key'
  return {
    auth: { getUser: async () => {
      const t = globalThis.__token
      if (!t) return { data: { user: null }, error: { message: 'no' } }
      return { data: { user: { id: t, email: t + '@x.test' } }, error: null }
    },
      // Password sign-in (anon client): records the attempt; fixtures.__signInError makes it fail.
      signInWithPassword: async ({ email, password }) => { (fixtures.__signIns ??= []).push({ email, password }); return fixtures.__signInError ? { data: { session: null, user: null }, error: { message: fixtures.__signInError } } : { data: { session: { access_token: 'at:' + email, refresh_token: 'rt:' + email, expires_in: 3600, expires_at: 4102444800, token_type: 'bearer' }, user: { email } }, error: null } },
      // Service-role Auth admin calls are recorded; fixtures.__authUsers holds the users getUserById can find.
      admin: {
        // New Auth users get ids auth-1, auth-2, … and become visible to getUserById.
        createUser: async (attrs) => { (fixtures.__authAdmin ??= []).push({ op: 'create', attrs }); if (fixtures.__authAdminError) return { data: { user: null }, error: { message: fixtures.__authAdminError } }; const id = 'auth-' + (fixtures.__authCreated = (fixtures.__authCreated ?? 0) + 1); (fixtures.__authUsers ??= {})[id] = { id, email: attrs.email }; return { data: { user: { id, email: attrs.email } }, error: null } },
        deleteUser: async (id) => { (fixtures.__authAdmin ??= []).push({ op: 'delete', id }); return fixtures.__authAdminError ? { data: null, error: { message: fixtures.__authAdminError } } : { data: {}, error: null } },
        getUserById: async (id) => { (fixtures.__authAdmin ??= []).push({ op: 'get', id }); const user = (fixtures.__authUsers ?? {})[id]; return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'User not found' } } },
        updateUserById: async (id, attrs) => { (fixtures.__authAdmin ??= []).push({ op: 'update', id, attrs }); return fixtures.__authAdminError ? { data: null, error: { message: fixtures.__authAdminError } } : { data: { user: { id, ...attrs } }, error: null } },
      },
    },
    // Echo the RPC arguments so tests can assert what was sent; a replayed idempotency key is not simulated here.
    rpc: async (name, args) => { (fixtures.__rpc ??= []).push({ name, args }); if (fixtures.__rpcError) return { data: null, error: { message: fixtures.__rpcError } }; if (fixtures.__rpcResults && name in fixtures.__rpcResults) { const v = fixtures.__rpcResults[name]; return { data: typeof v === 'function' ? v(args) : v, error: null } } return { data: { id: 'tx1', invoice_id: args?.p_invoice_id ?? null, amount: args?.p_amount ?? null }, error: null } },
    // Private bucket stand-in: uploads and removals are recorded, signed URLs are fake.
    storage: { from(bucket) { return {
      upload: async (path, _file, options) => {
        const uploads = (fixtures.__uploads ??= [])
        if (fixtures.__uploadError || fixtures.__failUploadAt === uploads.length + 1) {
          return { data: null, error: { message: fixtures.__uploadError || 'Synthetic upload refused' } }
        }
        if (fixtures.__enforceUniqueUploads && options?.upsert === false && uploads.some(x => x.bucket === bucket && x.path === path)) {
          return { data: null, error: { message: 'Object already exists' } }
        }
        uploads.push({ bucket, path })
        return { data: { path }, error: null }
      },
      remove: async (paths) => { (fixtures.__removed ??= []).push(...paths); return { data: [], error: null } },
      createSignedUrls: async (paths) => { (fixtures.__signed ??= []).push(...paths); if (fixtures.__signError) return { data: null, error: { message: fixtures.__signError } }; return { data: paths.map(path => ({ path, signedUrl: `https://signed.test/${bucket}/${path}` })), error: null } },
    } } },
    from(table) {
      let rows = [...(fixtures[table] ?? [])]
      let window = null
      // Inserted and updated values are returned by select()/single(), like PostgREST's return=representation.
      let inserted = null, patch = null
      // fixtures.__insertErrors = { table: [error, ...] } fails that many inserts into the table, in order.
      let insertError = null
      const shaped = () => inserted ? [{ id: 'new-' + table, ...inserted }] : patch ? rows.map(r => ({ ...r, ...patch })) : rows
      const slice = () => window ? shaped().slice(window[0], window[1] + 1) : shaped()
      const persisted = () => fixtures.__persistTables?.includes(table)
      const persistInserted = () => {
        if (!persisted() || !inserted) return
        const stored = (fixtures[table] ??= [])
        const row = shaped()[0]
        if (!stored.some(x => x.id === row.id)) stored.push(row)
      }
      const persistUpserted = (values, options) => {
        if (!persisted() || !Array.isArray(values)) return
        const stored = (fixtures[table] ??= [])
        const keys = String(options?.onConflict || 'id').split(',')
        for (const v of values) {
          const exists = stored.find(x => keys.every(k => x[k] === v[k]))
          if (!exists) stored.push({ id: 'new-' + table + '-' + (stored.length + 1), ...v })
          else if (!options?.ignoreDuplicates) Object.assign(exists, v)
        }
      }

      const q = {
        select() { return q }, order(col) { (fixtures.__orders ??= []).push({ table, col }); return q }, limit() { return q },
        is(col, val) { rows = rows.filter(r => val === null ? (r[col] === null || r[col] === undefined) : r[col] === val); return q },
        in(col, vals) { const set = new Set((vals ?? []).map(String)); rows = rows.filter(r => set.has(String(r[col]))); return q },
        range(from, to) { window = [from, to]; return q },
        gte() { return q }, lt() { return q }, gt() { return q },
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
        maybeSingle: async () => fixtures.__dbError === table ? { data:null, error:{ message:'relation "secret_table" does not exist' } } : ({ data: shaped()[0] ?? null, error: null }),
        single: async () => { if (insertError) return { data: null, error: insertError }; persistInserted(); const row = shaped()[0]; return { data: row ?? null, error: row ? null : { message: 'none' } } },
        insert(v) { (fixtures.__writes ??= []).push({ table, op:'insert', v }); if (v && !Array.isArray(v)) inserted = v; insertError = fixtures.__insertErrors?.[table]?.shift() ?? null; return q }, update(v) { (fixtures.__writes ??= []).push({ table, op:'update', v }); patch = v; return q }, upsert(v, options) { (fixtures.__writes ??= []).push({ table, op:'upsert', v }); persistUpserted(v, options); return q },
        delete() { (fixtures.__writes ??= []).push({ table, op:'delete' }); return q },
        then(res) { if (insertError) return res({ data: null, error: insertError }); if (fixtures.__dbError === table) return res({ data: null, error: { message: 'relation "secret_table" does not exist' } }); if (persisted() && patch) rows.forEach(row => Object.assign(row, patch)); return res({ data: slice(), error: null }) },
      }
      return q
    },
  }
}
