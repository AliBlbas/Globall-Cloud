export default async({exec,query,migr,sid,fail,staff,staff2,assert})=>{
  await migr('owner_period_report');
  const actor=sid(1321), l1=sid(1322),l2=sid(1323),i1=sid(1324),i2=sid(1325),customer=sid(1326);
  const report=(time='day',d="'2020-02-29'",owner=staff)=>`select gc_management_report('${owner}','${time}',${d}) v`;
  const read=async(...args)=>(await query(report(...args)))[0].v;
  for(const role of ['anon','authenticated']){
    await exec('set role '+role);
    await fail(report(),/permission denied/);
    await fail('select * from gc_branch_dues',/permission denied/);
  }
  await exec('set role service_role');
  await fail(report('month',"'2020-02-29'",staff2),/gc_forbidden/);
  await fail(report('week'),/gc_invalid/);
  await fail(report('day','current_date+3'),/gc_invalid/);
  await fail(report('day','null'),/gc_invalid/);
  const baseline=await read('month');
  await exec(`reset role;
    insert into staff(id,full_name,is_active,role,branch) values ('${actor}','Period fixture',true,'accountant','hawler');
    insert into staff_activity_log(staff_id,action,created_at) values
      ('${actor}','cargo.scan_review','2020-02-28T20:59:59Z'),('${actor}','cargo.scan_review','2020-02-28T21:00:00Z'),
      ('${actor}','cargo.scan_review','2020-02-29T21:00:00Z');
    insert into ledger_cash_entries(branch,currency,direction,amount,entry_date) values
      ('dubai','USD','opening',200,'2020-01-31'),('dubai','USD','opening',100,'2020-02-01'),
      ('dubai','USD','in',30,'2020-02-21'),('dubai','USD','opening',20,'2020-02-22'),
      ('dubai','USD','out',40,'2020-02-29'),('dubai','USD','out',15,'2020-03-01'),
      (null,'USD','in',900,'2020-02-29'),('dubai','AED','in',400,'2020-02-29');
    insert into cargo_loads(id,origin,mode,status,opened_at,shipped_at,closed_at) values
      ('${l1}','usa','air','closed','2020-02-01','2020-02-28T21:00Z','2020-02-29T10:00Z'),
      ('${l2}','china','sea','receiving','2020-02-05','2020-02-29T13:00Z',null);
    insert into cargo_load_items(id,load_id,directory_customer_id,customer_label,gc_code,item_type,amount_usd,erbil_arrived_at) values
      ('${i1}','${l1}','${customer}','PRIVATE-RP','GC-TEST-RP','GENERAL',50,'2020-02-29T09:00Z'),
      ('${i2}','${l2}','${customer}','PRIVATE-RP','GC-TEST-RP','GENERAL',90,null);
    insert into cargo_payments(customer_key,amount_usd,voided_at) values ('${customer}',65,null),('${customer}',99,now());
    insert into cargo_parcels(load_id,item_id,kind,received_on,created_by,tracking_number,delivered_at) values
      ('${l1}','${i1}','carrier','2020-02-28','${actor}','TEST-REPORT-01','2020-02-29T20:59Z'),
      ('${l2}','${i2}','carrier','2020-02-29','${actor}','TEST-REPORT-02',null),
      ('${l2}','${i2}','sticker','2020-02-29','${actor}','TEST-REPORT-03',null);
    set role service_role`);
  const day=await read(),month=await read('month'),year=await read('year');
  assert.deepEqual([month.totals.start,month.totals.through],['2020-02-01','2020-02-29']);
  assert.deepEqual([year.totals.start,year.totals.through],['2020-01-01','2020-12-31']);
  const line=(object,ccy='USD')=>object.cash.find(x=>x.branch==='dubai'&&x.currency===ccy);
  assert.deepEqual(['opening','adjustment','receipts','disbursements','expected'].map(x=>line(month)[x]),[300,20,30,40,310]);
  assert.equal(line(day).opening,350);assert.equal(line(day).expected,310);
  assert.equal(line(year).expected,295);assert.equal(line(day,'AED').expected,400);
  assert.equal(day.totals.loads.net,null);assert.equal(day.totals.loads.incomplete,1);
  assert.ok(!JSON.stringify(day).includes('PRIVATE-RP'));
  const person=r=>r.staff.find(s=>s.name==='Period fixture');
  assert.deepEqual([person(day).actions,person(month).reviews,person(year).actions],[1,2,3]);
  assert.equal(person(day).scanned,1);
  const goods=(place,kind='carrier')=>day.inventory.find(x=>x.depot===place&&x.kind===kind);
  assert.equal(goods('usa').outgoing,1);assert.equal(goods('china').outgoing,0);
  assert.equal(goods('china','sticker').incoming,1);assert.equal(goods('china').incoming,1);
  assert.equal(goods('hawler').incoming,1);assert.equal(goods('hawler').outgoing,1);
  const due=(r,k)=>r.dues.find(d=>d.branch===k&&d.source==='cargo')?.total||0;
  assert.equal(due(day,'china')-due(baseline,'china'),75);assert.equal(due(day,'usa')-due(baseline,'usa'),0);
  assert.deepEqual(day.dues,year.dues);
  assert.equal(day.attention.unassigned,baseline.attention.unassigned+1);
  const [compare]=await query(`with a as (select source,currency,sum(total) balance from gc_branch_dues group by 1,2),
    b as (select source,currency,sum(total) balance from gc_debt_aging group by 1,2)
    select count(*)::int n from a full join b using(source,currency) where a.balance is distinct from b.balance`);
  assert.equal(compare.n,0);
  const now=await read('year',"(now() at time zone 'Asia/Baghdad')::date");
  assert.equal(now.totals.through,now.day);assert.ok(now.attention.refunds>=1);
  // Goods that the origin did not register are entered in Erbil after they arrived. The origin never took them in or sent
  // them, whatever day they are from; goods it did register and Erbil scanned later still count for both.
  await exec('reset role;create schema if not exists private');
  await migr('erbil_load_registration');
  const [l3,i3,i4]=[sid(1327),sid(1328),sid(1329)];
  await exec(`insert into cargo_loads(id,origin,mode,status,opened_at,shipped_at,arrived_at) values
      ('${l3}','dubai','land','arrived','2020-02-28','2020-02-28T21:00Z','2020-02-29T09:00Z');
    insert into cargo_load_items(id,load_id,customer_label,gc_code,item_type,registered_in_erbil) values ('${i3}','${l3}','PRIVATE-RP','GC-TEST-RP','GENERAL',false),
      ('${i4}','${l3}','PRIVATE-RP','GC-TEST-RP','OTHER',true);
    insert into cargo_parcels(load_id,item_id,kind,received_on,created_by,tracking_number,created_at,erbil_scanned_at) values
      ('${l3}','${i3}','sticker','2020-02-29','${actor}','TEST-REPORT-04','2020-02-28T08:00Z','2020-02-29T09:00Z'),
      ('${l3}','${i3}','sticker','2020-02-29','${actor}','TEST-REPORT-05','2020-02-29T09:00Z','2020-02-29T09:00Z'),
      ('${l3}','${i3}','sticker','2020-02-29','${actor}','TEST-REPORT-06','2020-02-29T10:00Z','2020-02-29T09:00Z'),
      -- Entered in Erbil; then the arrival was corrected to a later hour.
      ('${l3}','${i4}','sticker','2020-02-29','${actor}','TEST-REPORT-07','2020-02-29T08:00Z','2020-02-29T09:00Z');
    set role service_role`);
  const late=(await read()).inventory.filter(x=>x.kind==='sticker'), flow=place=>{const x=late.find(r=>r.depot===place);return [x?.incoming,x?.outgoing];};
  assert.deepEqual([flow('dubai'),flow('hawler')],[[1,1],[4,0]]);
  await exec('reset role');
  const previous=(await read()).attention;
  await migr('management_branch_checks');
  await exec('set role service_role');
  const {branch_checks:byOrigin,...same}=(await read()).attention;
  assert.deepEqual(previous,same,'Existing alerts, cash and pending counts must not change');
  assert.ok(Array.isArray(byOrigin));
  const sum=field=>byOrigin.reduce((n,v)=>n+v[field],0);
  assert.equal(sum('missing_rows'),same.flags.missing||0);
  assert.equal(sum('requests'),same.decisions);
  assert.equal(sum('ownership'),(same.flags.waiting||0)+(same.flags.wrong_owner||0));
  assert.equal(sum('missing_units'),Number((await query("select coalesce(sum(expected-actual),0) n from gc_warehouse_flags where kind='missing'"))[0].n));
  assert.equal(sum('extra_units'),Number((await query("select coalesce(sum(actual-expected),0) n from gc_warehouse_flags where kind='extra'"))[0].n));
  assert.ok(!JSON.stringify(byOrigin).includes('PRIVATE'));
  await fail(report('day',"'2020-02-29'",actor),/gc_forbidden/);
  await exec('reset role; set role authenticated');
  await fail(report(),/permission denied/);
  await exec('reset role');
  console.log('✓ Owner period reports, leap month and Erbil midnight, opening balances, per-currency cash, cross-branch FIFO, split inventory, goods registered in Erbil and private data exclusion');
}
