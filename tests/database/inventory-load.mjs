// Run with node tests/database/inventory-load.mjs, in memory on this computer.
// Tests the real inventory migration and its indexes, never a remote database.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const dir='supabase/migrations/';
const id='50000000-0000-4000-8000-000000000000';
const run='50000000-0000-4000-8000-000000000001';
const rows=async sql=>(await db.query(sql)).rows;
const read=path=>readFileSync(path,'utf8');
const samples={};
async function timed(name,sql,n=1){
  const ms=[];let result;
  for(let i=0;i<n;i++){
    const start=performance.now();
    result=await rows(sql);
    ms.push(Math.round(performance.now()-start));
  }
  samples[name]=ms;console.log(name,ms,'ms');
  return result[0].r;
}
try{
 await db.exec(read('tests/database/structure.sql'));
 await db.exec(read(dir+readdirSync(dir).find(x=>x.endsWith('_inventory_and_stocktakes.sql'))));
 await db.exec(`insert into staff(id,full_name,is_active,role,branch) values ('${id}','Test',true,'warehouse_uae','dubai');
  insert into cargo_loads(id,status,origin,mode,load_code)
    select md5('load'||i)::uuid,'receiving','dubai','land','L-'||i from generate_series(1,100) i;
  insert into cargo_load_items(id,load_id,item_type,customer_label,boxes,gc_code,billing_unit)
    select md5('item'||i)::uuid,md5('load'||(1+(i-1)/100))::uuid,'GENERAL','Customer '||i,10,'GC-'||(i+100),'kg'
    from generate_series(1,10000) i;
  insert into cargo_parcels(id,kind,load_id,item_id,gc_code,tracking_number,received_on)
    select md5('parcel'||i)::uuid,'carrier',md5('load'||(1+(i-1)/1000))::uuid,md5('item'||(1+(i-1)/10))::uuid,
       'GC-'||(101+(i-1)/10),'JTE'||lpad(i::text,12,'0'),current_date-(i%90)
    from generate_series(1,100000) i;
  insert into gc_stock_events(id,actor,parcel_id,depot,tracking,kind,bin)
    select gen_random_uuid(),'${id}',id,'dubai',tracking_number,'move','A-'||right(tracking_number,2)
      from cargo_parcels where right(tracking_number,1) in ('0','2','4','6','8');
  analyze cargo_parcels; analyze cargo_loads; analyze cargo_load_items; analyze gc_stock_events; set role service_role`);
 const board=(tab='stock',term='',bin='')=>`select gc_stock_board('${id}','dubai','carrier','${tab}','${term}','${bin}',30,'${run}',null,0) as r`;
 const single=await timed('exact',board('stock','JTE000000034000'),3);
 assert.equal(single.meta.total,1);
 const full=await timed('stock',board(),2);
 assert.equal(full.meta.total,100000);assert.equal(full.rows.length,30);assert.equal(full.meta.no_bin,50000);
 assert.equal(full.more,true);
 const bin=await timed('bin',board('stock','','A-02'),2);assert.equal(bin.meta.total,1000);
 await timed('snapshot',`select gc_stocktake_action('${id}','${run}','begin','dubai','${run}','carrier',null,null,null,null) as r`);
 const scan=code=>`select gc_stocktake_action('${id}',gen_random_uuid(),'scan','dubai','${run}','carrier',null,'${code}',null,null) as r`;
 const first=await timed('scan',scan('JTE000000034000'));assert.equal(first.match,true);
 const dupe=await timed('duplicate',scan('JTE000000034000'),3);assert.equal(dupe.duplicate,true);
 const other=await timed('extra',scan('EXTRA-00001'));assert.equal(other.match,false);
 await db.exec(`insert into gc_counted_units(id,stocktake_id,tracking,actor)
   select gen_random_uuid(),'${run}',tracking,'${id}' from gc_expected_units
   where tracking<'JTE000000100000' and tracking<>'JTE000000034000';reset role;analyze gc_expected_units;analyze gc_counted_units;set role service_role`);
 const variance=await timed('variance',board('missing'),2);
 assert.equal(variance.meta.expected,100000);assert.equal(variance.meta.total,100000);
 assert.equal(variance.meta.matched,99999);assert.equal(variance.meta.missing,1);assert.equal(variance.meta.extra,1);
 assert.equal(variance.rows[0].tracking,'JTE000000100000');
 const closed=await timed('finish',`select gc_stocktake_action('${id}',gen_random_uuid(),'finish','dubai','${run}','carrier',null,null,'Investigate two variances',100000) as r`);
 assert.equal(closed.totals.missing,1);
 console.log('PASS stock reconciliation',JSON.stringify(samples));
}catch(e){console.error(e.message,e.where,e.cause?.message);process.exitCode=1}finally{await db.close()}
