// Arabic-Indic and Persian digits, as typed on Kurdish and Arabic keyboards.
export function asciiDigits(value: string): string {
  return Array.from(value, (ch) => {
    const c = ch.codePointAt(0) ?? 0
    if (c >= 0x660 && c <= 0x669) return String(c - 0x660)
    if (c >= 0x6F0 && c <= 0x6F9) return String(c - 0x6F0)
    return ch
  }).join('')
}

// A phone from a pasted list or a spreadsheet, as an international number.
// Local numbers are read as Iraqi (07xx / 7xx), UAE (05x / 5x), both also without
// the 0 that Excel drops, or Chinese (1xx) mobiles; anything else needs its country
// code. "+964 0750 …" keeps the 0 of the local number by mistake: it is left out.
export function importPhone(value: unknown): string | null {
  const raw = asciiDigits(String(value ?? '').slice(0, 60).normalize('NFKC')).trim()
  if (!raw) return null
  let s = raw.replace(/[^\d+]/g, '')
  if (s.startsWith('00')) s = '+' + s.slice(2)
  if (s.lastIndexOf('+') > 0) return null
  s = s.replace(/^(\+?964)0(?=7\d{9}$)/, '$1').replace(/^(\+?971)0(?=5\d{8}$)/, '$1')
  if (!s.startsWith('+')) {
    if (/^07\d{9}$/.test(s)) s = '+964' + s.slice(1)
    else if (/^7\d{9}$/.test(s)) s = '+964' + s
    else if (/^9647\d{9}$/.test(s)) s = '+' + s
    else if (/^05\d{8}$/.test(s)) s = '+971' + s.slice(1)
    else if (/^5\d{8}$/.test(s)) s = '+971' + s
    else if (/^9715\d{8}$/.test(s)) s = '+' + s
    else if (/^1[3-9]\d{9}$/.test(s)) s = '+86' + s
    else if (/^861[3-9]\d{9}$/.test(s)) s = '+' + s
    else return null
  }
  // An Iraqi mobile with a digit too few or too many reaches nobody.
  if (/^\+964[07]/.test(s) && !/^\+9647\d{9}$/.test(s)) return null
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null
}

// Whether a number is still one of this customer's own, in whatever spelling.
export function isNumberOf(customer: { phone?: unknown, phone2?: unknown, whatsapp_phone?: unknown }, number: unknown): boolean {
  const wanted = importPhone(number)
  return wanted !== null && [customer.whatsapp_phone, customer.phone, customer.phone2].some((own) => importPhone(own) === wanted)
}
