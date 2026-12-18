export default async({exec,query,migr,fail,sid,staff,staff2,c1,c2,uid,uid2,assert})=>{
  const line=sid(804),ship=sid(806),waiting=sid(808),rating=sid(901);
  await exec(`reset role;
    update shipments set directory_customer_id='${c1}' where id='${ship}';
    insert into shipment_tracking_events(shipment_id,status_key,note,is_public,occurred_at)
      values ('${ship}','customs','DO NOT EXPOSE',false,now()),('${ship}','at_transit_hub','PRIVATE EVENT NOTE',true,now());
    insert into cargo_load_items(id,load_id,item_type,billing_unit,boxes,customer_label,gc_code,directory_customer_id,erbil_arrived_at,delivery_photos)
      values ('${sid(900)}','${sid(803)}','Test','kg',1,'Test','GC-340','${c1}',now(),'[]');`);
  await migr('customer_activity_and_feedback');
  const feed=(tab='all',page=0,actor=uid,c=c1,item='null',type='null')=>`select gc_customer_activity('${actor}','${c}','${tab}',${type},${item},${page}) r`;
  const get=async(...args)=>(await query(feed(...args)))[0].r;
  const rate=(k=rating,id=line,score=2,actor=uid,c=c1,source='cargo')=>`select gc_give_rating('${actor}','${c}','${k}','${source}','${id}',${score},'Example <b>rating</b>')`;
  const review=(a=staff,k=sid(902))=>`select gc_review_rating('${a}','${k}','${rating}','Reviewed offline')`;
  const list=(a=staff,f='low')=>`select gc_rating_queue('${a}','${f}',0) r`;
  for(const who of ['anon','authenticated']){
    await exec('set role '+who);
    for(const sql of [feed(),rate(),list(),review(),'select * from gc_completed_targets','select * from gc_delivery_ratings'])
      await fail(sql,/permission denied/);
  }
  await exec('set role service_role');
  for(const sql of [feed('all',0,uid,c2),feed('parcels',0,uid2,c2,"'"+line+"'","'cargo'"),rate(rating,line,5,uid2,c2),
    rate(rating,waiting),rate(rating,sid(900)),list(staff2),list(uid),review(staff2)])await fail(sql,/gc_forbidden/);
  await fail(rate(rating,line,6),/gc_invalid/);await fail(feed('money',0,uid,c1,"'"+line+"'","'cargo'"),/gc_invalid/);
  const activity=await get(),money=await get('money');
  assert.ok(activity.more);assert.equal(money.rows.length,25);assert.equal(money.more,true);
  assert.notEqual((await get('money',1)).rows[0].reference,money.rows[0].reference);
  const journal=(await get('parcels',0,uid,c1,"'"+ship+"'","'shipment'")).rows;
  assert.equal(journal.some(x=>x.kind==='customs'),false);
  assert.equal(journal.some(x=>x.kind==='hub'),true);
  assert.equal(journal.filter(x=>x.kind==='delivered').length,1);
  assert.ok(!JSON.stringify(journal).includes('PRIVATE'));
  const given=async()=> (await get('ratings')).rows.find(x=>x.item===line);
  assert.equal((await given()).score,undefined);
  await query(rate());await query(rate());await fail(rate(sid(904)),/gc_conflict/);await fail(rate(rating,line,3),/gc_conflict/);
  assert.equal((await given()).score,2);
  await query(rate(sid(905),ship,5,uid,c1,'shipment'));
  const queue=async(v='low')=>(await query(list(staff,v)))[0].r;
  assert.equal((await queue()).meta.average,3.5);assert.equal((await queue()).rows.length,1);
  await query(review());await query(review());await fail(review(staff,sid(907)),/gc_conflict/);
  assert.equal((await queue()).rows.length,0);assert.equal((await queue('all')).rows.length,2);
  for(const tab of ['all','money','parcels','cases','ratings']){
    let page=0,data;
    do{
      data=await get(tab,page++);
      assert.ok(!/Reviewed offline|NEVER DISCLOSE|PRIVATE|latitude|actor_id|delivery_receiver|signature/.test(JSON.stringify(data)));
      assert.ok(page<20);
    }while(data.more);
  }
  await exec('reset role');
  console.log('✓ Scoped account timeline, old invoices beyond page one, private tracking fields excluded, post-delivery ratings and low-score review');
}
