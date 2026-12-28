// Signed-in customer shortcuts. All sessions, responses and saves are synthetic.
import assert from 'node:assert/strict';
import {launchStaffBrowser, onlySiteGet, setSiteLanguage} from './harness/staff-page.mjs';
import {customerPayload, seedSession, installMocks} from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
const data = customerPayload();
const [china, origin, erbil, delivered] = data.cargo_lines;
const line = {...erbil, id:'main', boxes:1, pieces:7, cartons:{in_erbil:1,expected:1,available:true,labelled:1}};
const extra = {...line, id:'extra', item_type:'IHERB', boxes:3};
const previous = {...line, id:'another', load_id:'L51', load_code:'51', erbil_choice:'forward'};
const held = {...china, erbil_choice:'hold'};
const sampleAddress = 'Example Street 28';
const version = 'a'.repeat(64);
const orders = new Map([
  [previous.id,{mode:'forward',city:'السليمانية',address:sampleAddress,recipient:'Different recipient',phone:'+9647500000008'}],
  [held.id,{mode:'hold'}],
]);
const reads = [], writes = [], errors = [];
let invalid = false;
function respond(_, req) {
  if (req.method()!=='POST') return data;
  const {action,data:d} = req.postDataJSON();
  const row = data.cargo_lines.find(x=>x.id===d.item);
  if (action==='erbil_choice') {
    reads.push(d);
    if (!row || (invalid && d.item===previous.id)) return {ok:true,available:false};
    return {ok:true,item:d.item,code:row.load_code,available:true,version,ready:true,assigned:false,
      goods:'SHEIN, IHERB',lines:2,expected:4,scanned:4,current:orders.get(d.item)||null,
      held:[{code:held.load_code,goods:held.item_type,lines:1}]};
  }
  if (action==='erbil_request') {
    writes.push(d);
    const items = data.cargo_lines.filter(x=>x.load_id===row.load_id && x.stage==='erbil');
    for (const x of items) {
      x.erbil_choice=d.value.mode;
      orders.set(x.id,{...d.value,source:'portal',at:'2026-12-21T06:00:00Z'});
    }
    return {ok:true,saved:d.key,items:items.map(x=>x.id)};
  }
  return {ok:true};
}
try {
  const context = await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,
    reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'Asia/Baghdad'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page = await context.newPage();
  page.setDefaultTimeout(11000);
  page.on('pageerror',e=>errors.push(e.message));
  const q = sel=>page.locator(sel);
  const click = sel=>q(sel).click();
  const field = name=>q('[data-gce-form] [name="'+name+'"]');
  const turn = async name=>{
    await page.evaluate(tab=>{location.hash=tab;},name);
    await q('[data-view="'+name+'"]:visible').waitFor();
  };
  const openCard = async card=>{
    await click(card+' .load-open');
    await q('[data-view=load]:visible').waitFor();
  };
  const fit = async () => {
    const bad=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      '#whereStrip, #whereStrip button, .load-card, .load-card .btn, .load-lines, .gc-erbil, .gc-erbil button'
    )].filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+2).map(el=>[el.id||el.className,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(bad,[]);
  };
  const refreshed = async () => {
    const response=page.waitForResponse(r=>r.request().method()==='GET' && r.url().includes('/customer-self'));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await (await response).finished();
    const loads=new Set(data.cargo_lines.filter(x=>x.stage!=='delivered').map(x=>x.load_id));
    await page.waitForFunction(n=>document.getElementById('kpiShipments').textContent===n,String(loads.size+data.shipments.length));
  };
  const shot = async name=>{
    if (process.env.GC_SHOTS) await page.screenshot({path:process.env.GC_SHOTS+'/shortcuts-'+name+'.png',animations:'disabled'});
  };
  data.profile.phone='٠٧٥٠ ۰۰۰ ۰۰۰۱';
  data.shipments=[{...data.shipments[0],tracking_id:'GC-TEST-21',tracking_number:'JTE300001234567'}];
  const older = Array.from({length:15},(_,n)=>({...origin,id:'item'+n,load_id:'origin'+n,load_code:'D-'+(100+n)}));
  older[0].item_type=older[14].item_type='SKU'.repeat(30);
  data.cargo_lines=[...older,previous,line,extra,held,delivered];
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':respond}});
  await page.goto('/#overview');
  const home='#homeLoads .load-card';
  await q('#homeLoads [data-erbil-open=main]').waitFor();
  assert.equal(await q(home).count(),2);
  assert.equal(await q(home).first().getAttribute('data-load'),'load/L53','the load that needs an answer comes first');
  assert.equal(await q('[data-erbil-open]').count(),1,'one button for a load, not one for each product');
  assert.match(await q(home).first().innerText(),/SHEIN · IHERB/);
  assert.equal(await q('#shipmentList .load-card').count(),0);
  assert.equal(await q('link[href*="erbil-choices"]').count(),0);
  assert.equal(reads.length,0,'no live detail fetch from the home page');
  for (const [lang,width,ask,self] of [['en',1180,'How will you receive it? Choose','Use my name'],['ar',320,'كيف تستلمها؟ اختر','استخدم اسمي'],['ckb',390,'چۆنی وەردەگریت؟ هەڵیبژێرە','ناو و ژمارەی خۆم']]) {
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    await page.waitForFunction(text=>document.querySelector('#homeLoads [data-erbil-open=main]')?.textContent===text,ask);
    await fit();
    await shot(lang+'-home');
    await click('#homeLoads [data-erbil-open=main]');
    await q('#loadBody [data-gce-form]').waitFor();
    assert.equal(new URL(page.url()).hash,'#load/L53');
    assert.deepEqual(reads.at(-1),{item:'main'});
    await shot(lang+'-choice');
    await q('#loadBody [value=forward]').check();
    await q('[data-gce-self]').evaluate(el=>el.scrollIntoView({block:'center'}));
    await shot(lang+'-fields');
    assert.equal(await field('recipient').inputValue(),'');
    assert.equal(await field('address').inputValue(),'');
    assert.ok((await q('[data-gce-self]').textContent()).includes(self));
    assert.equal(await field('combine').isChecked(),false);
    assert.equal(await field('pays').isChecked(),false);
    await fit();
    if (lang!=='ckb') {
      await page.goBack();
      await q(home).first().waitFor();
      assert.equal(await q('[data-gce-form]').count(),0);
    }
  }
  assert.equal(reads.length,3,'no address is fetched in the background');
  console.log('Home shows one card per load, the one that needs an answer first, and opens a scoped form in three languages.');

  // The other load is re-authorized at the time of the tap. Never copy a
  // third party's contact, consent or decision to combine loads.
  let entered, release;
  const started=new Promise(resolve=>{entered=resolve});
  const resume=new Promise(resolve=>{release=resolve});
  const pauseAddress=async route=>{
    const req=route.request();
    if (req.method()==='POST' && req.postDataJSON()?.data?.item===previous.id) {
      entered();
      await resume;
    }
    await route.fallback();
  };
  const path='**/functions/v1/customer-self*';
  await page.route(path,pauseAddress);
  const returned=page.waitForResponse(r=>r.request().method()==='POST' && r.url().includes('/customer-self'));
  await click('[data-gce-reuse]');
  await started;
  await field('address').fill('Typed during lookup');
  release();
  await (await returned).finished();
  await page.unroute(path,pauseAddress);
  await page.waitForFunction(()=>!document.querySelector('[data-gce-reuse]').disabled);
  assert.equal(await field('address').inputValue(),'Typed during lookup');
  assert.equal(await field('city').inputValue(),'');
  await field('address').fill('');
  invalid=true;
  await click('[data-gce-reuse]');
  await q('[data-gce-message]:visible').waitFor();
  assert.equal(await field('address').inputValue(),'');
  assert.equal(await field('city').inputValue(),'');
  invalid=false;
  await field('recipient').fill('Original recipient');
  await field('phone').fill('07500000002');
  await field('pays').check();
  await click('[data-gce-reuse]');
  await page.waitForFunction(address=>document.querySelector('[name=address]')?.value===address,sampleAddress);
  assert.deepEqual(reads.at(-1),{item:previous.id});
  assert.equal(await field('city').inputValue(),'السليمانية');
  assert.equal(await field('recipient').inputValue(),'Original recipient');
  assert.equal(await field('phone').inputValue(),'07500000002');
  assert.equal(await field('pays').isChecked(),false);
  assert.equal(await field('combine').isChecked(),false);
  await field('pays').check();
  await click('[data-gce-self]');
  assert.equal(await field('recipient').inputValue(),data.profile.name);
  assert.equal(await field('phone').inputValue(),'+9647500000001');
  assert.equal(await field('pays').isChecked(),false);
  await click('[data-gce-self]');
  assert.equal(await field('recipient').inputValue(),'Original recipient');
  assert.equal(await field('phone').inputValue(),'07500000002');
  await click('[data-gce-self]');
  await field('address').fill(sampleAddress+' A');
  await click('#loadBody [data-gce-form] [type=submit]');
  assert.equal(await field('pays').getAttribute('aria-invalid'),'true');
  assert.equal(writes.length,0);
  await field('pays').check();
  await click('#loadBody [data-gce-form] [type=submit]');
  await q('#loadBody [data-state=forward]').waitFor();
  assert.equal(writes.length,1);
  assert.equal(writes[0].item,'main');
  assert.deepEqual(writes[0].value,{mode:'forward',version,confirmed:true,customer_pays:true,combine:false,
    city:'السليمانية',address:sampleAddress+' A',phone:'+9647500000001',recipient:data.profile.name});
  assert.equal(await q('#loadBody [data-onward] strong').textContent(),'داوای ناردن کراوە');
  await turn('overview');
  await q(home).first().waitFor();
  assert.equal(await q('#loadBody [data-state], #loadBody [data-gce-form]').count(),0,'the address leaves the page with the panel');
  assert.equal(await q('[data-erbil-open]').count(),0,'an answered load asks no more');
  assert.ok((await q('#homeLoads').innerText()).includes('داوای ناردن کراوە'));
  assert.ok(!await page.evaluate(address=>JSON.stringify([localStorage,sessionStorage,location.href,document.body.innerText]).includes(address),sampleAddress));
  console.log('Choosing an address is explicit, editable, scoped, and reversible for contact details. Fee consent stays manual.');

  await click('#allLoads');
  const cards='#shipmentList .load-card';
  const only=async key=>{
    await page.waitForFunction(key=>{
      const all=[...document.querySelectorAll('#shipmentList .load-card')].map(card=>card.dataset.load);
      return all.length===1 && all[0]===key;
    },key);
  };
  await click('[data-shipment-filter=erbil]');
  assert.equal(await q('[data-shipment-filter=erbil]').getAttribute('aria-pressed'),'true');
  assert.equal(await q('[data-shipment-filter=erbil] b').textContent(),'3','one count per load');
  assert.deepEqual((await q(cards).evaluateAll(all=>all.map(card=>card.dataset.load))).sort(),['load/L51','load/L53','load/LCN1']);
  await click('[data-shipment-filter=all]');
  assert.equal(await q(cards).count(),20,'18 loads, a shipment and a warehouse receipt');
  const search=q('#shipmentSearch');
  await search.fill('هێڵدراوەتەوە');
  await only('load/LCN1');
  await search.fill('D-114');
  await only('load/origin14');
  await fit();
  for (const term of ['۵۳','٥٣','بار 53','iHerb']) {
    await search.fill(term);
    await only('load/L53');
    const card=await q(cards).innerText();
    assert.match(card,/SHEIN · IHERB/,'a product match shows the whole load');
    assert.match(card.replace(/[\u2066-\u2069]/g,''),/4 کارتۆن/,'the cartons still to come');
  }
  await openCard(cards);
  await q('#loadBody [data-cargo-line]').first().waitFor();
  assert.deepEqual(await q('#loadBody [data-cargo-line]').evaluateAll(all=>all.map(row=>row.dataset.cargoLine)),['main','extra',delivered.id]);
  assert.equal(await q('#loadBody [data-onward]').count(),1,'one answer for the whole load');
  await page.goBack();
  await only('load/L53');
  await search.fill('cn SEA۱');
  await only('load/LCN1');
  await openCard(cards);
  assert.equal(await q('#loadBody [data-onward]').getAttribute('data-choice'),'hold');
  await fit();
  await page.goBack();
  await shot('ckb-search');
  await search.fill('missing');
  assert.equal(await q(cards).count(),0);
  for (const [lang,width,message] of [['ar',320,'لم نعثر'],['en',1180,'No matching'],['ckb',390,'هیچ بارێک']]) {
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    assert.ok((await q('#shipmentList').innerText()).includes(message));
    await fit();
  }
  await turn('overview');
  await click('.tabbar [href="#requests"]');
  await click('[data-request-mode="track"]');
  await q('#preNums').waitFor();
  await turn('shipments');
  assert.equal(await search.inputValue(),'');
  await search.fill('JTE ٣۰۰۰۰۱٢٣۴٥٦۷');
  await only('shipment/'+data.shipments[0].id);
  await search.fill('GC test ٢١');
  await only('shipment/'+data.shipments[0].id);
  await search.fill('D–١١٤');
  await only('load/origin14');
  await fit();
  await openCard(cards);
  await q('#loadBody [data-cargo-line=item14]').waitFor();
  await fit();
  console.log('Search handles mixed digits, alternate tracking numbers, held loads, totals and the way to a new tracking number.');

  // A customer often switches apps to look up an address. An automatic
  // refresh should preserve that one form, but never keep it across accounts.
  await turn('shipments');
  await search.fill('53');
  await openCard(cards);
  await click('#loadBody [data-onward]');
  await click('[data-choice-edit]');
  await field('address').fill('Unsaved address');
  await field('city').selectOption('other');
  await field('other').fill('Town 35');
  await field('recipient').fill('Guest recipient');
  await click('[data-gce-self]');
  await field('combine').check();
  for (const lang of ['ar','en','ckb']) {
    await setSiteLanguage(page,lang);
    assert.equal(await q('#loadBody .gc-erbil').getAttribute('lang'),lang);
    assert.equal(await field('address').inputValue(),'Unsaved address');
    assert.equal(await field('city').inputValue(),'other');
    assert.equal(await field('other').inputValue(),'Town 35');
    assert.equal(await field('combine').isChecked(),true);
    assert.equal(await field('pays').isChecked(),false);
    assert.equal(await field('recipient').inputValue(),data.profile.name);
  }
  await click('[data-gce-self]');
  assert.equal(await field('recipient').inputValue(),'Guest recipient');
  data.cargo_lines.push({...origin,id:'added'});
  await refreshed();
  assert.equal(await field('address').inputValue(),'Unsaved address');
  assert.equal(await field('pays').isChecked(),false);
  data.profile.phone='+1 212 000 0000';
  data.cargo_lines=[origin,held,delivered];
  await refreshed();
  assert.equal(await q('[data-gce-form]').count(),0);
  await turn('overview');
  assert.equal(await q('[data-erbil-open]').count(),0);
  await turn('shipments');
  await openCard('#shipmentList [data-load="load/LCN1"]');
  await click('#loadBody [data-onward]');
  await q('#loadBody [data-state=hold]').waitFor();
  await click('[data-choice-edit]');
  await q('#loadBody [value=forward]').check();
  assert.equal(await q('[data-gce-reuse], [data-gce-self]').count(),0);
  assert.equal(await field('phone').isEditable(),true);
  await field('address').fill('Temporary address');
  await page.route('**/functions/v1/customer-self*',route=>route.request().method()!=='GET'?route.fallback():
    route.fulfill({status:403,json:{error:'Blocked'},headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await q('#accountAlert').waitFor();
  assert.equal(await q('#loadBody').textContent(),'');
  assert.equal(await q('#erbilQuick').isHidden(),true);
  assert.equal(await q('.load-card, [data-erbil-open], [data-gce-form], [data-onward]').count(),0);
  assert.equal(await search.inputValue(),'');
  assert.ok(!await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,location.href]).includes('Temporary address')));
  assert.equal(writes.length,1);
  assert.deepEqual(errors,[]);
  console.log('Returning from another app preserves the live draft. Losing the load or account clears sensitive controls.');
} finally {
  await browser.close();
}
