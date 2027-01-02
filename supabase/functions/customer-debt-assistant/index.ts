import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })
const env = (name: string) => { const v = Deno.env.get(name); if (!v) throw new Error(`${name} is not configured`); return v }

const finance = '/#finance'
type Lang = 'ckb' | 'ar' | 'en'
const language = (value: unknown): Lang | undefined => {
  if (typeof value !== 'string') return
  const code = value.toLowerCase().trim().split(/[-_]/)[0]
  if (code === 'ku' || code === 'ckb') return 'ckb'
  if (code === 'ar' || code === 'en') return code
}
const messages = {
  ckb: {
    help: 'دەتوانم بڕی ماوەی پسوڵەکانی هەژمارەکەت پیشان بدەم. بنووسە «چەند قەرزارم؟»',
    amount: 'بڕی ماوەی پسوڵەکانی هەژمارەکەت',
    none: 'لە پسوڵەکانی ئەم هەژمارەدا بڕێکی نەدراو نەدۆزرایەوە.',
    payment: 'لە بەشی دارایی، پسوڵەکەت بکەرەوە و بژاردە بەردەستەکان ببینە. لێرە هیچ پارەیەک وەرناگیرێت.',
    scope: 'حیسابی بارەکان جیاوازە. لە بەشی دارایی بیبینە.',
    join: ' و ',
    invalid: 'پرسیارێک بنووسە کە لە 500 پیت زیاتر نەبێت.',
    unavailable: 'پشکنینی پسوڵەکان تەواو نەبوو. تکایە دووبارە هەوڵ بدە.',
  },
  ar: {
    help: 'يمكنني عرض المبلغ المتبقي على الفواتير المرتبطة بحسابك. اسأل «كم عليّ؟»',
    amount: 'المتبقي على الفواتير المرتبطة بحسابك',
    none: 'لا يوجد مبلغ متبقٍّ على الفواتير المرتبطة بهذا الحساب.',
    payment: 'افتح فاتورتك في قسم المالية للاطلاع على الخيارات المتاحة. لا يتم تحصيل أي مبلغ هنا.',
    scope: 'حساب الشحن منفصل. راجعه في قسم المالية.',
    join: ' و',
    invalid: 'اكتب سؤالًا لا يتجاوز 500 حرف.',
    unavailable: 'تعذّر التحقق من جميع الفواتير. حاول مرة أخرى.',
  },
  en: {
    help: 'Ask “How much do I owe?” for unpaid amounts on invoices linked to your account.',
    amount: 'Amount due on invoices linked to your account',
    none: 'There is no unpaid amount on invoices linked to this account.',
    payment: 'Open your invoice in Finance to see the available options. This assistant cannot collect a payment.',
    scope: 'Your cargo balance is separate. Check Finance for details.',
    join: ' and ',
    invalid: 'Enter a question of up to 500 characters.',
    unavailable: 'We could not verify all invoices. Please try again.',
  },
}

// Monetary columns are numeric(14,2). Refuse missing or malformed data instead
// of telling a customer their outstanding amount is zero.
const cents = (value: unknown) => {
  if (typeof value !== 'number' && typeof value !== 'string') throw new Error('Invalid amount')
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(value))
  if (!match) throw new Error('Invalid amount')
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2,'0'))
}
const statuses = ['issued','partially_paid','overdue']
const normalize = (text: string) => text.normalize('NFKC').replace(/[ـ\u064b-\u065f]/g,'').replace(/ي/g,'ی').replace(/ك/g,'ک')
const asksBalance = (normalized: string) =>
  /قەرز|دەبێ|باڵانس|پسوو?ڵە|وەسڵ|چەند ماوە|(?<!\p{L})(?:ال)?(?:دین|دیون|مدیون|مدیونیة)(?:ی|نا|کم)?(?!\p{L})|رصید|فاتور|فواتیر|مستحق|المتبقی|کم (?:علی|باقی|ادفع|أدفع)|how much (?:do i |should i )?pay\b|\b(?:debt|debts|balance|owe|owed|owing|outstanding|due|invoices?|unpaid)\b/iu.test(normalized)
const asksPayment = (normalized: string) =>
  /پارەدان|پارە بدەم|پارە بدەین|أدفع|ادفع|الدفع|السداد|تسدید|أسدد|اسدد|\bpay(?:ments?|ing)?\b/i.test(normalized)

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  let lang: Lang = 'ckb'
  try {
    const url = env('SUPABASE_URL')
    const anon = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY')
    if (!anon || !service) throw new Error('Supabase keys are not configured')
    const authHeader = req.headers.get('Authorization') || ''
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: authHeader } } })
    const { data: userData, error: userError } = await assuredUser(req, auth.auth.getUser())
    if (userError || !userData.user) return json({ error: 'Unauthorized' }, 401)
    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
    const body: unknown = await req.json().catch(() => null)
    const input = body && typeof body === 'object' ? body as Record<string, unknown> : {}
    const text = typeof input.text === 'string' ? input.text.trim() : ''
    const requested = language(input.lang) || language(input.locale)
    lang = requested || lang
    if (!text || text.length > 500) return json({ error: messages[lang].invalid }, 400)
    const subject = userData.user.id
    const { data: customer, error: lookupError } = await db.from('customer_directory')
      .select('code,gc_code,is_active,preferred_language').eq('auth_user_id', subject).maybeSingle()
    if (lookupError) throw lookupError
    if (customer?.is_active !== true) return json({ error: 'Forbidden' }, 403)

    lang = requested || language(customer.preferred_language) || lang
    const m = messages[lang]
    const gc_code = customer.gc_code || customer.code || null
    const question = normalize(text)
    if (!asksBalance(question)) {
      if (asksPayment(question)) return json({answer:m.payment, gc_code, intent:'help', lang, payment_url:finance})
      return json({answer:m.help, gc_code, intent:'help', lang})
    }

    // This endpoint covers only explicitly linked shipment invoices. Cargo
    // accounts have a separate ledger. Never use a supplied customer or GC code.
    const open: {id:string, invoice_number:string, shipment_id:string, amount:number, currency:string, payment_url:string}[] = []
    const sums = new Map<string,number>()
    const seen = new Set<string>()
    let expected: number | null = null
    const pageSize = 250
    do {
      const start = seen.size
      const { data, error, count } = await db.from('shipment_invoices')
        .select('id,invoice_number,shipment_id,total,paid_total,currency,status', {count:'exact'})
        .eq('customer_user_id',subject).in('status',statuses)
        .order('issued_at',{ascending:false}).order('id',{ascending:true})
        .range(start,start+pageSize-1)
      if (error) throw error
      if (!Array.isArray(data) || count === null || !Number.isSafeInteger(count) || count < 0 ||
        count > 5000 || (expected !== null && count !== expected) || start + data.length > count ||
        (data.length === 0 && start < count)) throw new Error('Incomplete invoice list')
      expected = count
      for (const row of data) {
        if (!row.id || seen.has(row.id) || !statuses.includes(row.status)) throw new Error('Invalid invoice list')
        seen.add(row.id)
        const due = cents(row.total) - cents(row.paid_total)
        if (due < 0) throw new Error('Invalid outstanding amount')
        if (!due) continue
        const currency = String(row.currency || '').trim().toUpperCase()
        if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Invalid currency')
        const sum = (sums.get(currency) || 0) + due
        if (!Number.isSafeInteger(sum) || Math.round((sum / 100) * 100) !== sum) throw new Error('Amount too large')
        sums.set(currency,sum)
        open.push({id:row.id,invoice_number:row.invoice_number,shipment_id:row.shipment_id,amount:due / 100,currency,payment_url:finance})
      }
    } while (seen.size < expected)

    const totals = Object.fromEntries([...sums].map(([currency,amount]) => [currency,amount / 100]))
    const lines = Object.entries(totals).map(([c,a]) => `\u2066${a.toLocaleString('en-US',{maximumFractionDigits:2})} ${c}\u2069`)
    const answer = (open.length ? `${m.amount} — ${lines.join(m.join)}.` : m.none) + ' ' + m.scope
    return json({ answer, gc_code, lang, intent:'debt', scope:'linked_shipment_invoices', outstanding:totals, open_invoices:open, payment_url:open.length ? finance : null })
  } catch {
    return json({ error: messages[lang].unavailable }, 503)
  }
})
