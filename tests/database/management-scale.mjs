// Optional. Run 'node tests/database/ops.mjs --scale' on an isolated machine.
export default async({exec,query,staff,assert})=>{
  const day="(now() at time zone 'Asia/Baghdad')::date",sql=`select gc_management_report('${staff}','year',${day}) v`;
  const snapshot=async()=> (await query(sql))[0].v;
  const units=r=>r.inventory.find(x=>x.depot==='dubai'&&x.kind==='carrier')?.units||0;
  const before=units(await snapshot());
  await exec(`insert into cargo_loads(id,status,origin,mode,load_code)
      select md5('rpLoad'||i)::uuid,'receiving','dubai','land','RP-'||i from generate_series(1,100) i;
    insert into cargo_load_items(id,load_id,item_type,customer_label,boxes,gc_code,billing_unit,amount_usd)
      select md5('rpItem'||i)::uuid,md5('rpLoad'||(1+(i-1)/100))::uuid,'GENERAL','Label '||i,10,'GC-'||(i+10000),'kg',37
      from generate_series(1,10000) i;
    insert into cargo_parcels(id,kind,load_id,item_id,gc_code,tracking_number,received_on,created_by)
      select md5('rpParcel'||i)::uuid,'carrier',md5('rpLoad'||(1+(i-1)/1000))::uuid,md5('rpItem'||(1+(i-1)/10))::uuid,
        'GC-'||(10001+(i-1)/10),'RPT'||lpad(i::text,12,'0'),${day}-(i%90),'${staff}'
      from generate_series(1,100000) i;
    insert into gc_stock_events(id,actor,parcel_id,depot,tracking,kind,bin)
      select gen_random_uuid(),'${staff}',id,'dubai',tracking_number,'move','A-01'
        from cargo_parcels where tracking_number like 'RPT%' and right(tracking_number,1) in ('0','2','4','6','8');
    analyze cargo_parcels; analyze cargo_loads; analyze cargo_load_items; analyze gc_stock_events; set role service_role`);
  for(let i=0;i<3;i++){
    const t=performance.now(),report=await snapshot(),ms=Math.round(performance.now()-t);
    const bytes=Buffer.byteLength(JSON.stringify(report));
    assert.equal(units(report)-before,100000);assert.ok(bytes<50000);
    console.log(`✓ Aggregate report across 100,000 more parcels and 50,000 bin scans in ${ms} ms, ${bytes} bytes`);
  }
  await exec('reset role');
};
