// The Erbil dock in memory: loads and goods that the origin could not register. Used by the browser suites that enter
// them (erbil-register, erbil-label-scan). Nothing reaches the live system, and every name and code is invented.
import assert from 'node:assert/strict';
import {staffPage} from './staff-page.mjs';
import {cargoLoadsMock} from './mock-supabase.mjs';

export const NOW=new Date('2026-12-25T21:30:00Z');  // half past midnight on 26 December in Erbil
export const L53='7a1f0000-0000-4000-8000-000000000053', SEA='7a1f0000-0000-4000-8000-0000000000c1';
const person=(n,name,phone,account,rates=[])=>['GC-'+n,{id:'c0000000-0000-4000-8000-00000000'+n,gc_code:'GC-'+n,name,whatsapp_phone:phone,has_account:account,is_active:true,rates}];
export const people=Object.fromEntries([person(1005,'Shilan','+9647500000000',true),person(1044,'Aras <img src=x>','+9647511111111',false),
  person(1031,'Dilnya',null,false),person(1012,'Rebin','+9647522222222',true,[{origin:'china',mode:'sea',item_type:'SHEIN',sell_usd_per_kg:99},{origin:'dubai',mode:'land',item_type:'SHEIN',sell_usd_per_kg:1.25}])]);
const list={SHEIN:1.5,IHERB:10,GENERAL:180};
const round=n=>Math.round(n*100)/100;
export const plain=async x=>(await x.innerText()).replace(/[\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim();
export const PNG={name:'a.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')};

function server(role){
  const manager=role==='super_admin'||role==='admin', money=manager||role==='accountant';
  const can={role,money,rates:money,origins:manager?['dubai','china','usa']:[],dubai:manager,erbil:manager||role==='warehouse_erbil',deliver:true,manage:money,register:manager};
  const loads=new Map(), lines=[], posts=[], gone=new Set();
  const parcels=new Map(), announced=new Map();        // tracking number → {line, request}; tracking number → GC code of a pre-alert
  let next=null, hold=null, reads=0;
  const no=(status,error,code,more={})=>[status,{error,code,...more}];
  const known=()=>[...cargoLoadsMock(new URL('https://x/?view=loads'),{method:()=>'GET'}).loads,...loads.values()];
  const of=id=>lines.filter(l=>l.load_id===id);
  const units=i=>i.boxes+[...parcels.values()].filter(x=>x.line===i.id).length;
  const taken=codes=>codes.filter(c=>parcels.has(c)).map(code=>{
    const line=lines.find(l=>l.id===parcels.get(code).line), load=known().find(l=>l.id===line.load_id);
    return {code,load_id:load.id,load_code:load.load_code,gc_code:line.gc_code,customer_label:line.customer_label,item_type:line.item_type,received:true};
  });
  const seen=({locked,requests,...i})=>({...i,cartons_expected:units(i),cartons_in_erbil:units(i)});  // the page is not told that goods are on the road
  const facts=d=>({goods_dates:[...d.goods_dates].sort(),declared_cartons:d.cartons||null,declared_weight_kg:d.weight_kg||null,declared_cbm:d.cbm||null,notes:d.notes||null,
    arrived_at:d.arrived_on+'T09:00:00.000Z',shipped_at:d.shipped_on?d.shipped_on+'T09:00:00.000Z':null});
  const out=l=>{
    const mine=of(l.id), sum=k=>round(mine.reduce((s,i)=>s+Number(i[k]||0),0)), boxes=sum('boxes');
    return {...l,lines:mine.length,customers:new Set(mine.map(i=>i.gc_code||i.customer_label)).size,boxes,pieces:sum('pieces'),weight_kg:sum('weight_kg'),cbm:sum('cbm'),amount_usd:sum('amount_usd'),
      arrived_lines:mine.filter(i=>i.erbil_arrived_at).length,delivered_lines:0,paid_lines:0,cartons_expected:boxes,cartons_in_erbil:boxes,cartons_missing:0,
      carton_lines_complete:mine.length,carton_lines_unknown:0,receipt_status:mine.length?'complete':'pending'};
  };
  const json={
    erbil_register_load(d){
      if(loads.has(d.id))return[200,{ok:true,load:out(loads.get(d.id)),already:true}];
      const used=known().find(l=>l.load_code===d.load_code);
      if(used)return no(409,'This load number is already used.','load_exists',{load:{id:used.id,load_code:used.load_code,status:used.status,origin:used.origin,mode:used.mode}});
      loads.set(d.id,{id:d.id,load_code:d.load_code||'2028',status:'arrived',origin:d.origin,mode:d.mode,billing_unit:d.mode==='sea'?'cbm':'kg',carrier_name:'DARGUL',carrier_rates:{},fx_iqd_per_usd:1680,
        opened_at:NOW.toISOString(),closed_at:null,registered_in_erbil:true,...facts(d)});
      return[200,{ok:true,load:out(loads.get(d.id))}];
    },
    update_load(d){
      Object.assign(loads.get(d.id),facts(d),d.load_code?{load_code:d.load_code}:{});
      return[200,{ok:true,load:out(loads.get(d.id))}];
    },
    erbil_delete_load(d){loads.delete(d.id);gone.add(d.id);return[200,{ok:true,deleted:d.id}];},
    erbil_check_labels(d){
      assert.ok(d.codes.length>0&&d.codes.length<=300,'1 to 300 labels in one question');
      return[200,{ok:true,taken:taken(d.codes),owners:d.codes.filter(c=>announced.has(c)).map(code=>({code,gc_code:announced.get(code)}))}];
    },
    delete_item(d){lines.splice(lines.findIndex(l=>l.id===d.id),1);return[200,{ok:true,deleted:d.id}];},
  };
  function goods(d){
    if(d.item_type==='SHINE')d={...d,item_type:'SHEIN'};
    const load=loads.get(d.load_id)||known().find(l=>l.id===d.load_id), who=d.gc_code?people[d.gc_code]:null, byCbm=load.billing_unit==='cbm';
    if(d.gc_code&&!who)return no(404,'Customer '+d.gc_code+' was not found');
    const kg=d.weight_kg?Number(d.weight_kg):null, cbm=d.cbm?Number(d.cbm):null, qty=byCbm?cbm:kg;
    let line=of(load.id).find(l=>(l.gc_code||l.customer_label)===(who?.gc_code||d.customer_label)&&l.item_type===d.item_type);
    const again=lines.find(l=>l.requests?.includes(d.request));
    const amount=l=>round((byCbm?l.cbm:l.weight_kg||0)*(l.rate_usd_per_kg||0));
    const labels=d.labels?JSON.parse(d.labels):[], used=taken(labels.map(x=>x.code));
    assert.ok(labels.length<=Number(d.pieces||0),'a label is one of the pieces');
    if(!again&&used.length)return no(409,'These parcels are already registered.','labels_taken',{taken:used});
    const strange=used.length?[]:labels.filter(x=>announced.has(x.code)&&![who?.gc_code,x.owner].includes(announced.get(x.code)));
    if(strange.length)return no(409,'This parcel was registered in advance for another customer.','labels_announced',{owners:strange.map(x=>({code:x.code,gc_code:announced.get(x.code)}))});
    if(again)line=again;
    else if(line&&d.add_to!==line.id)return no(409,'This customer already has goods of this type on the load.','line_exists',{line:{...line,measured:(byCbm?line.cbm:line.weight_kg)!=null,locked:line.locked||null}});
    else if(line){
      if(line.locked)return line.locked==='out'?no(409,'These goods are already out for delivery.','goods_out'):no(409,'These goods were already delivered.','already_delivered');
      if((qty!==null)!==((byCbm?line.cbm:line.weight_kg)!=null))return no(409,'A weighed line takes a weighed addition, and a line without a weight takes none.','register_weight');
      line.boxes+=Number(d.boxes||0);line.pieces+=Number(d.pieces||0);
      if(kg)line.weight_kg=round((line.weight_kg||0)+kg);if(cbm)line.cbm=round((line.cbm||0)+cbm);
      line.requests.push(d.request);line.amount_usd=amount(line);
    }else{
      const rate=d.rate_usd_per_kg?Number(d.rate_usd_per_kg):who?.rates.find(r=>r.origin===load.origin&&r.mode===load.mode&&r.item_type===d.item_type)?.sell_usd_per_kg??list[d.item_type]??null;
      line={id:'7a1f0000-0000-4000-8033-0000000000'+String(lines.length+10),load_id:load.id,directory_customer_id:who?.id||null,gc_code:who?.gc_code||null,customer_label:who?.name||d.customer_label,item_type:d.item_type,
        boxes:Number(d.boxes||0),pieces:Number(d.pieces||0),weight_kg:kg,cbm,billing_unit:load.billing_unit,rate_usd_per_kg:rate,dubai_received_dates:d.dates?d.dates.split(','):[],dubai_photo_count:0,erbil_photo_count:d.photos,
        erbil_arrived_at:qty===null?null:load.arrived_at,delivered_at:null,payment_status:'unpaid',registered_in_erbil:true,created_at:new Date(NOW.getTime()+lines.length*1000).toISOString(),requests:[d.request]};
      line.amount_usd=amount(line);lines.push(line);
    }
    labels.forEach(x=>parcels.set(x.code,{line:line.id,request:d.request}));
    const n=labels.length?Number(d.boxes||0):Math.max(1,Number(d.boxes||0));
    return[200,{ok:true,item:{...line},load:out(load),...(again?{already:true}:{}),sticker_set:{gc_code:line.gc_code,name:line.customer_label,item_type:line.item_type,load_code:load.load_code,origin:load.origin,mode:load.mode,
      stickers:Array.from({length:n},(_,i)=>({code:(line.gc_code||'GCN')+'-'+d.request.slice(0,8).toUpperCase()+'-C00'+(i+1),carton:i+1,total:n,created_at:NOW.toISOString(),erbil_scanned_at:load.arrived_at}))},
      customer:who?{id:who.id,gc_code:who.gc_code,name:who.name,whatsapp_phone:who.whatsapp_phone,has_account:who.has_account}:null,
      notification:{linked:!!who?.has_account,queued:!!who?.has_account},whatsapp_text:'Globall Cloud | '+(line.gc_code||line.customer_label)}];
  }
  const field=(form,name)=>form.match(new RegExp('name="'+name+'"\\r\\n\\r\\n([^\\r]*)'))?.[1]??null;
  async function answer(route){
    const req=route.request(), url=new URL(req.url()), view=url.searchParams.get('view'), reply=(status,body)=>route.fulfill({status,json:body,headers:{'access-control-allow-origin':'*'}});
    if(req.method()==='OPTIONS')return route.fallback();
    if(db.offline)return route.abort();
    if(req.method()==='POST'){
      let act, d;
      if(req.headers()['content-type'].startsWith('multipart/')){
        const form=req.postDataBuffer().toString('utf8');
        d=Object.fromEntries(['load_id','request','gc_code','customer_label','item_type','boxes','pieces','weight_kg','cbm','rate_usd_per_kg','dates','add_to','labels'].map(k=>[k,field(form,k)]).filter(([,v])=>v!==null));
        d.photos=(form.match(/name="photos"/g)||[]).length;act=field(form,'action');
        posts.push({action:act,...d});
      }else{const p=req.postDataJSON();act=p.action;d=p.data;posts.push({action:act,...d});}
      if(!posts.at(-1).action)throw new Error('No action');
      if(hold)await hold;
      const n=next;next=null;
      if(n?.status)return reply(n.status,{error:n.error||'Internal server error'});
      const [status,body]=act==='erbil_register_line'?goods(d):(json[act]||(()=>[200,{ok:true}]))(d);
      return n?.lost?route.abort():reply(status,body);
    }
    if(view==='customer'){
      const code='GC-'+url.searchParams.get('code').replace(/\D/g,'');
      assert.equal(url.searchParams.get('intake'),null);  // the price of the customer is wanted here
      return reply(200,{ok:true,customer:people[code]||null});
    }
    if(view==='load'&&(loads.has(url.searchParams.get('id'))||gone.has(url.searchParams.get('id')))){
      const l=loads.get(url.searchParams.get('id'));reads++;
      if(!l)return reply(404,{error:'Load not found'});
      const o=out(l);
      return reply(200,{ok:true,can,load:o,items:of(l.id).map(seen),
        summary:{types:[],total:{lines:o.lines,customers:o.customers,boxes:o.boxes,pieces:o.pieces,weight_kg:o.weight_kg,cbm:o.cbm,unweighed:of(l.id).filter(i=>!i.erbil_arrived_at).length,amount_usd:o.amount_usd,amount_iqd:o.amount_usd*1680,carrier_cost_usd:0,profit_usd:0,profit_iqd:0,unpriced:0,missing_carrier_rates:0}}});
    }
    const body=cargoLoadsMock(url,req);
    if(body.can)body.can=can;
    if(!view||view==='loads')body.loads=[...body.loads,...[...loads.values()].map(out)];
    if(view==='load'){reads++;body.items=[...body.items,...of(url.searchParams.get('id')).map(seen)];}
    return reply(200,body);
  }
  const db={offline:false,answer,posts,loads,lines,parcels,announced,can,reads:()=>reads,failNext:(status,error)=>{next={status,error}},loseNext:()=>{next={lost:true}},holdOn:x=>{hold=x},
    line:(load,gc,type,more)=>{const w=people[gc];lines.push({id:'7a1f0000-0000-4000-8033-0000000000'+String(lines.length+10),load_id:load,directory_customer_id:w.id,gc_code:gc,customer_label:w.name,item_type:type,boxes:2,pieces:0,weight_kg:null,cbm:null,
      billing_unit:'kg',rate_usd_per_kg:1.5,amount_usd:0,dubai_received_dates:[],erbil_arrived_at:null,delivered_at:null,payment_status:'unpaid',registered_in_erbil:true,created_at:NOW.toISOString(),requests:[],...more});},
    add:l=>loads.set(l.id,{status:'arrived',origin:'dubai',mode:'land',billing_unit:'kg',carrier_name:'DARGUL',carrier_rates:{},fx_iqd_per_usd:1680,opened_at:NOW.toISOString(),closed_at:null,shipped_at:null,
      arrived_at:'2026-12-25T09:00:00.000Z',registered_in_erbil:true,goods_dates:['2026-12-17','2026-12-18','2026-12-19'],declared_cartons:40,declared_weight_kg:1250,declared_cbm:null,notes:null,...l})};
  return db;
}
export async function openDock(browser,{role='super_admin',width=390,tab='loads-erbil',timezoneId,setup}={}){
  const db=server(role);setup?.(db);
  const t=await staffPage(browser,{tab,width,timezoneId,overrides:{},beforeNavigate:async p=>{
    await p.clock.setFixedTime(NOW);
    await p.route('**/functions/v1/cargo-loads**',db.answer);
  }});
  const p=t.page;
  p.setDefaultTimeout(10000);
  await p.locator('.gl-table,.gcs-empty').first().waitFor();
  await p.evaluate(()=>{window.opened=[];window.open=u=>{window.opened.push(u)};navigator.share=undefined;navigator.canShare=undefined;});
  return {...t,p,db,form:p.locator('[data-er-load]'),goods:p.locator('[data-er-goods]:not([aria-busy])')};
}
export const X='7a1f0000-0000-4000-8000-0000000000e1';
export const focused=(p,css)=>p.waitForFunction(c=>document.activeElement?.matches(c),css);
// A hand scanner that sends no Enter. The device does not wait for the page between two keys, as page.keyboard.type does.
export const handScan=(page,code)=>page.evaluate(code=>{
  for(const key of code)document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key,code:(/\d/.test(key)?'Digit':'Key')+key,bubbles:true,cancelable:true}));
},code);
export const action=(posts,name)=>posts.filter(x=>x.action===name);
