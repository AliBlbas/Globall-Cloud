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
  const fit = async () => {
    const bad=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      '#cargoTools, #cargoTools button, #erbilQuick, .erbil-rows button, .drawer-panel, .gc-erbil, .gc-erbil button'
    )].filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+2).map(el=>[el.id||el.className,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(bad,[]);
  };
  const refreshed = async () => {
    const response=page.waitForResponse(r=>r.request().method()==='GET' && r.url().includes('/customer-self'));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await (await response).finished();
    await page.waitForFunction(n=>document.getElementById('kpiShipments').textContent===n,String(data.cargo_lines.length+data.shipments.length));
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
  await q('#erbilQuick [data-erbil-open=main]').waitFor();
  assert.equal(await q('#erbilQuick button').count(),2);
  assert.match(await q('[data-erbil-all]').innerText(),/3/,'one count per eligible load');
  assert.equal(await q('#erbilQuick button').first().getAttribute('data-erbil-open'),'main');
  assert.equal(await q('#erbilQuick button').last().getAttribute('data-erbil-open'),held.id);
  assert.equal(await q('#cargoList .cargo-line').count(),0);
  assert.equal(await q('link[href*="erbil-choices"]').count(),0);
  assert.equal(reads.length,0,'no live detail fetch from the home page');
  for (const [lang,width,title,self] of [['en',1180,'Your goods in Erbil','Use my name'],['ar',320,'بضاعتك في أربيل','استخدم اسمي'],['ckb',390,'کاڵاکانت لە هەولێر','ناو و ژمارەی خۆم']]) {
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    await page.waitForFunction(text=>document.querySelector('#erbilQuick h3')?.textContent===text,title);
    await fit();
    await shot(lang+'-home');
    await click('[data-erbil-open=main]');
    await q('#drawer [data-gce-form]').waitFor();
    assert.deepEqual(reads.at(-1),{item:'main'});
    await shot(lang+'-choice');
    await q('#drawer [value=forward]').check();
    await q('[data-gce-self]').evaluate(el=>el.scrollIntoView({block:'center'}));
    await shot(lang+'-fields');
    assert.equal(await field('recipient').inputValue(),'');
    assert.equal(await field('address').inputValue(),'');
    assert.ok((await q('[data-gce-self]').textContent()).includes(self));
    assert.equal(await field('combine').isChecked(),false);
    assert.equal(await field('pays').isChecked(),false);
    await fit();
    if (lang!=='ckb') {
      await click('#drawer button[data-close-drawer]');
      assert.equal(await q('#drawer [data-gce-form]').count(),0);
    }
  }
  assert.equal(reads.length,3,'no address is fetched in the background');
  console.log('Home groups products by load, prioritizes undecided and held goods and opens a scoped form in three languages.');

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
  await click('#drawer [data-gce-form] [type=submit]');
  assert.equal(await field('pays').getAttribute('aria-invalid'),'true');
  assert.equal(writes.length,0);
  await field('pays').check();
  await click('#drawer [data-gce-form] [type=submit]');
  await q('#drawer [data-state=forward]').waitFor();
  assert.equal(writes.length,1);
  assert.equal(writes[0].item,'main');
  assert.deepEqual(writes[0].value,{mode:'forward',version,confirmed:true,customer_pays:true,combine:false,
    city:'السليمانية',address:sampleAddress+' A',phone:'+9647500000001',recipient:data.profile.name});
  await page.keyboard.press('Escape');
  await q('#drawer').waitFor({state:'hidden'});
  assert.equal(await q('#drawerBody').textContent(),'');
  assert.ok((await q('#erbilQuick').innerText()).includes('داوای ناردن کراوە'));
  assert.ok(!await page.evaluate(address=>JSON.stringify([localStorage,sessionStorage,location.href,document.body.innerText]).includes(address),sampleAddress));
  console.log('Choosing an address is explicit, editable, scoped, and reversible for contact details. Fee consent stays manual.');

  await click('[data-erbil-all]');
  await q('#cargoSearch').waitFor();
  assert.equal(await q('[data-cargo-filter=erbil]').getAttribute('aria-pressed'),'true');
  assert.equal(await q('#cargoList .cargo-load').count(),3);
  await click('[data-cargo-filter=hold]');
  assert.equal(await q('#cargoList .cargo-load').count(),1);
  assert.equal(await q('#cargoList [data-onward]').getAttribute('data-choice'),'hold');
  await click('[data-cargo-reset]');
  assert.equal(await q('#cargoList .cargo-line').count(),12);
  const search=q('#cargoSearch');
  await search.fill('D-114');
  await fit();
  for (const term of ['۵۳','٥٣','بار 53','iHerb']) {
    await search.fill(term);
    assert.equal(await q('#cargoList .cargo-load').count(),1);
    assert.equal(await q('#cargoList .cargo-line').count(),3,'a product match retains all rows in the load');
    assert.equal(await q('#cargoList [data-onward]').count(),1);
    assert.ok((await q('#cargoList .cargo-load-head').innerText()).includes('5'));
  }
  assert.equal(await q('#cargoList .cargo-line').first().getAttribute('data-cargo-line'),'extra');
  await search.fill('cn SEA۱');
  assert.equal(await q('#cargoList [data-onward]').getAttribute('data-choice'),'hold');
  await fit();
  await shot('ckb-search');
  await search.fill('missing');
  assert.equal(await q('#cargoList .cargo-line').count(),0);
  for (const [lang,width,message] of [['ar',320,'لم نعثر'],['en',1180,'No matching'],['ckb',390,'هیچ بارێک']]) {
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    assert.ok((await q('#cargoList').innerText()).includes(message));
    await fit();
  }
  await turn('overview');
  await click('[data-prealert-open]');
  await q('#preNums').waitFor();
  assert.equal(await search.inputValue(),'');
  await turn('shipments');
  await q('#shipmentSearch').fill('JTE ٣۰۰۰۰۱٢٣۴٥٦۷');
  assert.equal(await q('#shipmentList [data-shipment]').count(),1);
  await q('#shipmentSearch').fill('GC test ٢١');
  assert.equal(await q('#shipmentList [data-shipment]').count(),1);
  await q('#shipmentSearch').fill('D–١١٤');
  assert.equal(await q('#shipmentList [data-cargo-open=item14]').count(),1);
  await fit();
  await click('#shipmentList [data-cargo-open=item14]');
  await q('#drawer [data-cargo-line=item14]').waitFor();
  await fit();
  await click('#drawer button[data-close-drawer]');
  console.log('Search handles mixed digits, alternate tracking numbers, older groups, held loads, totals and pre-alert navigation.');

  // A customer often switches apps to look up an address. An automatic
  // refresh should preserve that one form, but never keep it across accounts.
  await turn('cargo');
  await search.fill('53');
  await click('#cargoList [data-onward]');
  await click('[data-choice-edit]');
  await field('address').fill('Unsaved address');
  await field('city').selectOption('other');
  await field('other').fill('Town 35');
  await field('recipient').fill('Guest recipient');
  await click('[data-gce-self]');
  await field('combine').check();
  for (const lang of ['ar','en','ckb']) {
    await setSiteLanguage(page,lang);
    assert.equal(await q('#cargoList .gc-erbil').getAttribute('lang'),lang);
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
  assert.equal(await q('#erbilQuick button').count(),1);
  await click('#erbilQuick button');
  await q('#drawer [data-state=hold]').waitFor();
  await click('[data-choice-edit]');
  await q('#drawer [value=forward]').check();
  assert.equal(await q('[data-gce-reuse], [data-gce-self]').count(),0);
  assert.equal(await field('phone').isEditable(),true);
  await field('address').fill('Temporary address');
  await page.route('**/functions/v1/customer-self*',route=>route.request().method()!=='GET'?route.fallback():
    route.fulfill({status:403,json:{error:'Blocked'},headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await q('#accountAlert').waitFor();
  assert.equal(await q('#drawer').isHidden(),true);
  assert.equal(await q('#erbilQuick').isHidden(),true);
  assert.equal(await q('#erbilQuick button, [data-gce-form], [data-onward]').count(),0);
  assert.equal(await search.inputValue(),'');
  assert.ok(!await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,location.href]).includes('Temporary address')));
  assert.equal(writes.length,1);
  assert.deepEqual(errors,[]);
  console.log('Returning from another app preserves the live draft. Losing the load or account clears sensitive controls.');
} finally {
  await browser.close();
}
