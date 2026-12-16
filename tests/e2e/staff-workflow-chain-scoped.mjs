// Isolated in-memory PostgreSQL. No remote connection or customer records.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const {PGlite}=await import(process.env.PGLITE_PACKAGE || '@electric-sql/pglite')
const db=new PGlite()
const A='00000000-0000-4000-8000-000000000101'
const B='00000000-0000-4000-8000-000000000102'
const C='00000000-0000-4000-8000-000000000103'
const D='00000000-0000-4000-8000-000000000104'
const E='00000000-0000-4000-8000-000000000105'
const O='00000000-0000-4000-8000-000000000201'
const F='00000000-0000-4000-8000-000000000202'
const I='00000000-0000-4000-8000-000000000203'
const N='00000000-0000-4000-8000-000000000204'
const W='00000000-0000-4000-8000-000000000205'
const X='00000000-0000-4000-8000-000000000206'
const call=async(x,track=false)=>(await db.query('select public.get_staff_workflow_chain_v2($1,$2) result',[x,track])).rows[0].result
async function user(id,anon=false) {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('test.uid',$1,false), set_config('test.anon',$2,false)",[id,String(anon)])
}
try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema private;
    create schema auth;
    grant usage on schema private to authenticated;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create function private.is_real_authenticated_session() returns boolean language sql stable
       as $$select auth.uid() is not null and current_setting('test.anon',true) is distinct from 'true'$$;
    create table public.staff(id uuid primary key, role text, branch text, is_active boolean);
    create table public.shipments(id uuid primary key, tracking_id text, branch text, route text, status text, customer_key text);
    create table public.staff_workflow_events(id uuid primary key default gen_random_uuid(), event_type text, source_table text,
      source_id text, payload jsonb, occurred_at timestamptz default now(), created_at timestamptz default now(), shipment_id text);
    alter table public.staff_workflow_events enable row level security;
    insert into public.staff values ('${O}','operations','dubai',true),('${F}','accountant','erbil',true),
      ('${I}','operations','dubai',false),('${W}','warehouse_uae','china',true),('${X}','operations','all',true);
    insert into public.shipments values ('${A}','TEST-A','dubai','Dubai → Erbil','shipped','same-customer'),
      ('${B}','TEST-B','china','China → Erbil','shipped','same-customer'),('${C}','TEST-C','dubai','Dubai → Erbil','shipped','same-customer'),
      ('${D}','TEST-DUP','dubai','Dubai → Erbil','shipped','same-customer'),
      ('${E}','TEST-DUP','dubai','Dubai → Erbil','shipped','same-customer');
    insert into public.staff_workflow_events(event_type,source_table,source_id,shipment_id,payload) values
      ('shipment_created','shipments','event-A','${A}','{"amount":999}'),
      ('invoice','shipment_invoices','invoice-A','${A}','{"amount":12}'),
      ('finance_ledger','shipment_financial_ledger','cash-A','${A}','{"amount":12}'),
      ('shipment_status','shipment_invoices','incorrect-label','${A}','{"amount":888}'),
      ('shipment_created','shipments','event-B','${B}','{}'),
      ('shipment_created','shipments','event-C','${C}','{}');
  `)
  await db.exec(await readFile(new URL('../../supabase/migrations/20261216195800_staff_workflow_chain_scoped.sql',import.meta.url),'utf8'))
  await user(O)
  const op=await call(A)
  assert.equal(op.shipment.id,A)
  assert.deepEqual(op.events.map(e=>e.source_id),['event-A'])
  assert.deepEqual(op.events[0].payload,{})
  assert.deepEqual(await call('TEST-A',true),op)
  assert.equal(await call(B),null)
  assert.equal(await call('TEST-B',true),null)
  assert.equal(await call('TEST-DUP',true),null)
  assert.deepEqual((await call(C)).events.map(e=>e.source_id),['event-C'])
  await assert.rejects(db.query('select * from public.staff_workflow_events'),{code:'42501'})
  await user(W)
  assert.equal((await call(A)).shipment.id,A)
  assert.equal(await call(B),null)
  await user(X)
  assert.equal(await call(A),null)
  await user(F)
  const fin=await call(A)
  assert.equal(fin.events.find(e=>e.source_id==='invoice-A').payload.amount,12)
  assert(fin.events.some(e=>e.source_id==='cash-A'))
  assert(!fin.events.some(e=>['event-B','event-C'].includes(e.source_id)))
  assert.equal(await call('bad ID'),null)
  await user(N)
  await assert.rejects(call(A),{code:'42501'})
  await user(I)
  await assert.rejects(call(A),{code:'42501'})
  await user(O,true)
  await assert.rejects(call(A),{code:'42501'})
  await db.exec('reset role; set role anon')
  await assert.rejects(call(A),{code:'42501'})
  console.log('PASS: shipment ID/tracking, same customer separation, branch/fixed branch, financial redaction, no table access, inactive/anonymous/customer denied')
} finally { await db.close() }
