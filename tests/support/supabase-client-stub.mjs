export const fixtures = {}
export function createClient(url, key) {
  const isAnon = key === 'anon-key'
  return {
    auth: { getUser: async () => {
      const t = globalThis.__token
      if (!t) return { data: { user: null }, error: { message: 'no' } }
      return { data: { user: { id: t, email: t + '@x.test' } }, error: null }
    } },
    from(table) {
      let rows = [...(fixtures[table] ?? [])]
      const q = {
        select() { return q }, order() { return q }, limit() { return q }, in() { return q }, range() { return q },
        gte() { return q }, lt() { return q }, gt() { return q }, not() { return q }, or() { return q }, ilike() { return q },
        eq(col, val) { rows = rows.filter(r => String(r[col]) === String(val)); return q },
        maybeSingle: async () => fixtures.__dbError === table ? { data:null, error:{ message:'relation "secret_table" does not exist' } } : ({ data: rows[0] ?? null, error: null }),
        single: async () => ({ data: rows[0] ?? null, error: rows[0] ? null : { message: 'none' } }),
        insert() { return q }, update() { return q }, upsert() { return q },
        then(res) { if (fixtures.__dbError === table) return res({ data: null, error: { message: 'relation "secret_table" does not exist' } }); return res({ data: rows, error: null }) },
      }
      return q
    },
  }
}
