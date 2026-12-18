export default async({exec,query,migr,fail,sid,staff,staff2,assert,db} )=>{
  const load=sid(701),line=sid(702),parcel=sid(703),s=sid(708),clerk=sid(710),hash='a'.repeat(64);
  await exec(`reset role;insert into staff(id,full_name,is_active,role,branch) values ('${clerk}','Other',true,'warehouse','dubai');
   insert into cargo_loads(id,status,billing_unit,origin,mode,load_code) values ('${load}','receiving','kg','dubai','land','STOCK');
   insert into cargo_load_items(id,load_id,item_type,billing_unit,boxes,customer_label,gc_code) values ('${line}','${load}','General','kg',2,'Stock','GC-340');
   insert into cargo_parcels(id,load_id,item_id,tracking_number,kind,received_on,delivered_at) values
    ('${parcel}','${load}','${line}','TEST-7001','carrier',current_date-40,null),
    ('${sid(704)}','${load}','${line}','TEST-7002','carrier',current_date,null),
    ('${sid(705)}','${load}','${line}','TEST-7003','carrier',current_date,now()),
    ('${sid(706)}','${load}','${line}','TEST-7004','sticker',current_date,null);`);
  await migr('inventory_and_stocktakes');
  const board=(tab='stock',who=staff2,place='dubai',kind='carrier',term='STOCK',bin='')=>
    `select gc_stock_board('${who}','${place}','${kind}','${tab}','${term}','${bin}',30,'${s}','${parcel}',0) as r`;
  const list=async(...args)=>(await query(board(...args)))[0].r;
  const act=(id,kind,bin,prev='null',cond='null',pic='null',person=staff2,reason='Checked')=>
    `select gc_stock_write('${person}','${sid(id)}','dubai','${parcel}','${kind}','${bin}','${reason}',${prev},${cond},${pic})`;
  const ctl=(n,task,code='',total=0,reason='',actor=staff2,place='dubai')=>
    `select gc_stocktake_action('${actor}','${sid(n)}','${task}','${place}','${s}','carrier','R1-05','${code}','${reason}',${total}) as r`;
  const val=n=>"'"+sid(n)+"'";
  for(const role of ['anon','authenticated']){
    await exec('set role '+role);
    for(const sql of [act(712,'move','R1-05'),board(),ctl(708,'begin'),'select * from gc_current_inventory','select * from gc_evidence_intents'])
      await fail(sql,/permission denied/);
  }
  await exec('set role service_role');
  await fail(board('unit',staff2,'hawler'),/gc_forbidden/);
  await fail(board('stock',sid(302)),/gc_forbidden/);
  assert.equal((await list()).meta.total,2);assert.equal((await list('old')).rows.length,1);
  assert.equal((await list('stock',staff2,'dubai','sticker')).rows.length,1);
  await fail(act(712,'move','<script>'),/gc_invalid/);await query(act(712,'move','r1-05'));await query(act(712,'move','R1-05'));
  await fail(act(713,'move','R1-06'),/gc_conflict/);
  assert.equal((await list('unit')).meta.bin,'R1-05');
  await fail(act(714,'damage','',val(712),'null',val(714)),/gc_invalid/);
  await exec(`insert into gc_evidence_intents(id,actor,purpose,subject,sha256,bytes,path)
    values ('${sid(714)}','${staff2}','damage','${parcel}','${hash}',600,'damage/${sid(714)}/${hash}.jpg')`);
  await fail(act(714,'damage','',val(712),'null',val(714),clerk),/gc_invalid/);
  await query(act(714,'damage','',val(712),'null',val(714)));
  assert.equal((await list('issues')).rows.length,1);
  await fail(act(715,'resolved','',val(712),'null'),/gc_conflict/);
  await query(act(715,'resolved','',val(712),val(714)));
  const detail=await list('unit');assert.equal(detail.rows.length,3);assert.equal(detail.meta.condition,null);
  assert.doesNotMatch(JSON.stringify(detail),/\.jpg|sha256/);
  await query(ctl(708,'begin'));await query(ctl(708,'begin'));
  assert.equal((await list('sessions')).rows.length,1);
  await query(act(716,'move','R1-06',val(712),val(715)));
  assert.equal((await list('missing')).rows[0].bin,'R1-05','snapshot must not follow later moves');
  await fail(ctl(717,'scan','TEST-7001',0,'',staff2,'china'),/gc_forbidden/);
  assert.equal((await query(ctl(717,'scan','test-7001')))[0].r.match,true);
  assert.equal((await query(ctl(718,'scan','TEST-7001')))[0].r.duplicate,true);
  const extra=(await query(ctl(719,'scan','NOT-OUR-ITEM')))[0].r;
  assert.equal(extra.match,false);assert.equal(extra.gc_code,undefined);
  assert.equal((await list('extra')).rows.length,1);assert.equal((await list('matched')).rows.length,1);
  assert.equal((await list('count')).meta.total,2);assert.equal((await list('missing')).rows.length,0);
  await fail(ctl(720,'finish','',2,'checked',clerk),/gc_forbidden/);
  await fail(ctl(720,'finish','',1,'checked'),/gc_conflict/);
  await fail(ctl(720,'finish','',2),/gc_reason_required/);
  await query(ctl(720,'finish','',2,'Investigate unknown'));
  await query(ctl(720,'finish','',2,'Investigate unknown'));
  await fail(ctl(721,'scan','AFTER-CLOSE'),/gc_count_closed/);
  assert.equal((await list('count')).meta.can_finish,false);
  assert.equal((await list('stock')).meta.total,2,'counting is independent of custody');
  await exec(`update cargo_loads set status='shipped' where id='${load}'`);
  assert.equal((await list()).meta.total,0,'in transit');
  await exec(`update cargo_parcels set erbil_scanned_at=now() where id='${parcel}'`);
  assert.equal((await list('stock',staff,'hawler')).meta.total,1);
  await fail(board('unit'),/gc_not_in_stock/);
  assert.equal((await list('log',staff2,'dubai','carrier','TEST-7001')).rows.length,4);
  assert.equal((await list('log',staff,'hawler','carrier','TEST-7001')).rows.length,0);
  assert.equal((await list('unit',staff,'hawler')).rows.length,0);
  await exec('reset role');
  console.log('✓ Private inventory by depot. Frozen bin counts, sticker separation, mismatch, duplicated scan, stale close, photo owner, holds and arrival');
}
