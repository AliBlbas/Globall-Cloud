// WhatsApp Cloud API groups are scoped to a business phone number. A contact
// QR, an invite URL, a group subject or a directory phone is never a target.
export class Stop extends Error {}
export function requireThat(ok: unknown, code = 'changed'): asserts ok {
  if (!ok) throw new Stop(code)
}
type Customer = { id: string; code: string }
export type Destination = { code: string; customer: string; title: string; destination: string | null; sender: string | null }
export type Binding = Destination & { id: string }
export type Directory = { customers: Customer[]; bindings: Binding[] }
export type Group = { title: string; destination: string | null }
export type Mode = 'off' | 'check' | 'send'

const digits = (s: string) => s.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, c => String(c.charCodeAt(0) & 15))
const unsafe = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]|(?:https?:|wa\.me|whatsapp\.com)/i
// Preserve leading zeros. An apparent prefix is not a customer identity.
export function codeOf(title: string) {
  if (typeof title !== 'string' || title.length > 160 || unsafe.test(title)) return ''
  const s = digits(title).trim().toUpperCase()
  const match = /^(GC-[0-9]{1,20})(?:$| +(?=\S))/.exec(s)
  if (!match) return ''
  const tail = s.slice(match[0].length)
  return /GC\s*[-–—]?\s*\d|^[./+-]?\s*\d/.test(tail) ? '' : match[1]
}
export async function revision(value: unknown) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

export function plan(directory: Directory, groups: Group[], sender: string | null) {
  const people = new Map<string, string | null>()
  const seen = new Set<string>(), conflicts = new Set<string>()
  const byCustomer = new Map(directory.bindings.map(row => [row.customer, row]))
  const byCode = new Map(directory.bindings.map(row => [row.code, row]))
  const byGroup = new Map(directory.bindings.filter(b => b.destination).map(row => [row.destination, row]))
  const changes: Destination[] = []
  for (const person of directory.customers) people.set(person.code, people.has(person.code) ? null : person.id)
  for (const { title } of groups) {
    const code = codeOf(title)
    if (seen.has(code)) conflicts.add(code)
    seen.add(code)
  }
  const rows = groups.map(({ title, destination }, i) => {
    const code = codeOf(title)
    const customer = people.get(code)
    const existing = byCode.get(code)
    const status = !code ? 'invalid' : conflicts.has(code) || customer === null ? 'duplicate'
      : !customer ? 'missing'
      : existing && existing.customer === customer && existing.title === title &&
          existing.destination === destination && existing.sender === sender ? 'same'
      : existing || byCustomer.has(customer) || (destination && byGroup.has(destination)) ? 'conflict' : 'ready'
    if (status === 'ready' && customer) changes.push({ code, customer, title, sender, destination })
    // Never echo an invalid row (it might contain a private invite link).
    return { line: i + 1, code, title: code ? title : '', status }
  })
  return { rows, changes }
}

const opaque = (id: unknown): id is string => typeof id === 'string' && /^[\w+=/-]{5,256}$/.test(id)
export type Recipient = { title: string; sender: string; destination: string; phone: string | null; roster: string | null }
export type Delivery = { state: 'accepted' | 'rejected' | 'unknown'; reference: string | null }

export class WhatsApp {
  constructor(readonly mode: Mode, readonly sender: string, private token: string,
              private request: typeof fetch = fetch) {}

  private call(path: string, body?: FormData | Record<string, unknown>) {
    requireThat(this.mode !== 'off' && /^[0-9]{5,32}$/.test(this.sender) && this.token.trim(), 'unavailable')
    requireThat(!body || this.mode === 'send', 'unavailable')
    const form = body instanceof FormData
    return this.request('https://graph.facebook.com/v27.0/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(13000),
      headers: { Authorization: 'Bearer ' + this.token, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
      body: !body ? undefined : form ? body : JSON.stringify(body),
    })
  }
  private async read(path: string, body?: FormData) {
    const response = await this.call(path, body)
    requireThat(response.ok, 'unavailable')
    const value = await response.json()
    requireThat(value && !value.error, 'unavailable')
    return value
  }

  async active() {
    const groups: Group[] = []
    const ids = new Set<string>(), cursors = new Set<string>()
    let after = ''
    for (;;) {
      const result = await this.read(this.sender + '/groups?limit=1024' +
        (after ? '&after=' + encodeURIComponent(after) : ''))
      const rows = result?.data?.groups
      requireThat(Array.isArray(rows) && groups.length + rows.length <= 10000, 'incomplete')
      for (const row of rows) {
        requireThat(opaque(row?.id) && !ids.has(row.id) && typeof row.subject === 'string', 'incomplete')
        ids.add(row.id)
        groups.push({ title: row.subject, destination: row.id })
      }
      if (result.paging?.next == null) break
      // Never forward credentials to a URL returned by the provider.
      after = result.paging.cursors?.after
      requireThat(typeof after === 'string' && after.length && !cursors.has(after) && rows.length, 'incomplete')
      cursors.add(after)
    }
    return groups
  }

  async verify(binding: Recipient, code: string) {
    requireThat(binding.sender === this.sender && opaque(binding.destination) && codeOf(binding.title) === code, 'mismatch')
    const detail = await this.read(encodeURIComponent(binding.destination) +
      '?fields=subject,suspended,participants,total_participant_count')
    const people = detail.participants
    requireThat(detail.id === binding.destination && detail.subject === binding.title &&
      detail.suspended === false && Array.isArray(people) && people.length > 0 && people.length <= 8 &&
      people.length === detail.total_participant_count, 'mismatch')
    const phone = digits(binding.phone || '').replace(/[\s().-]/g, '').replace(/^(?:\+|00)/, '')
    if (binding.phone != null) {
      requireThat(/^[1-9]\d{7,14}$/.test(phone) && people.some(p => p?.wa_id === phone), 'membership')
    }
    const members = people.map(p => {
      requireThat((typeof p?.user_id === 'string' && p.user_id) ||
        (typeof p?.wa_id === 'string' && /^[1-9]\d{7,14}$/.test(p.wa_id)), 'membership')
      return JSON.stringify([p.user_id, p.wa_id])
    }).sort()
    requireThat(new Set(members).size === people.length, 'membership')
    const roster = await revision(members)
    requireThat(!binding.roster || binding.roster === roster, 'membership')
    const hints = people.map(p => typeof p?.wa_id === 'string' && /^[1-9]\d{7,14}$/.test(p.wa_id)
      ? '…' + p.wa_id.slice(-4) : '—').sort()
    return { roster, count: members.length, hints }
  }

  async upload(file: Blob) {
    requireThat(file?.size > 0 && file.size <= 5_000_000, 'format')
    const prefix = new Uint8Array(await file.slice(0, 8).arrayBuffer())
    const jpeg = file.type === 'image/jpeg' && prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255
    const png = file.type === 'image/png' && prefix.join(',') === '137,80,78,71,13,10,26,10'
    requireThat(jpeg || png, 'format')
    const data = new FormData()
    data.set('messaging_product', 'whatsapp')
    data.set('type', file.type)
    data.set('file', file, jpeg ? 'parcel.jpg' : 'parcel.png')
    const media = await this.read(this.sender + '/media', data)
    requireThat(opaque(media.id), 'unavailable')
    return media.id
  }

  async deliver(destination: string, media: string, caption: string): Promise<Delivery> {
    try {
      const response = await this.call(this.sender + '/messages', {
        messaging_product: 'whatsapp', recipient_type: 'group', to: destination,
        type: 'image', image: { id: media, caption },
      })
      const result = await response.json()
      const id = result?.messages?.[0]?.id
      if (response.ok && !result.error && typeof id === 'string' && id.length > 0 && id.length <= 512)
        return { state: 'accepted', reference: id }
      if (response.status >= 400 && response.status < 500 && response.status !== 408 && result?.error?.code && !id)
        return { state: 'rejected', reference: null }
    } catch { /* The request may have arrived. Never retry an unknown result. */ }
    return { state: 'unknown', reference: null }
  }
}
