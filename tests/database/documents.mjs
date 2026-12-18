export default async ({exec,query,migr,fail,sid,staff,load,c1,c2,uid,uid2,assert})=>{
 const solo=sid(121),shared=sid(31);
 await exec(`create table payment_transactions(id uuid primary key,invoice_id uuid,transaction_type text,status text,
   amount numeric,currency text,method text,provider text,paid_at timestamptz,created_at timestamptz default now());
 create table shipment_financial_ledger(shipment_id text,entry_type text,amount numeric,currency text,reference text,created_at timestamptz default now());
 grant select on payment_transactions,shipment_financial_ledger,finance_transactions to service_role;
 insert into shipments(id,tracking_id,directory_customer_id,status) values ('${solo}','SINGLE','${c1}','delivered');
 insert into shipment_invoices(id,customer_user_id,shipment_id,invoice_number,currency,total,paid_total,status) values
 ('${sid(122)}',null,'${solo}','SOLO','IQD',12500,2500,'partially_paid'),
 ('${sid(123)}',null,'${shared}','PRIVATE-SHARED','IQD',4000,0,'issued'),
 ('${sid(124)}','${uid2}','${solo}','PRIVATE-DIRECT','IQD',10000,0,'issued'),
 ('${sid(125)}','${uid}',null,'PRIVATE-DRAFT','USD',100,0,'draft'),
 ('${sid(126)}','${uid}',null,'PRIVATE-VOID','USD',100,0,'void'),
 ('${sid(127)}','${uid}','${shared}','PERSONAL','USD',200,210,'paid');
 update shipment_invoices set previous_debt=2000,notes='PRIVATE',customer_mobile='PRIVATE',
   line_items='[{"description":"Cargo","quantity":1,"unit_price":10500,"amount":10500,"internal_cost":"PRIVATE"}]'
   where id='${sid(122)}';
 insert into shipment_invoices(customer_user_id,invoice_number,currency,total,paid_total,status)
   select '${uid}', 'I-'||n, 'AED', 11.01,1.01,'partially_paid' from generate_series(1,110) n;
 insert into payment_transactions(id,invoice_id,transaction_type,status,amount,currency,paid_at) values
 ('${sid(130)}','${sid(122)}','payment','succeeded',2500,'IQD','2026-12-18T22:05:00Z'),
 ('${sid(131)}','${sid(122)}','payment','reversed',10,'IQD',now()),
 ('${sid(132)}','${sid(122)}','refund','succeeded',1,'IQD',now()),
 ('${sid(133)}','${sid(122)}','payment','pending',50,'IQD',now()),
 ('${sid(134)}','${sid(124)}','payment','succeeded',10,'IQD',now()),
 ('${sid(135)}','${sid(122)}','adjustment','succeeded',1,'IQD',now()),
 ('${sid(136)}','${sid(122)}','payment','failed',10,'IQD',now());
 insert into cargo_payments(id,customer_key,amount,amount_usd,currency,load_id,voided_at,note) values
 ('${sid(140)}','${c1}',10,10,'USD','${load}',null,'PRIVATE'),
 ('${sid(141)}','${c2}',12,12,'USD',null,null,'PRIVATE'),
 ('${sid(142)}','${c1}',10,10,'USD',null,now(),'PRIVATE');
 insert into cargo_customer_balances(customer_key,billed_usd,paid_usd,due_usd,unpriced_lines)
 values ('${c1}',15,20,-5,1);
 insert into shipment_financial_ledger(shipment_id,entry_type,reference) values
 ('${shared}','charge','PRIVATE-SHARED'),('${solo}','charge','MY-CHARGE');
 insert into finance_transactions(gc_code,type,reference) values
 ('GC-340','customer_payment','MINE'),('GC-240','customer_charge','PRIVATE');`);
 await migr('customer_finance_documents');
 const doc=(kind='statement',key=null,actor=uid,c=c1)=>`select gc_finance_document('${actor}','${c}','${kind}',${key?"'"+sid(key)+"'":'null'}) as value`;
 for (const role of ['anon','authenticated']){
   await exec('set role '+role);
   await fail(doc(),/permission denied/);
 }
 await exec('set role service_role');
 for(const sql of [doc('statement',null,uid2),doc('statement',null,staff),doc('statement',null,uid,c2),
   ...[123,124,125,126].map(n=>doc('invoice',n)),...[131,132,133,134,135,136].map(n=>doc('receipt',n)),
   doc('cargo_receipt',141),doc('cargo_receipt',142)])await fail(sql,/gc_forbidden/);
 for (const sql of [doc('other'),doc('invoice'),doc('statement',122)]) await fail(sql,/gc_invalid/);
 const read=async(...args)=>{
   const {value}=(await query(doc(...args)))[0];
   assert.ok(!JSON.stringify(value).includes('PRIVATE'));
   assert.equal(value.code,'GC-340');
   return value.record;
 };
 const statement=await read();
 assert.equal(statement.invoices.length,122);
 assert.equal(statement.totals.find(x=>x.currency==='AED').due,1100);
 assert.equal(statement.totals.find(x=>x.currency==='USD').credit,10);
 assert.equal(statement.payments.length,3);
 assert.equal(statement.cargo.credit,5);
 assert.equal(statement.cargo_payments.length,2);
 assert.equal(statement.moves.length,2);
 const bill=await read('invoice',122);
 assert.equal(bill.previous_debt,2000);assert.equal(bill.due,10000);assert.equal(bill.lines[0].description,'Cargo');
 assert.equal((await read('receipt',130)).day,'2026-12-19');
 assert.equal((await read('cargo_receipt',140)).load_code,'EXAMPLE');
 await exec(`insert into shipment_cargo_items values ('${solo}','${c2}');
 update customer_directory set is_active=false,code='gc-340' where id='${c2}'`);
 await fail(doc('invoice',122),/gc_forbidden/);
 await fail(doc('receipt',130),/gc_forbidden/);
 assert.equal((await read()).moves.length,0);
 await exec(`update customer_directory set is_active=false where id='${c1}'`);
 await fail(doc(),/gc_forbidden/);
 await exec(`reset role;update customer_directory set is_active=true,code=null where id in ('${c1}','${c2}')`);
 console.log('✓ Full snapshot beyond recent activity, per-currency credit, single-owner legacy bills, Erbil date, failed/refunded/voided receipt denial and private field isolation');
}
