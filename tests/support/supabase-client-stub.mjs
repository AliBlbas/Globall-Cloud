export const fixtures = {}
export function createClient(url, key) {
  const isAnon = key === 'anon-key'
  return {
    auth: { getUser: async () => {
      const t = globalThis.__token
      if (!t) return { data: { user: null }, error: { message: 'no' } }
      return { data: { user: { id: t, email: t + '@x.test' } }, error: null }
    } },
    // Echo the RPC arguments so tests can assert what was sent; a replayed idempotency key is not simulated here.
    rpc: async (name, args) => { (fixtures.__rpc ??= []).push({ name, args }); if (fixtures.__rpcError) return { data: null, error: { message: fixtures.__rpcError } }; return { data: { id: 'tx1', invoice_id: args?.p_invoice_id ?? null, amount: args?.p_amount ?? null }, error: null } },
    from(table) {
      let rows = [...(fixtures[table] ?? [])]
      let window = null
      const slice = () => window ? rows.slice(window[0], window[1] + 1) : rows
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
        }, ilike() { return q },
        eq(col, val) { (fixtures.__eqs ??= []).push({ table, col, val }); rows = rows.filter(r => String(r[col]) === String(val)); return q },
        maybeSingle: async () => fixtures.__dbError === table ? { data:null, error:{ message:'relation "secret_table" does not exist' } } : ({ data: rows[0] ?? null, error: null }),
        // fixtures.__insertError = { table, error } makes an insert on that table fail the way PostgREST reports a trigger error.
        single: async () => q.__inserted && fixtures.__insertError?.table === table ? { data: null, error: fixtures.__insertError.error } : ({ data: rows[0] ?? null, error: rows[0] ? null : { message: 'none' } }),
        insert(v) { (fixtures.__writes ??= []).push({ table, op:'insert', v }); q.__inserted = true; return q }, update(v) { (fixtures.__writes ??= []).push({ table, op:'update', v }); return q }, upsert(v) { (fixtures.__writes ??= []).push({ table, op:'upsert', v }); return q },
        then(res) { if (fixtures.__dbError === table) return res({ data: null, error: { message: 'relation "secret_table" does not exist' } }); return res({ data: slice(), error: null }) },
      }
      return q
    },
  }
}
