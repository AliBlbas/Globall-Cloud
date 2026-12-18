export default async function({exec,query,migr,fail,sid,staff,staff2,assert}) {
  await exec(`reset role;
    create table auth.users(id uuid primary key,last_sign_in_at timestamptz);
    create table staff_permission_grants(staff_id uuid,permission text);
    create table staff_permissions(staff_id uuid,permission text);
    create table payment_sessions(id uuid primary key, status text,created_at timestamptz);
    create table staff_alerts(id uuid primary key);
    create table staff_tasks(id uuid primary key,status text,assignee_id uuid);
    create table warehouse_receipts(id uuid primary key);
    create table shipment_tracking_events(shipment_id text,created_at timestamptz default now());
    create table excel_import_rows(batch_id uuid,review_status text);
    create table excel_import_batches(id uuid primary key,import_status text);
    grant select on payment_sessions,staff_alerts,staff_tasks,warehouse_receipts,shipment_tracking_events,excel_import_rows,excel_import_batches to service_role;
    insert into auth.users values ('${staff}',now());
    insert into staff_permissions values ('${staff}','test');
    insert into excel_import_batches values ('${sid(211)}','rejected'),('${sid(212)}','reviewing'),('${sid(213)}','committed');
    insert into excel_import_rows select '${sid(211)}','unreviewed' from generate_series(1,208);
    insert into excel_import_rows values ('${sid(213)}','needs_mapping');
    insert into shipments(id,status,customer_gc_code,created_at,branch) values ('${sid(214)}','delivered',null,now()-interval '9 days','dubai'),
      ('${sid(215)}','at_origin','GC-340',now(),'dubai'),('${sid(216)}','at_origin',null,now()-interval '9 days','china');
    insert into shipment_tracking_events(shipment_id) values ('${sid(215)}');
  `);
  await migr('owner_safety_and_work_queue');
  const rpc=(who=staff)=>`select gc_operational_counts('${who}') as out`;
  const access=(who=staff)=>`select gc_staff_assurance('${who}') as out`;
  for (const role of ['anon','authenticated']) {
    await exec('set role '+role);await fail(rpc(),/permission denied/);await fail(access(),/permission denied/);await exec('reset role')
  }
  await exec('set role service_role');
  await fail(rpc(sid(217)),/gc_forbidden/); await fail(access(staff2),/gc_forbidden/);
  const overview=async(who)=> (await query(rpc(who)))[0].out;
  const initial=await overview();
  assert.equal(initial.workflow.excel_review_pending,0);
  const first=(await query(access()))[0].out;
  assert.equal(first.staff.find(r=>r.self).protected,false);
  assert.equal(first.staff.find(r=>r.self).permissions,1);
  assert.doesNotMatch(JSON.stringify(first),/email|token|factor_id|secret/);
  await exec(`reset role;insert into auth.mfa_factors values ('${staff}','verified');
    insert into excel_import_rows select '${sid(212)}','unreviewed' from generate_series(1,1105);
    insert into excel_import_rows values ('${sid(212)}','needs_mapping'),('${sid(212)}','rejected');
    set role service_role`);
  assert.equal((await query(access()))[0].out.staff.find(r=>r.self).protected,true);
  const full=await overview(),regional=await overview(staff2);
  assert.equal(full.workflow.excel_review_pending,1106);
  assert.equal(regional.workflow.excel_review_pending,0);
  assert.equal(regional.quality.missing_timeline,0);
  assert.equal(regional.quality.finance_transactions,null);
  assert.equal(regional.quality.stale_72h,0);
  await exec('reset role');
  console.log('✓ Owner access review, private factors, branch scope, closed loads, 208 excluded rows and 1,106 active Excel reviews');
}
