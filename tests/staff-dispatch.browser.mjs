import assert from 'node:assert/strict';
import {launchStaffBrowser,setSiteLanguage,staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser(),id=i=>'11111111-2222-4333-8444-55555555555'+i;
const ready=[
 {kind:'shipment',id:id(1),gc_code:'GC-240',reference:'TEST-240',boxes:5},
 {kind:'cargo',id:id(2),gc_code:'GC-340',reference:'TEST-340',boxes:3,goods:'<b>ITEM</b>'},
 {kind:'cargo',id:id(4),gc_code:'GC-338',reference:'TEST-338',boxes:1,instruction:id(5),destination:'دهوك'}];
const now=new Date().toISOString(),today=new Date(Date.now()+10800000).toISOString().slice(0,10);
const writes=[],rows=[],costs=[];
let position=null,route;
const service=boss=>(_,req)=>{
 if(req.method()==='GET')return {ok:true};
 const {action,data:d}=req.postDataJSON();
 if(action==='trips'){
  const meta={driver:'Example driver',day:today,route:route?.route,id:route?.id,costs:boss?costs:null,position};
  return {ok:true,tab:d.tab||'active',page:0,boss,drivers:boss?[{id:id(3),name:'Example driver'}]:[],today,meta,
    rows:d.tab==='detail'?rows:d.tab==='plan'?ready:d.tab==='times'?[{origin:'dubai',mode:'air',arrived:2,total:3,in_transit:1,days:2.5,invalid:0}]:
    route?[route]:[]};
 }
 if(action==='trip_plan'){
   writes.push(d);route={day:d.day,id:d.key,route:d.route,driver:'Example driver',total:d.stops.length,pending:d.stops.length};
   rows.push(...d.stops.map((x,i)=>({...x,id:id(6+i),gc_code:x.code,position:i+1,status:'assigned',events:[],revision:0,eligible:true,
     ...(x.instruction?{forward:{recipient:'Example recipient',phone:'+9647510000000',address:'Example Street <img>',city:x.destination,customer_pays:true}}:{})})));
   return {ok:true,saved:d.key};
 }
 if(action==='trip_event'){
   writes.push(d);
   if(d.kind==='position')position={lat:d.lat,lng:d.lng,at:d.at,accuracy:d.accuracy};
   else if(d.kind==='cost')costs.push({...d,approved:null});
   else {
     const s=rows.find(x=>x.id===d.stop);
     s.events.unshift({id:d.key,kind:d.kind,receiver:d.receiver,reason:d.reason,photo:!!d.photo,signature:!!d.signature,at:now});
     s.revision++;s.status=d.kind;
   }
   return {ok:true,saved:d.key};
 }
 if(action==='trip_proof')return {ok:true,image:'data:image/jpeg;base64,'+writes.find(x=>x.key===d.event)[d.file]};
 return {ok:true};
};
async function check(role,tab){
 const boss=role==='admin';
 const {context,page:p,errors}=await staffPage(browser,{tab,width:390,overrides:{
  'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role}},'fn:business-controls':service(boss)
 },beforeNavigate:page=>page.addInitScript(()=>{
   window.locations=0;
   Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok){window.locations++;ok({timestamp:Date.now(),coords:{latitude:36.1234,longitude:44.4321,accuracy:10}})}}});
 })});
 p.setDefaultTimeout(9500);
 const trigger=p.locator('[data-tool="dispatch"]');
 if(role==='finance'){assert.equal(await trigger.count(),0);await context.close();return}
 if(tab==='overview') await p.locator('[data-ws-space=tools]').click();
 await trigger.first().click();
 const dlg=p.locator('dialog[data-work="dispatch"][open]'),q=s=>dlg.locator(s);
 const wait=()=>q('.gb-body:not([aria-busy]) [data-work-refresh]').waitFor();
 const go=async s=>{await q(s).first().click();await wait()};
 const post=async s=>{
   const old=await q(s).elementHandle();
   await q(s+' button[type=submit]').click();await p.waitForFunction(el=>!el.isConnected,old,{timeout:6500});await wait();
 };
 const fill=(name,val)=>q('[name="'+name+'"]').first().fill(val);
 const mode=async(l,width)=>{
   await p.setViewportSize({width,height:812});
   await setSiteLanguage(p, l);
   assert.equal(await dlg.getAttribute('dir'),l==='en'?'ltr':'rtl');
   const wide=await q('.gb-body,.gb-sheet,.gb-form,.gb-tools,.gb-grid,button').evaluateAll(list=>list.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+3).map(x=>[x.className,x.scrollWidth,x.clientWidth]));
   assert.deepEqual(wide,[],l+role);
 };
 await wait();await mode('ckb',320);await mode('ar',390);await mode('en',1180);
 if(boss){
   await go('[data-tab="times"]');assert.match(await dlg.innerText(),/2.5/);
   await go('[data-tab="plan"]');await mode('ckb',320);
   await go('[data-add="0"]');await go('[data-add="1"]');await go('[data-up="1"]');
   await q('[data-dest="0"]').fill('Area A');await q('[data-dest="1"]').fill('Area B');
   await go('[data-add="2"]');
   assert.equal(await q('[data-dest="2"]').count(),0,'requested city cannot be changed by the planner');
   assert.ok((await dlg.innerText()).includes('دهۆک'));
   assert.ok(!(await dlg.innerText()).includes('Example Street'));
   await q('form[data-plan] [name="driver"]').selectOption(id(3));await fill('route','Test route');
   await mode('ar',390);await post('form[data-plan]');
   assert.equal(writes[0].stops[0].id,id(2));assert.equal(writes[0].stops[0].destination,'Area A');
   assert.equal(writes[0].stops[2].destination,'دهوك');
   assert.equal(writes[0].stops[2].instruction,id(5));
   await mode('en',320);await go('summary');await fill('description','Fuel');await fill('amount','12500');await fill('evidence','TEST-8300');
   await post('form[data-cost]');assert.equal(writes.at(-1).kind,'cost');await go('summary');assert.match(await dlg.innerText(),/Awaiting approval/);
   await go('[data-stop]');assert.equal(await q('[data-action=out]').count(),0);
   assert.equal(await q('[data-action=cancelled]').count(),1);
   const priorWrites=writes.length;
   await q('[data-gb-close]').click();
   await p.evaluate(args=>window.GCTools.open('dispatch',args),{tab:'detail',trip:route.id,workStop:id(8)});
   await q('[data-stops]').waitFor();
   assert.match(await dlg.innerText(),/Example Street/);
   await go('[data-stops]');await go('[data-work-refresh]');
   assert.doesNotMatch(await dlg.innerText(),/Example Street/);
   assert.equal(writes.length,priorWrites);
 }else{
   assert.equal(await q('[data-tab=plan]').count(),0);
   await go('[data-trip]');assert.equal(await q('form[data-cost]').count(),0);assert.equal(await q('form[data-gps]').count(),0);
   assert.ok(!(await dlg.innerText()).includes('Example Street'));
   await go('[data-stop="'+id(8)+'"]');
   await mode('en',320);
   assert.match(await dlg.innerText(),/Example Street <img>/);
   assert.match(await dlg.innerText(),/Duhok/);
   assert.match(await dlg.innerText(),/The customer pays/);
   assert.equal(await q('img').count(),0);
   await go('[data-stops]');
   await go('[data-stop]');await go('[data-action=out]');await post('form[data-event]');assert.equal(writes.at(-1).kind,'out');
   await go('[data-stops]');await mode('ckb',320);assert.equal(await p.evaluate(()=>window.locations),0);
   await post('form[data-gps]');assert.equal(await p.evaluate(()=>window.locations),1);assert.ok(writes.at(-1).share);
   await mode('ar',320);assert.ok((await q('a').getAttribute('href')).startsWith('https://www.openstreetmap.org/'));
   await go('[data-stop]');await go('[data-action=delayed]');await fill('reason','Traffic');await post('form[data-event]');
   assert.equal(writes.at(-1).revision,1);await go('[data-action=delivered]');
   await mode('ar',390);await fill('receiver','Example');
   const canvas=q('canvas');await canvas.scrollIntoViewIfNeeded();const box=await canvas.boundingBox();
   await p.mouse.move(box.x+10,box.y+23);await p.mouse.down();await p.mouse.move(box.x+101,box.y+46,{steps:8});await p.mouse.up();
   await mode('en',320);assert.equal(await q('[name="receiver"]').inputValue(),'Example');
   const samples=await canvas.evaluate(c=>[...c.getContext('2d').getImageData(0,0,c.width,c.height).data].filter(x=>x!==0).length);
   assert.ok(samples>0,'signature preserved on language switch');
   const bytes=await p.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
   await q('[type=file]').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
   const before=writes.length;await q('form[data-event] button[type=submit]').click();assert.equal(writes.length,before);
   assert.equal(rows[0].kind,'cargo');
   await fill('receipt_code','٠١٢٣٤٥٦٧');
   await q('[name=confirmed]').selectOption('yes');await post('form[data-event]');
   const w=writes.at(-1);
   assert.equal(w.receipt_code,'01234567');
   assert.equal(w.revision,2);assert.ok(w.confirmed);assert.match(w.photo,/^\/9j/);assert.match(w.signature,/^\/9j/);
   assert.notEqual(w.signature_key,w.key);assert.equal(await q('[data-action]').count(),0);
   await q('[data-file=signature]').click();await q('img[data-proof]').waitFor();await mode('ar',320);
   await go('[data-stops]');assert.equal(await q('form[data-gps]').count(),0);assert.equal(await p.evaluate(()=>window.locations),1);
 }
 assert.deepEqual(errors,[]);await context.close();
}
try{
 await check('admin','overview');await check('driver','loads-erbil');await check('finance','overview');
 console.log('✓ Mobile route planning and order, review-only cost, single location, delays, signed handover, roles and all three languages');
}finally{await browser.close()}
