// Synthetic sessions and fixtures only. Every live API request is intercepted.
import assert from 'node:assert/strict';
import {launchStaffBrowser,setSiteLanguage,staffPage,onlySiteGet} from './harness/staff-page.mjs';
import {customerPayload,seedSession,installMocks,staffProfile,cargoLoadsMock} from './harness/mock-supabase.mjs';

const browser=await launchStaffBrowser();
const baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8788').origin;
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const at='2026-12-18T09:34:50Z', first=id(61), next=id(63);
const versions=['a','b','c','d','e','f'].map(v=>v.repeat(64));
const customer={name:'Example',gc:'GC-340',lines:2,goods:'SHEIN, IHERB',expected:1,scanned:1,
  assigned:false,available:true,ready:true,pieces:7,at};
const writes=[],reads=[];
let assigned=false,fail=false;
const orders=new Map();
function fixture(action,d,staff){
  if(action==='erbil_request'){
    writes.push(d);
    if(fail){fail=false;return {ok:false}}
    const items=[d.item];
    if(d.value.combine)items.push(first);
    for (const item of items) orders.set(item,{...d.value,at,combined:d.value.combine,source:staff?d.value.source:'portal'});
    return {ok:true,saved:d.key,items};
  }
  if(action==='erbil_choice'){
    reads.push(d);
    const current=orders.get(d.item)||null;
    return {ok:true,...customer,item:d.item,code:d.item===first?'53':'54',current,
      version:versions[writes.length%versions.length],assigned,history:current?[{at,source:current.source,mode:current.mode}]:[],
      next:d.item===first&&current?.mode==='hold'?{item:next,code:'54'}:null,
      held:d.item===next&&orders.get(first)?.mode==='hold'?[{code:'53',goods:'SHEIN, IHERB',lines:2}]:[]};
  }
  return {ok:true};
}
const mode=async(page,lang,width)=>{
  await page.setViewportSize({width,height:844});
  await setSiteLanguage(page, lang);
};
const photo=async(page,name,locator)=>{
  if(!process.env.GC_SHOTS)return;
  await (locator||page).screenshot({path:process.env.GC_SHOTS+'/'+name+'.png',animations:'disabled'});
};
const fits=async(page,panel)=>{
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  const overflowing=await panel.locator('button,fieldset,.gce-row,.gce-meta,.gce-current,.gce-modes label,.gce-check,.gce-tabs,.gce-search,form')
    .evaluateAll(list=>list.filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+3).map(el=>[el.className,el.scrollWidth,el.clientWidth]));
  assert.deepEqual(overflowing,[]);
};
async function portal(){
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,
    reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'Asia/Baghdad'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(8500);
  page.on('pageerror',e=>errors.push(e.message));
  const data=customerPayload();
  const line={...data.cargo_lines[2],id:first,stage:'erbil',gc_code:'GC-340',delivered_at:null,
    erbil_arrived_at:at,boxes:1,pieces:7,packed_parcels:7,packed_cartons:1,cartons:{in_erbil:1,labelled:1,expected:1,available:true}};
  data.cargo_lines=[line,{...line,id:id(62),item_type:'IHERB'},data.cargo_lines[1],data.cargo_lines[3]];
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':(_,req)=>{
    if(req.method()!=='POST')return data;
    const {action,data:d}=req.postDataJSON();
    return action.startsWith('erbil_')?fixture(action,d,false):data;
  }}});
  let imports=0;
  page.on('request',r=>{if(r.url().includes('/app/erbil-choices.js'))imports++});
  await page.goto('/#shipments');
  const ask=page.locator('#shipmentList [data-erbil-open]');
  await ask.first().waitFor();
  assert.equal(await ask.count(),1,'one decision per load and none for unreceived or completed goods');
  await page.locator('#shipmentList [data-load="load/'+line.load_id+'"] .load-open').click();
  const trigger=page.locator('#loadBody [data-onward]');
  await trigger.first().waitFor();
  assert.equal(await trigger.count(),1,'also on the page of the load, whatever it holds');
  assert.equal(imports,0);
  assert.equal(await page.locator('link[href*="erbil-choices.css"]').count(),0);
  const host=page.locator('.gce-entry [data-journey-body]:visible');
  const q=sel=>host.locator(sel);
  const field=name=>q('[name="'+name+'"]');
  const choose=async key=>q('input[value="'+key+'"]').check();
  const save=async()=>q('button[type=submit]').click();
  for(const [lang,width,label] of [['ckb',390,'هێشتنەوە'],['ar',320,'حفظ حتى'],['en',1180,'Hold for next shipment'],['en',320,'Hold for next shipment']]){
    await mode(page,lang,width);
    await trigger.click();
    await q('form').waitFor();
    assert.ok((await host.innerText()).includes(label));
    assert.equal(await host.getAttribute('dir'),lang==='en'?'ltr':'rtl');
    assert.equal(await q('input:checked').count(),0);
    await choose('forward');
    await field('city').selectOption('السليمانية');
    assert.ok((await field('city').locator('option:checked').innerText()).includes(({ckb:'سلێمانی',ar:'السليمانية',en:'Sulaymaniyah'})[lang]));
    await field('city').selectOption('other');
    await field('other').fill('Sample town');
    await fits(page,host);
    await photo(page,'customer-'+lang+width,page.locator('.gce-entry'));
    assert.equal(await field('source').count(),0);
    await trigger.click();
  }
  assert.equal(imports,1);
  assert.equal(await page.locator('link[href*="erbil-choices.css"]').count(),1);
  await mode(page,'ckb',390);
  await trigger.click();
  await choose('hold');
  assert.ok(!await field('phone').isVisible());
  await save();
  await q('[data-choice-next]').waitFor();
  assert.equal(await trigger.getAttribute('data-choice'),'hold');
  assert.deepEqual(writes[0].value,{mode:'hold',version:versions[0],customer_pays:false,confirmed:true,combine:false});
  await photo(page,'hold-ckb',page.locator('.gce-entry'));
  await q('[data-choice-next]').click();
  await choose('forward');
  assert.equal(await field('combine').isChecked(),false);
  await field('combine').check();
  await field('city').selectOption('دهوك');
  await field('address').fill('Synthetic Road 21');
  await field('recipient').fill('Example <img src=x>');
  await field('phone').fill('1234');
  await save();
  assert.equal(await field('phone').getAttribute('aria-invalid'),'true');
  await field('phone').fill('٠٧٥٠ ۰۰۰ ۰۰۰۱');
  await save();
  assert.equal(await field('pays').getAttribute('aria-invalid'),'true');
  assert.equal(writes.length,1);
  await field('pays').check();
  fail=true;
  await save();
  await q('[role=alert]:visible').waitFor();
  await save();
  await q('[data-state=forward]').waitFor();
  assert.equal(writes.at(-1).key,writes.at(-2).key,'network retry uses the same key');
  assert.equal(writes.at(-1).item,next);
  assert.equal(writes.at(-1).value.phone,'+9647500000001');
  assert.equal(writes.at(-1).value.customer_pays,true);
  assert.equal(writes.at(-1).value.combine,true);
  assert.equal(await q('img').count(),0);
  assert.equal(await trigger.getAttribute('data-choice'),'forward');
  assert.ok(await page.evaluate(()=>!JSON.stringify([localStorage,sessionStorage,location.href]).includes('Synthetic Road')));
  await q('[data-choice-return]').click();
  await q('[data-choice-return]').waitFor({state:'detached'});
  await q('[data-choice-edit]').click();
  await choose('pickup');
  await save();
  await q('[data-state=pickup]').waitFor();
  assert.ok(!Object.hasOwn(writes.at(-1).value,'address'));
  assert.ok(!Object.hasOwn(writes.at(-1).value,'phone'));
  await trigger.click();
  assigned=true;
  await trigger.click();
  await q('.gce-alert').waitFor();
  assert.equal(await q('form,[data-choice-edit]').count(),0);
  assert.deepEqual(errors,[]);
  assigned=false;
  await context.close();
  console.log('Customer portal passed for three languages, holds, combining, costs, numerals, retry and route lock.');
}

function board(url,req){
  if(req.method()==='GET'&&url.search==='?erbil_attention=1')return {ok:true,review:3};
  if (req.method()!=='POST')return {ok:true};
  const {action,data:d}=req.postDataJSON();
  if(action!=='erbil_board')return fixture(action,d,true);
  const row={item_id:first,customer_label:'Example <img src=x>',gc_code:'GC-340',goods:'SHEIN, IHERB',
    lines:2,load_code:'53',scanned:1,expected:1,present_at:at,created_at:at,ready:true,mode:'hold',next_arrived:true,source:'portal'};
  const all=[row,{...row,load_code:'54',item_id:next,mode:'forward',city:'دهوك',next_arrived:false,source:'whatsapp'},
    {...row,load_code:'55',item_id:id(70),mode:'waiting',source:null,ready:false,next_arrived:false,assigned:false},
    {...row,load_code:'56',item_id:id(71),mode:'pickup',source:'phone',next_arrived:false}];
  all.forEach((a,i)=>Object.assign(a,{age_days:[17,7,4,1][i],attention:['new_load','unsent','unfinished',null][i]}));
  const scoped=all.filter(r=>(d.tab==='all'||r.mode===d.tab||(d.tab==='next'&&r.next_arrived)
    ||(d.tab==='review'&&r.attention)||(d.tab==='unsent'&&r.attention==='unsent'))
    && (!d.city||r.city===d.city) && (!d.find||[r.city,r.gc_code].includes(d.find)));
  const rows=scoped.filter(a=>a.age_days>=(d.days||0));
  const ages=Object.fromEntries([0,3,7,14].map(x=>[x,scoped.filter(a=>a.age_days>=x).length]));
  return {ok:true,rows,tab:d.tab,skip:d.skip,ages,days:d.days,counts:{all:4,hold:1,forward:1,pickup:1,next:1,waiting:1,review:3,unsent:1},
    total:rows.length,cities:['دهوك','السليمانية']};
}
async function staff(){
  orders.clear();
  orders.set(first,{mode:'hold',at,source:'portal'});
  const {page:p,context,errors}=await staffPage(browser,{tab:'loads-erbil',width:390,overrides:{
    'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'warehouse_erbil',branch:'hawler'}},
    'fn:business-controls':board,
  }});
  p.setDefaultTimeout(8500);
  const open=p.locator('[data-tool=erbil-requests]');
  await open.first().click();
  const host=p.locator('dialog[open][data-work=erbil-requests]');
  const q=s=>host.locator(s);
  const tab=name=>q('[data-gce-tab="'+name+'"]');
  const field=name=>q('[name="'+name+'"]');
  const wait=async()=>q('.gb-body:not([aria-busy]) [data-work-refresh]').waitFor();
  await wait();
  assert.equal(await q('.gce-row').count(),4);
  assert.equal(await q('img').count(),0);
  for(const [lang,width,label] of [['ckb',390,'باری نوێ'],['ar',320,'شحنة جديدة'],['en',1100,'New load arrived'],['en',320,'New load arrived']]){
    const theme=lang==='ar'||width>900?'light':'dark';
    if(await p.locator('html').getAttribute('data-gc-theme')!==theme){
      await host.locator('[data-gb-close]').click();
      await p.locator('#wsOptionsButton').click();
      await p.locator('button[data-staff-theme]').first().click();
      await open.first().click();
      await wait();
    }
    await mode(p,lang,width);
    await wait();
    assert.ok((await tab('next').innerText()).includes(label));
    assert.ok((await open.first().textContent()).includes('(3)'),'follow-up count retained after switching language');
    assert.equal(await p.locator('html').getAttribute('data-gc-theme'),theme);
    assert.equal(await host.getAttribute('dir'),lang==='en'?'ltr':'rtl');
    await fits(p,host);
    await photo(p,'board-'+lang+width);
    const contrasts=await q('.gce-row').first().evaluate(el=>{
      const lum=css=>getComputedStyle(css[0])[css[1]].match(/[0-9.]+/g).slice(0,3).map(s=>Number(s)/255)
        .map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((a,b,i)=>a+b*[0.2126,0.7152,0.0722][i],0);
      const bg=lum([el,'backgroundColor']);
      return [...el.querySelectorAll('strong,small')].map(e=>{
        const text=lum([e,'color']);
        return (Math.max(bg,text)+0.05)/(Math.min(bg,text)+0.05);
      });
    });
    assert.ok(contrasts.every(r=>r>=4.5),'readable order details on light and dark surfaces');
  }
  await mode(p,'en',390);
  for(const [days,count] of [[3,3],[7,2],[14,1],[0,4]]){
    await q('[data-gce-days="'+days+'"]').click();await wait();
    await q('[data-gce-days="'+days+'"][aria-pressed=true]').waitFor();
    assert.equal(await q('.gce-row').count(),count);
  }
  await tab('review').click();await wait();assert.equal(await q('.gce-row').count(),3);
  await tab('unsent').click();await wait();assert.equal(await q('.gce-row').count(),1);
  await tab('all').click();await wait();
  await q('.gce-more-filters summary').click();
  await field('city').selectOption('دهوك');
  await wait();
  await q('[data-state=forward]').waitFor();
  assert.equal(await q('.gce-row').count(),1);
  assert.ok((await q('.gce-row').innerText()).includes('Duhok'));
  await tab('next').click();await wait();
  assert.equal(await q('.gce-row').count(),1);
  await q('[data-gce-open]').click();await wait();
  await q('[data-choice-next]').click();
  await q('[name=mode][value=forward]').check();
  await field('city').selectOption('other');
  await field('other').fill('Other town');
  await field('address').fill('Synthetic district 1');
  await field('recipient').fill('Fixture person');
  await field('phone').fill('00964 751 000 0000');
  await field('source').selectOption('whatsapp');
  await field('pays').check();
  const submit=q('button[type=submit]');
  const count=writes.length;
  await submit.click();
  assert.equal(writes.length,count);
  assert.equal(await field('confirmed').getAttribute('aria-invalid'),'true');
  await field('confirmed').check();
  await mode(p,'ar',390);
  assert.equal(await q('[name=mode]:checked').getAttribute('value'),'forward');
  assert.equal(await field('other').inputValue(),'Other town');
  await mode(p,'en',390);
  await fits(p,host);
  await submit.click();
  await q('.gce-saved').waitFor();
  assert.equal(writes.at(-1).value.source,'whatsapp');
  assert.equal(writes.at(-1).value.combine,false);
  assert.equal(writes.at(-1).value.city,'Other town');
  assert.equal(writes.at(-1).value.phone,'+9647510000000');
  assert.ok((await host.innerText()).includes('Other town'));
  await q('[data-gce-back]').click();await wait();
  assert.ok(!(await host.innerText()).includes('Synthetic district'));
  await tab('all').click();await wait();
  await q('.gce-more-filters summary').click();
  await field('find').fill('Duhok');
  await q('[data-gce-filter] [type=submit]').click();await wait();
  assert.equal(await q('.gce-row').count(),1);
  await q('[data-gce-open]').click();
  await q('[data-choice-edit]').click();
  await field('source').selectOption('office');
  await q('[name=mode][value=hold]').check();
  await field('confirmed').check();
  await submit.click();await q('[data-state=hold]').waitFor();
  assert.ok(!Object.hasOwn(writes.at(-1).value,'address') && writes.at(-1).value.source==='office');
  await p.evaluate(()=>{window.gcStaffIdentity=null;window.dispatchEvent(new Event('gc:staff-verified'))});
  await host.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Erbil staff board passed for city, source, confirmation, handoff, locale and identity changes.');
}

async function delivery(){
  orders.clear();
  const forward=id(91),pickup=id(92),hold=id(93),ticket=id(405);
  const line={id:forward,load_id:id(51),load_code:'53',gc_code:'GC-340',boxes:1,item_type:'SHEIN',
    load_status:'arrived',erbil_arrived_at:at,erbil_choice:{request:ticket,mode:'forward',city:'دهوك',ready:true,assigned:false}};
  orders.set(forward,{mode:'forward',at,source:'portal',request:ticket,address:'Private Street 19',
    recipient:'Example customer',city:'دهوك',phone:'+9647510000000'});
  const posted=[];
  const cargo=(url,req)=>{
    if(req.method()==='POST' && (req.headers()['content-type']||'').includes('multipart/form-data')){
      posted.push(req.postDataBuffer().toString('latin1'));
      return {ok:true,delivered:1,whatsapp_text:'fixture'};
    }
    if(url.searchParams.get('view')!=='delivery')return cargoLoadsMock(url,req);
    return {ok:true,customer:{gc_code:'GC-340',name:'Example'},customer_key:id(71),
      ready:[line,{...line,id:pickup,item_type:'IHERB',load_id:id(52),load_code:'52',erbil_choice:{
        request:id(406),mode:'pickup',ready:true,assigned:false}}],
      waiting:[{...line,id:hold,item_type:'OTHER',load_id:id(53),load_code:'55',erbil_choice:{request:id(407),mode:'hold'}}],
      scanned:url.searchParams.has('tracking')?{item_id:hold,kind:'carrier'}:null};
  };
  const {page:p,context,errors}=await staffPage(browser,{tab:'loads-erbil',width:390,
    overrides:{'fn:cargo-loads':cargo,'fn:business-controls':board}});
  p.setDefaultTimeout(9000);
  await p.locator('[data-eb="arrived"]').waitFor();
  await mode(p,'en',390);
  await p.waitForFunction(()=>window.gcCargoKit?.state.can?.erbil);
  await p.evaluate(()=>window.gcCargoOps.delivery());
  const box=p.locator('[data-del]'),q=s=>box.locator(s);
  await q('#gcoDelCode').fill('JTE30000000001');
  await q('[data-find] [type=submit]').click();
  await q('[data-line]').first().waitFor();
  assert.equal(await q('[data-line]:checked').count(),0,'held label cannot select other ready goods');
  assert.equal(await q('[data-line="'+hold+'"]').count(),0);
  assert.ok((await box.innerText()).includes('On hold'));
  assert.ok(!(await box.innerText()).includes('Private Street'));
  await q('[data-line="'+pickup+'"]').check();
  assert.equal(await q('#gcoDriver').isVisible(),false);
  await q('[data-line="'+forward+'"]').click();
  assert.equal(await q('[data-line]:checked').count(),1,'two requests cannot be handed over together');
  await q('[data-line="'+pickup+'"]').uncheck();
  await q('[data-line="'+forward+'"]').check();
  assert.ok(await q('#gcoDriver').isVisible());
  await photo(p,'handover-390');
  await q('[data-gco-order="'+forward+'"]').click();
  const detail=p.locator('dialog[open][data-work="erbil-requests"]');
  await detail.locator('[data-gce-handover]').waitFor();
  assert.ok((await detail.innerText()).includes('Private Street'));
  await detail.locator('[data-gce-handover]').click();
  await detail.waitFor({state:'detached'});
  await q('[data-line="'+forward+'"]:checked').waitFor();
  assert.equal(await q('[data-line]:checked').count(),1);
  const image=await p.screenshot({type:'jpeg',quality:60});
  await q('#gcoDelPh').setInputFiles({name:'fixture.jpg',mimeType:'image/jpeg',buffer:image});
  await q('[data-rm]').first().waitFor();
  await q('[data-go]').click();
  assert.equal(posted.length,0,'receiver required');
  await q('#gcoReceiver').fill('Example recipient');
  await q('[data-go]').click();
  assert.equal(posted.length,0,'carrier required');
  await q('#gcoDriver').fill('Fixture carrier');
  await q('[data-go]').click();
  await q('[data-next]').waitFor();
  assert.equal(posted.length,1);
  assert.ok(posted[0].includes(JSON.stringify({[forward]:ticket})));
  assert.ok(!posted[0].includes(pickup)&&!posted[0].includes(hold));
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Handover passed for held scans, exact instructions, mixed requests, staff details and proof.');
}

try {
  await portal();
  await staff();
  await delivery();
} finally {await browser.close()}
