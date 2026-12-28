import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

type Json = Record<string, unknown>
const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const REVIEW_ROLES = new Set(['super_admin', 'admin', 'accountant', 'finance'])
const cors = (req: Request) => ({
  'Access-Control-Allow-Origin': ORIGINS.has(req.headers.get('origin') || '') ? req.headers.get('origin')! : 'https://globall-cloud.pages.dev',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Cache-Control': 'no-store', Vary: 'Origin',
})
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(req) } })
const text = (value: unknown) => { const s = String(value ?? '').trim(); return s || null }
const allowedStatus = new Set(['unreviewed', 'accepted', 'needs_mapping', 'rejected'])

async function actor(req: Request) {
  const url = Deno.env.get('SUPABASE_URL') || ''
  const anon = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY') || ''
  const authorization = req.headers.get('Authorization') || ''
  if (!url || !anon || !service || !/^Bearer\s+/i.test(authorization)) throw new Error('Unauthorized')
  const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authorization } } })
  const { data, error } = await assuredUser(req, auth.auth.getUser())
  if (error || !data.user) throw new Error('Unauthorized')
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: staff, error: staffError } = await admin.from('staff').select('id,full_name,role,branch,is_active').eq('id', data.user.id).maybeSingle()
  if (staffError) throw staffError
  if (!staff?.is_active || !REVIEW_ROLES.has(String(staff.role || ''))) throw new Error('Forbidden')
  return { admin, staff }
}

// Keep the browser preview, server staging and legacy importer in agreement.
const category = (name: unknown) => {
  const n = String(name ?? '').normalize('NFKC').trim().toLowerCase()
    .replace(/[\s_\u2010-\u2015-]+/g, '_');
  if (n === '_' || /baraurd|mangana|dashboard|start_here|archive|monthly|roll_?up|summary/.test(n)) return 'reporting';
  if (/freight_entry|2026wshkani_barekra|shipment_intake/.test(n)) return 'shipment_intake';
  if (/expense_entry|rozhana/.test(n)) return 'expenses';
  if (/te?chw?y_*bar|shipping_*cost|7isab_*dargul/.test(n)) return 'expenses';
  if (/qasa|cash/.test(n)) return 'cash_ledger';
  if (/qard/.test(n)) return 'receivables';
  if (/7isab/.test(n)) return 'mixed_finance';
  if (/wshkani/.test(n)) return 'shipment_intake';
  return 'unclassified';
};
const customerCandidate = (value: unknown) => {
  const code = String(value ?? '').normalize('NFKC').trim().toUpperCase()
    .replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15))
    .replace(/[\u200e\u200f\u061c]/g, '').replace(/[\u2010-\u2015]/g, '-')
    .match(/^GC\s*-?\s*([0-9]{1,12})$/);
  return code ? 'GC-' + code[1] : '';
};

function stagingRow(row: any) {
  const sheet = text(row?.source_sheet)
  const line = Number(row?.source_row)
  const raw = row?.raw_values
  const sparse = raw?._format === 'sparse-cells-v1' && Array.isArray(raw.cells)
  if (!sheet || sheet.length > 100 || !Number.isInteger(line) || line < 1 || line > 1048576 ||
    !(Array.isArray(raw) || sparse)) throw new Error('Invalid Excel row')
  const values: unknown[] = sparse ? raw.cells.map((cell: any) => cell?.value) : raw
  const kind = category(sheet)
  const codes = [...new Set(values.map(customerCandidate).filter(Boolean))]
  const warnings = new Set<string>(Array.isArray(row.warnings)
    ? row.warnings.map((t:unknown)=>String(t).slice(0,512)) : [])
  if (['shipment_intake','receivables'].includes(kind) && !codes.length) warnings.add('no_gc_code_candidate')
  if (codes.length>1) warnings.add('multiple_gc_candidates')
  if (kind==='reporting') warnings.add('derived_report_do_not_import')
  if (kind==='mixed_finance') warnings.add('mixed_finance_requires_manual_mapping')
  if (kind==='unclassified') warnings.add('sheet_requires_manual_mapping')
  if (sparse || raw.length>40) warnings.add('wide_legacy_matrix_requires_manual_mapping')
  if (values.some(v => /^(?:total|subtotal|grand total|کۆی گشتی|کۆی هەموو|المجموع|الإجمالي)$/i.test(String(v).trim()))) {
    warnings.add('derived_report_do_not_import')
  }
  if (values.some(v=>/^(?:date|amount|GC code|بەروار|بڕی پارە|التاريخ|المبلغ)$/i.test(String(v).trim()))) {
    warnings.add('sheet_header')
  }
  return {
    source_sheet:sheet,source_row:line,source_category:kind,raw_values:raw,
    normalized_candidates:codes.length ? {gc_codes:codes} : {},warnings:[...warnings]
  }
}

async function listBatches(a: any) {
  // The database aggregates every row, including rows beyond the REST page limit.
  const {data:batches,error}=await a.admin.from('gc_excel_batches_v1').select('*')
    .order('created_at',{ascending:false}).limit(100)
  if (error) throw new Error('Excel list unavailable')
  return {batches:batches || []}
}

async function listRows(a: any, batchId: string, offset = 0) {
  if (!batchId) throw new Error('Batch id is required')
  if (!Number.isInteger(offset) || offset < 0 || offset > 100000) throw new Error('Invalid row offset')
  const pageSize = 100
  const [page, unreviewed, accepted, needsMapping, rejected] = await Promise.all([
    a.admin.from('excel_import_rows')
      .select('id,batch_id,source_sheet,source_row,source_category,raw_values,normalized_candidates,warnings,review_status,mapped_entity,mapped_record_id,reviewed_by,reviewed_at,created_at', { count: 'exact' })
      .eq('batch_id', batchId)
      .order('source_sheet')
      .order('source_row')
      .range(offset, offset + pageSize - 1),
    a.admin.from('excel_import_rows').select('id', { count: 'exact', head: true }).eq('batch_id', batchId).eq('review_status', 'unreviewed'),
    a.admin.from('excel_import_rows').select('id', { count: 'exact', head: true }).eq('batch_id', batchId).eq('review_status', 'accepted'),
    a.admin.from('excel_import_rows').select('id', { count: 'exact', head: true }).eq('batch_id', batchId).eq('review_status', 'needs_mapping'),
    a.admin.from('excel_import_rows').select('id', { count: 'exact', head: true }).eq('batch_id', batchId).eq('review_status', 'rejected')
  ])
  for (const result of [page, unreviewed, accepted, needsMapping, rejected]) if (result.error) throw result.error
  return {
    rows: page.data || [],
    total_count: page.count || 0,
    page_size: pageSize,
    offset,
    summary: {
      unreviewed: unreviewed.count || 0,
      accepted: accepted.count || 0,
      needs_mapping: needsMapping.count || 0,
      rejected: rejected.count || 0
    }
  }
}

const decisions = new Set(['upload_batch','review_row','approve_batch','reject_batch'])
async function decide(a: any, action:string, data:Json) {
  if (!decisions.has(action)) throw new Error('Unsupported action')
  let payload: Json
  if (action==='upload_batch') {
    const filename=text(data.source_filename), sha=text(data.source_sha256), size=Number(data.source_size_bytes)
    const rows=data.rows
    if (!filename || filename.length>512 || !sha || !/^[0-9a-f]{64}$/i.test(sha) ||
      !Number.isSafeInteger(size) || size<=0 || size>25*1024*1024 ||
      !Array.isArray(rows) || !rows.length || rows.length>10000) throw new Error('Invalid Excel batch')
    payload={source_filename:filename,source_sha256:sha.toLowerCase(),source_size_bytes:size,
      rows:rows.map(stagingRow),workbook_profile:data.workbook_profile}
  } else if (action==='review_row') {
    const id=text(data.id), status=text(data.review_status)
    if (!id || !/^[1-9]\d{0,18}$/.test(id) || !status || !allowedStatus.has(status)) throw new Error('Invalid review status')
    payload={id,review_status:status,...(data.expected_status ? {expected_status:data.expected_status} : {})}
  } else {
    const id=text(data.batch_id)
    if (!id || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid batch id')
    payload={batch_id:id}
  }
  const {data:result,error}=await a.admin.rpc('gc_excel_stage_v1',{p_staff:a.staff.id,p_action:action,p_payload:payload})
  if(error) {
    const reason=String(error.message)
    if (/^excel_(?:invalid|pending|closed|duplicate|mapping_required|forbidden|changed)$/.test(reason)) throw new Error(reason)
    if (error.code==='23505') throw new Error('excel_invalid')
    throw new Error('Excel save failed')
  }
  return result
}


Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) })
  try {
    const a = await actor(req)
    if (req.method === 'GET') {
      const url = new URL(req.url)
      const kind = text(url.searchParams.get('kind')) || 'batches'
      if (kind === 'batches') return json(req, await listBatches(a))
      if (kind === 'rows') {
        const offset = Number(url.searchParams.get('offset') || 0)
        return json(req, await listRows(a, text(url.searchParams.get('batch_id')) || '', offset))
      }
      throw new Error('Unsupported query')
    }
    const body = await req.json().catch(() => ({})) as Json
    const action = text(body.action)
    const data = (body.data || {}) as Json
    return json(req, await decide(a, action || '', data))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const status = /Unauthorized/i.test(message) ? 401 : /Forbidden/i.test(message) ? 403
      : /^excel_(?:changed|pending|closed|duplicate|mapping_required)$/.test(message) ? 409
      : /Invalid|required|Unsupported|must be/i.test(message) ? 400 : 500
    return json(req, {error: status === 500 ? 'Excel service unavailable' : message}, status)
  }
})
