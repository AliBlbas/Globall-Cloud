export default async ({exec,query,migr,fail,sid,staff,staff2,load,c1,c2,session,alert,uid,uid2,assert})=>{
 await migr('business_control');
 const today="(now() at time zone 'Asia/Baghdad')::date";
 const sample=(branch='hawler',currency='IQD')=>`select * from public.gc_cash_snapshot(${today}) where branch='${branch}' and currency='${currency}'`;
 await exec(`insert into ledger_cash_entries(branch,currency,direction,amount,entry_date) values
 ('hawler','IQD','opening',1000,${today}-1),('hawler','IQD','in',500,${today}),
 ('hawler','IQD','out',100,${today}),('hawler','IQD','in',50,${today}+1),
 ('dubai','USD','opening',10,${today}),('dubai','AED','out',5,${today}),
 (null,'IQD','opening',5000,${today});`);
 await exec('set role authenticated'); await fail(sample(),/permission denied/);
 await fail('select * from gc_debt_aging',/permission denied/);
 await exec('set role service_role');
 const [first]=await query(sample());
 assert.equal(+first.opening,1000);assert.equal(+first.expected,1400);assert.equal(+first.receipts,500);assert.equal(+first.disbursements,100);
 assert.equal(+(await query(sample('dubai','USD')))[0].expected,10); assert.equal(+(await query(sample('dubai','AED')))[0].expected,-5);
 const close=(version,amount=1350,note='recount',id=11,person=staff,day=today)=>`select gc_close_cash('${person}','${sid(id)}',${day},'hawler','IQD',${amount},'${version.ledger_version}',${version.revision},'${note}')`;
 await fail(close(first,1350,'',11,staff2),/gc_forbidden/);
 await fail(close(first,1350,' '),/gc_reason_required/);
 await fail(close(first,1350.1),/gc_invalid/);
 await fail(close(first,1350,'x',11,staff,today+'+1'),/gc_invalid/);
 await query(close(first));await query(close(first));
 const [second]=await query(sample());assert.equal(+second.difference,-50);assert.equal(second.revision,1);assert.equal(second.stale,false);
 await fail(close(first,1350,'x',12),/gc_conflict/);
 await fail(close(second,1350,'x',12),/gc_already_closed/);
 await exec(`insert into ledger_cash_entries(branch,currency,direction,amount,entry_date) values ('hawler','IQD','out',50,${today});`);
 const [third]=await query(sample());assert.equal(third.stale,true);
 await fail(close(second,1350,'note',12),/gc_conflict/);
 await query(close(third,1350,'correction',12));
 assert.equal(+(await query(sample()))[0].difference,0);
 assert.equal((await query('select * from gc_cash_counts')).length,2);
 console.log('✓ Closing counts, ledger snapshot and idempotency, stale backdated postings, permissions, revision, FX isolation');
 const net=async()=> (await query(`select * from gc_load_results where id='${load}'`))[0];
 assert.equal((await net()).net,null);
 await exec(`update cargo_load_items set rate_usd_per_kg=3,weight_kg=20,amount_usd=60,erbil_arrived_at=now()-interval '40 days' where load_id='${load}';`);
 assert.equal((await net()).net,null);
 await exec(`update cargo_loads set carrier_rates='{"GENERAL":1.25}'::jsonb,opened_at=now()-interval '80 days' where id='${load}'`);
 assert.equal(+(await net()).net,35);
 await exec(`update cargo_loads set final_cost_usd=27.50 where id='${load}'; insert into company_cost_entries(id,currency,amount) values ('${sid(21)}','IQD',7500);`);
 const extra=(id,fx=1500,who=staff)=>`select gc_add_load_expense('${who}','${sid(id)}','${load}','${sid(21)}','Loading',7500,'IQD',${fx})`;
 await fail(extra(18,1500,staff2),/gc_forbidden/);await fail(extra(18,0),/gc_invalid/);
 await query(extra(18));await query(extra(18));
 await fail(extra(19),/duplicate key/);
 assert.equal(+(await net()).net,27.50);assert.equal(+(await net()).allocated,5);
 console.log('✓ Missing price or carrier withheld, final carrier overrides card, FX and linked charge counted once');
 await exec(`insert into cargo_payments(customer_key,amount_usd) values ('${c1}',10);
 insert into cargo_payments(customer_key,amount_usd,voided_at) values ('${c1}',15,now());
 insert into shipments(id,total_amount,paid_amount,currency,customer_gc_code,status) values ('${sid(30)}',100,25,'USD','GC-340','delivered'),('${sid(31)}',5000,1000,'IQD','GC-240','shipped');
 insert into shipment_invoices(customer_user_id,shipment_id,currency,total,paid_total,status,due_at)
 select '${uid}', '${sid(30)}','USD',10,2,'partially_paid',(${today}-d)::timestamp at time zone 'Asia/Baghdad'
 from (values(-1),(0),(1),(29),(30),(59),(60),(89),(90),(120)) x(d);
 insert into shipment_invoices(customer_user_id,shipment_id,currency,total,paid_total,status) values
 ('${uid}','${sid(30)}','USD',999,0,'void'),('${uid}','${sid(30)}','USD',555,0,'draft');`);
 const debts=await query('select * from gc_debt_aging');
 assert.equal(debts.length,3);
 const inv=debts.find(r=>r.source==='invoice');
 assert.equal(+inv.total,80);for(const col of ['current_due','under30','days30','days60','days90'])assert.equal(+inv[col],16,col);
 assert.equal(+debts.find(r=>r.source==='cargo').days30,50);
 assert.equal(+debts.find(r=>r.source==='shipment').undated,4000);
 await exec('reset role');
 console.log('✓ Aging edges at 0/1/29/30/59/60/89/90, partial and voided payments, undated and unbilled shipments separated');
}
