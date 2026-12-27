// The balance view starts at shipment items. A receipt taken before the
// customer's first item therefore has no row. Read only unallocated, active
// receipts. Once a row exists, the view owns the entire account again.
type Entry = Record<string, any>
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const unavailable = () => new Error('Receipt totals unavailable')

export async function receiptCredits(db: any, balances: Entry[], customerId?: string) {
  if (customerId !== undefined && !uuid.test(customerId)) throw unavailable()
  const known = new Set(balances.map(row => row.customer_key))
  const groups = new Map<string, Entry>()
  const seen = new Set<string>()
  let expected: number | undefined
  do {
    const start = seen.size
    let q = db.from('cargo_payments')
      .select('id,customer_key,directory_customer_id,customer_label,gc_code,amount_usd,received_on', {count:'exact'})
      .is('voided_at', null).is('load_id', null)
    if (customerId !== undefined) q = q.eq('customer_key',customerId).eq('directory_customer_id',customerId)
    const {data,count,error} = await q.order('received_on',{ascending:false}).order('created_at',{ascending:false})
      .order('id').range(start, start+499)
    if (error || !Array.isArray(data) || !Number.isSafeInteger(count) || count<0 ||
        (expected !== undefined && count!==expected) || start+data.length>count ||
        (start<count && !data.length)) throw unavailable()
    expected = count
    for (const p of data) {
      if (!p?.id || seen.has(p.id)) throw unavailable()
      seen.add(p.id)
      const key = p.customer_key
      if (known.has(key)) continue
      // Never infer a directory identity from a name, phone or GC-looking
      // string. A walk-in is a separate staff-only, label-keyed account.
      const label = String(p.customer_label || '').trim()
      const owned = p.directory_customer_id != null
        ? uuid.test(key) && key===p.directory_customer_id
        : customerId===undefined && !p.gc_code && !uuid.test(key) && key===label.toUpperCase()
      if (!owned || typeof key!=='string' || !key.trim() || (customerId!==undefined && key!==customerId)) throw unavailable()
      const cents = Math.round(Number(p.amount_usd)*100)
      if (!Number.isSafeInteger(cents) || cents<0 || p.amount_usd==null || String(p.amount_usd).trim()==='') throw unavailable()
      let row = groups.get(key)
      if (!row) {
        row={customer_key:key,directory_customer_id:p.directory_customer_id || null,
          customer_label:label,gc_code:p.gc_code || null,lines:0,unpriced_lines:0,billed_usd:0,
          payments:0,last_payment_on:p.received_on,oldest_unpaid_at:null,cents:0}
        groups.set(key,row)
      }
      row.cents+=cents
      row.payments++
      if (!Number.isSafeInteger(row.cents)) throw unavailable()
    }
  } while (seen.size!==expected)
  // A first shipment might have been entered while the register was being
  // read. In that case the next read must take the total from the view.
  const keys = [...groups.keys()]
  for (let i=0;i<keys.length;i+=10) {
    const {count,error} = await db.from('cargo_load_items').select('id',{count:'exact',head:true})
      .in('customer_key',keys.slice(i,i+10))
    if (error || count!==0) throw unavailable()
  }
  return Array.from(groups.values(),({cents,...row})=>({...row,paid_usd:cents/100,due_usd:-cents/100}))
}
