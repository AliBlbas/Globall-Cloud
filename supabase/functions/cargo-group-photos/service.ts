import { codeOf, plan, requireThat, revision, WhatsApp } from './groups.ts'
import type { Directory, Group, Recipient } from './groups.ts'

export type Store = {
  rpc: (name: string, args: Record<string, unknown>) => Promise<unknown>
  download: (path: string) => Promise<Blob>
}
type Line = { item: string; load: string; updated: string; customer: string; code: string }
type Selected = { index: number; tracking: string }
type Saved = Selected & { path: string; status: 'new' | 'accepted' | 'sending' | 'unknown' }
type Snapshot = Recipient & { id: string; can_approve: boolean; approved: boolean; photos: Saved[]; ticket?: string }
type Body = {
  action: string; source?: string; names?: string[]; key?: string; binding?: string;
  line?: Line; photos?: Selected[]; expires?: number; confirm?: string
}
const uuid = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s)
const allowed = (data: object, keys: string[]) => Object.keys(data).every(key => keys.includes(key))

export async function directory(db: Store, wa: WhatsApp, actor: string, body: Body) {
  const rpc = (fn: string, params = {}) => db.rpc(fn, { p_actor: actor, ...params })
  if (body.action === 'unlink') {
    requireThat(uuid(body.binding) && allowed(body, ['action', 'binding']), 'invalid')
    await rpc('cargo_wa_bind_v1', { p_rows: [], p_retire: body.binding })
    return { removed: true }
  }
  const book = await rpc('cargo_wa_directory_v1') as Directory
  if (body.action === 'directory') {
    // Every active, unique GC already has a usable phone search name.
    // Compute it on read, so new customers appear without an import and
    // deactivated codes don't become trusted recipients.
    const linked = new Set(book.bindings.flatMap(b => [b.code, b.customer]))
    const ids = new Map<string, string | null>()
    for (const { code, id } of book.customers) ids.set(code, ids.has(code) ? null : id)
    const search = book.customers.filter(c => !linked.has(c.id) && !linked.has(c.code) && ids.get(c.code) === c.id)
      .map(c => ({ code: c.code, title: c.code, status: 'auto' }))
      .sort((a, b) => a.code.length - b.code.length || a.code.localeCompare(b.code))
    const pinned = book.bindings.map(({ id, customer, code, title, destination }) => ({
      id, code, title, official: !!destination,
      status: ids.get(code) === customer ? 'same' : 'conflict',
    }))
    return { customers: book.customers.length, connected: wa.mode !== 'off', rows: [...pinned, ...search] }
  }
  requireThat(['preview', 'bind'].includes(body.action) && allowed(body, ['action','source','names','key']), 'invalid')
  let groups: Group[]
  if (body.source === 'cloud') {
    requireThat(body.names === undefined, 'invalid')
    groups = await wa.active()
  } else {
    requireThat(body.source === 'app' && Array.isArray(body.names) && body.names.length &&
      body.names.length <= 10000 && body.names.every(s => typeof s === 'string'), 'invalid')
    groups = body.names.map(s => ({ title: s.trim(), destination: null }))
  }
  const { rows, changes } = plan(book, groups, body.source === 'cloud' ? wa.sender : null)
  // Rebuild the complete plan on Save. The browser never provides a target
  // or customer ID, and a concurrent change invalidates the review.
  const key = await revision([actor, rows, changes])
  if (body.action === 'preview') return { rows, count: changes.length, key }
  requireThat(body.key === key && changes.length > 0)
  const count = await rpc('cargo_wa_bind_v1', { p_rows: changes, p_retire: null })
  requireThat(count === changes.length)
  return { saved: count }
}

function match(saved: Saved | undefined, row: Selected, load: string) {
  requireThat(saved && saved.index === row.index && saved.tracking === row.tracking &&
    typeof row.tracking === 'string' && /^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(row.tracking) &&
    saved.path?.startsWith('cargo/' + load + '/dubai/') &&
    /^cargo\/[\da-f-]+\/dubai\/\d{4}-\d{2}-\d{2}\/[\w.-]+$/i.test(saved.path) &&
    !saved.path.includes('..'), 'tracking')
  return saved
}

// One reviewed click may start many sequential sends. Each send revalidates
// the actor, item, exact file, tracking, binding and current group membership.
// These revisions detect stale views, never substitute for authorization.
export async function photos(db: Store, wa: WhatsApp, actor: string, body: Body) {
  const { line, photos, action } = body
  requireThat(line && allowed(body, ['action','line','photos','key','expires','confirm']) &&
    allowed(line, ['item','load','customer','code','updated']) && [line.load,line.item,line.customer].every(uuid) &&
    typeof line.updated === 'string' && Number.isFinite(Date.parse(line.updated)) &&
    /^GC-[0-9]{1,20}$/.test(line.code) && ['review','approve','send'].includes(action) &&
    Array.isArray(photos) && photos.length >= 1 && photos.length <= (action === 'send' ? 1 : 1000) &&
    photos.every((p, i) => p && allowed(p, ['index','tracking']) && Number.isSafeInteger(p.index) &&
      p.index >= 0 && (!i || p.index > photos[i-1].index)), 'invalid')
  const sending = action === 'send'
  const snapshot = async (claim: object | null = null) => await db.rpc('cargo_wa_photos_v1', {
    p_actor: actor, p_line: line, p_index: sending ? photos[0].index : null, p_claim: claim,
  }) as Snapshot
  const binding = await snapshot()
  requireThat(!binding.title || codeOf(binding.title) === line.code, 'mismatch')
  if (!binding.destination || wa.mode === 'off') {
    requireThat(action === 'review', 'unavailable')
    return { mode: 'manual', title: binding.title || line.code, linked: !!binding.id }
  }
  requireThat(wa.mode === 'send' || !sending, 'unavailable')
  const files = photos.map(p => match(binding.photos[sending ? 0 : p.index], p, line.load))
  requireThat(new Set(files.map(p => p.path)).size === files.length, 'tracking')
  if (!sending) {
    const candidates = (await wa.active()).filter(g => codeOf(g.title) === line.code)
    requireThat(candidates.length === 1 && candidates[0].destination === binding.destination &&
      candidates[0].title === binding.title, 'mismatch')
  }
  const member = await wa.verify(binding, line.code)
  if (binding.phone == null && !binding.approved) {
    requireThat(!sending, 'membership')
    if (!binding.can_approve) {
      requireThat(action === 'review', 'forbidden')
      return { mode: 'approval', title: binding.title, canApprove: false }
    }
    const expires = action === 'approve' ? body.expires : Date.now() + 600000
    requireThat(typeof expires === 'number' && expires >= Date.now() && expires <= Date.now() + 600000)
    const key = await revision([actor, line.customer, line.code, binding.id, binding.sender,
      binding.destination, binding.title, member.roster, expires])
    if (action === 'review') {
      return { mode: 'approval', title: binding.title, canApprove: true, hints: member.hints, key, expires }
    }
    requireThat(action === 'approve' && body.key === key && body.confirm === line.code)
    const approved = await db.rpc('cargo_wa_approve_v1', { p_actor: actor, p_customer: line.customer,
      p_code: line.code, p_binding: binding.id, p_roster: member.roster })
    requireThat(approved === true)
    return { approved: true }
  }
  requireThat(action !== 'approve')
  const expires = sending ? body.expires : Date.now() + 60 * 60 * 1000
  requireThat(typeof expires === 'number' && expires >= Date.now() && expires <= Date.now() + 3600000)
  const proof = (p: Saved) => revision([actor, line.item, line.load, line.customer, line.code, line.updated,
    binding.id, binding.sender, binding.destination, binding.title, member.roster, binding.phone,
    p.path, p.index, p.tracking, expires])
  if (!sending) {
    const keys = await Promise.all(files.map(p => p.status === 'new' ? proof(p) : null))
    return { mode: wa.mode, title: binding.title, members: member.count, expires, keys,
      accepted: files.filter(p => p.status === 'accepted').length,
      held: files.filter(p => p.status !== 'new' && p.status !== 'accepted').length }
  }
  const file = files[0]
  requireThat(file.status === 'new' && body.key === await proof(file))
  const media = await wa.upload(await db.download(file.path))
  // The participant list can change while a large photo uploads.
  requireThat((await wa.verify(binding, line.code)).roster === member.roster, 'membership')
  const { ticket } = await snapshot({ binding: binding.id, phone: binding.phone, roster: member.roster,
    tracking: file.tracking, path: file.path })
  requireThat(ticket && uuid(ticket))
  const result = await wa.deliver(binding.destination, media, 'Globall Cloud · ' + line.code + '\n' + file.tracking)
  await db.rpc('cargo_wa_finish_v1', {
    p_actor: actor, p_ticket: ticket, p_state: result.state, p_reference: result.reference,
  })
  return { state: result.state }
}
