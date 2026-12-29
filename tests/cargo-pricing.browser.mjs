// Cross-check load lines, item details, the real spreadsheet and the
// network-independent CSV fallback on the same synthetic consignment.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { launchStaffBrowser, staffPage, setSiteLanguage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const xlsx = createRequire(import.meta.url)('../vendor/xlsx-0.20.3.full.min.js');
const id='7a1f0000-0000-4000-8000-000000000053';
const cases = [
  ['NO SELL', 2, null, null, 1.25, ['', '', 2.5, '']],
  ['NO WEIGHT', null, 12, 0, 1.25, ['', '', '', '']],
  ['NO COST', 2, 5, 10, null, [10, 15000, '', '']],
  ['FREE', 2, 0, 0, 1.25, [0, 0, 2.5, -2.5]],
  ['ROUND', 2.5, 1.25, 3.13, 1.01, [3.13, 4695, 2.53, 0.60]]
];
const loadCases = [
  ['READY', {lines:2,amount_usd:217.75,carrier_cost_usd:175.5,profit_usd:42.25,paid_usd:50}],
  ['COST', {missing_carrier_rates:1,carrier_cost_usd:0,profit_usd:400}],
  ['CBM', {mode:'sea',unpriced:1,unweighed:1,amount_usd:0,carrier_cost_usd:0,profit_usd:0}],
  ['SELL', {unpriced:1,amount_usd:0,profit_usd:-240}],
  ['LOSS', {amount_usd:0,profit_usd:-240}],
  ['EVEN', {amount_usd:240,profit_usd:0,margin_state:'confirmed_cost'}],
  ['CHECK', {profit_usd:400}],
  ['FREE', {amount_usd:0,carrier_cost_usd:0,profit_usd:0}]
];
let dashAccess=true, brokenReport=false;
function dashReply() {
  const received=Array.from({length:7},(_,i)=>({date:'2026-12-'+(25-i),lines:i,customers:i,cartons:i,parcels:i}));
  const totalKeys=['received_today_lines','received_today_cartons','received_today_parcels','receiving_loads',
    'in_transit_loads','in_transit_boxes','in_transit_kg','awaiting_weigh','awaiting_delivery'];
  const out={ok:true,today:received[0].date,received,receiving:[],arrived:[],in_transit:[],
    totals:Object.fromEntries(totalKeys.map(k=>[k,0])),can:{money:dashAccess,erbil:true,manage:true}};
  const transit = dashAccess ? [0,12.75] : [0];
  out.in_transit=transit.map((kg,n)=>({id:'road-'+n,load_code:'T'+n,mode:'land',origin:'dubai',
    status:'shipped',shipped_at:'2026-12-23T05:00:00Z',days_on_way:2,boxes:1,dubai_weight_kg:kg,weight_kg:0}));
  Object.assign(out.totals,{in_transit_loads:transit.length,in_transit_boxes:transit.length,
    in_transit_kg:transit.reduce((acc,n)=>acc+n,0)});
  if(dashAccess) out.money={total_due_usd:29,debtors:1,paid_today_usd:12,paid_month_usd:41,
    top_debtors:[{key:'customer',gc_code:'GC-1009',name:'Synthetic customer',due_usd:29}],
    loads:loadCases.map(([load_code,overrides],i)=>({id:i?load_code:id,load_code,status:'arrived',mode:'land',origin:'dubai',
      lines:1,unweighed:0,unpriced:0,missing_carrier_rates:0,amount_usd:400,carrier_cost_usd:240,profit_usd:160,paid_usd:0,...overrides}))};
  if (brokenReport) delete out.money.loads[0].unweighed;
  return out;
}

// Only in-memory writes. Successful rate saves return the new sheet, as
// cargo-loads does, so an accidental second read is visible to this test.
const pricePosts = [];
let rateReads = 0, readOnlyRate = false;
function fixtureRates(url,request) {
  if (request.method() !== 'POST') {
    const sheet = cargoLoadsMock(url,request);
    rateReads++;
    sheet.can = { ...sheet.can, rates: !readOnlyRate };
    sheet.origin = url.searchParams.get('origin');
    return sheet;
  }
  const payload = request.postDataJSON();
  pricePosts.push(payload);
  const { data, action } = payload;
  const target = new URL(url);
  target.search = new URLSearchParams({view:'rates',origin:data.origin,mode:data.mode});
  const sheet = cargoLoadsMock(target,{method:()=> 'GET'});
  if (action === 'save_rate') Object.assign(sheet.types.find(t => t.item_type === data.item_type), data);
  if (action === 'save_customer_rate') sheet.customer_rates[0].sell_usd_per_kg = data.sell_usd_per_kg;
  if (action === 'remove_customer_rate') sheet.customer_rates = [];
  return sheet;
}

async function checkRates(page) {
  const dialog = page.locator('#glModal');
  const row = type => dialog.locator('[data-type="' + type + '"]');
  const route = dialog.locator('[data-rate-route]');
  const cost = row('SHEIN').locator('[data-carrier]');
  const difference = row('SHEIN').locator('[data-rate-margin]');
  const button = row('SHEIN').locator('[data-save-type]');
  const open = page.locator('#view [data-rates]').first();
  await open.click();
  await cost.waitFor();
  await dialog.locator('[data-rates-coverage]').filter({hasText:/Routes without cargo rates/}).waitFor();
  assert.match(await dialog.locator('[data-rates-coverage]').innerText(),/5\s*\/\s*6/);
  assert.match(await route.locator('option[value="usa/air"]').textContent(), /No cargo rate/);
  const reads = rateReads;
  assert.equal(await difference.textContent(),'0.25$');
  for (const width of [320,390,1240]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await dialog.locator('.gl-modal-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.ok((await button.boundingBox()).height >= 44);
  }
  await page.setViewportSize({width:390,height:844});
  for (const value of ['', '0.001', '-2', '1,000', '1e2']) {
    await cost.fill(value);
    assert.equal(await difference.textContent(),'—');
    await button.click();
    assert.equal(await cost.getAttribute('aria-invalid'),'true');
  }
  assert.equal(pricePosts.length,0);
  const other = row('E.L.C').locator('[data-sell]');
  await other.fill('١٫٢٥');
  await cost.fill('۲,۷۵');
  assert.equal(await difference.textContent(),'-1.25$');
  await cost.fill('٠');
  await row('SHEIN').evaluate(f => { f.requestSubmit(); f.requestSubmit(); });
  await page.waitForFunction(() => document.querySelector('#glModal [data-type="SHEIN"] [data-carrier]')?.value === '0');
  assert.deepEqual(pricePosts,[{action:'save_rate',data:{origin:'dubai',mode:'land',item_type:'SHEIN',sell_usd_per_kg:1.5,carrier_usd_per_kg:0,expected_price:1.5,expected_cost:1.25}}]);
  assert.equal(rateReads,reads);
  assert.equal(await other.inputValue(),'١٫٢٥','Unsubmitted changes in another row survive');
  await dialog.locator('[data-price-tab=special]').click();
  const special = dialog.locator('[data-cr]');
  await dialog.locator('#glCrGc').fill('GC-1012');
  await special.locator('button').click();
  assert.equal(await dialog.locator('#glCrPrice').getAttribute('aria-invalid'),'true');
  assert.equal(pricePosts.length,1);
  await dialog.locator('#glCrPrice').fill('٠٫۹۵');
  page.once('dialog', d => d.dismiss());
  await special.locator('button').click();
  assert.equal(pricePosts.length,1,'Cancelling a customer rate change does not save it');
  page.once('dialog', d => d.accept());
  await special.locator('button').click();
  const remove = dialog.locator('[data-del-cr]');
  await dialog.locator('[data-person]').getByText('0.95$').waitFor();
  assert.equal(pricePosts[1].action,'save_customer_rate');
  assert.equal(pricePosts[1].data.sell_usd_per_kg,0.95);
  assert.equal(pricePosts[1].data.expected_price,1.25);
  let prompt;
  page.once('dialog', async d => {prompt=d.message(); await d.dismiss();});
  await remove.click();
  assert.match(prompt,/GC-1012.*SHEIN.*0\.95/);
  assert.equal(pricePosts.length,2);
  page.once('dialog', d => d.accept());
  await remove.click();
  await remove.waitFor({state:'detached'});
  assert.equal(pricePosts[2].action,'remove_customer_rate');
  assert.equal(pricePosts[2].data.expected_price,0.95);
  assert.equal(pricePosts[2].data.origin,'dubai');
  assert.equal(pricePosts[2].data.mode,'land');
  assert.ok(pricePosts[2].data.directory_customer_id);
  assert.equal(rateReads,reads);
  page.once('dialog', d => d.dismiss());
  await route.selectOption('china/sea');
  assert.equal(await route.inputValue(),'dubai/land');
  page.once('dialog', d => d.accept());
  await route.selectOption('china/sea');
  await dialog.locator('[data-price-tab=regular]').click();
  await row('GENERAL').waitFor();
  assert.equal(await row('GENERAL').locator('[data-rate-margin]').textContent(),'60.00$');
  assert.match(await dialog.locator('#glPrice-regular').innerText(),/USD \/ CBM/);
  await dialog.locator('[data-close]').click();
  readOnlyRate = true;
  await open.click();
  await row('SHEIN').waitFor();
  assert.equal(await route.inputValue(),'dubai/land','Reopen the route selected in the load list');
  assert.equal(await dialog.locator('[data-save-type],[data-del-cr],[data-cr],[data-sell],[data-carrier]').count(),0);
  assert.equal(await difference.textContent(),'0.25$');
  await dialog.locator('[data-close]').click();
  readOnlyRate = false;
  console.log('✓ Route and customer prices reject blanks. Explicit zero, saved drafts, duplicate submits, removal and read-only roles passed.');
}

let lines;
function fixture(url,request) {
  if (url.searchParams.get('view') === 'rates' || (request.method() === 'POST' && ['save_rate','save_customer_rate','remove_customer_rate'].includes(request.postDataJSON()?.action))) return fixtureRates(url,request);
  if (url.searchParams.get('view')==='dashboard') return dashReply();
  const reply=cargoLoadsMock(url,request);
  const view=url.searchParams.get('view');
  if (view!=='load' && view!=='item') return reply;
  reply.load.carrier_rates={FREE:1.25,ROUND:1.01};
  reply.load.fx_iqd_per_usd=1500;
  if(view==='item') {
    reply.item=lines.find(i=>i.id===url.searchParams.get('id'));
    return reply;
  }
  lines=reply.items=cases.map(([item_type,weight_kg,rate_usd_per_kg,amount_usd],n)=>({
    ...reply.items[n],item_type,weight_kg,rate_usd_per_kg,amount_usd,notes:n?'':'=1+1',payment_status:'unpaid'
  }));
  reply.summary.types=cases.map(([item_type,kg,price,amount,rate])=>({
    item_type,lines:1,boxes:1,weight_kg:kg??0,unweighed:Number(kg==null),unpriced:Number(price==null),
    amount_usd:amount??0,carrier_usd_per_kg:rate,carrier_cost_usd:rate==null?null:Math.round((kg??0)*rate*100)/100,
    profit_usd:price==null?-2.5:null
  }));
  Object.assign(reply.summary.total,{lines:5,unpriced:1,unweighed:1,missing_carrier_rates:1});
  return reply;
}

const browser=await launchStaffBrowser();
try {
  const {page,errors}=await staffPage(browser,{tab:'loads-dubai',width:390,overrides:{'fn:cargo-loads':fixture}});
  page.setDefaultTimeout(12500);
  await page.waitForFunction(()=>window.gcCargoKit?.state.can?.money);
  await setSiteLanguage(page,'en');
  await checkRates(page);
  await page.evaluate(key=>{void window.gcCargoKit.openLoad(key);},id);
  await page.locator('.gl-lines tbody tr').first().waitFor();
  for (const [n,line] of lines.entries()) {
    const row=page.locator('.gl-lines tr[data-item="'+line.id+'"]');
    const fields=await row.locator('td').allTextContents();
    const [amount,iqd,cost,profit]=cases[n][5];
    const usd=v=>v===''?'—':v.toFixed(2)+'$';
    const at=fields.indexOf(line.item_type);
    assert.ok(at>=0,'line type found');
    assert.deepEqual(fields.slice(at+6,at+10),[usd(amount),iqd===''?'—':iqd.toLocaleString('en-US')+' IQD',
      cost===''?fields[at+8]:usd(cost),usd(profit)],line.item_type);
    if(cost==='') assert.doesNotMatch(fields[at+8],/\$/);
    if(amount==='') assert.equal(fields[at+10],'Awaiting pricing');
  }
  for (const [filter, expected] of [['pricing',[0,1]], ['unpaid',[2,4]], ['all',[0,1,2,3,4]]]) {
    await page.locator('.gl-filters [data-filter="'+filter+'"]').click();
    const shown=await page.locator('.gl-lines tr[data-item]').evaluateAll(rows=>rows.map(row=>row.dataset.item));
    assert.deepEqual(shown,expected.map(n=>lines[n].id),filter);
  }
  await page.evaluate(key=>{void window.gcCargoKit.openItem(key);},lines[0].id);
  const modal=page.locator('#glModal');
  await modal.locator('.gl-paytext').waitFor();
  assert.equal(await modal.locator('.gl-paytext').innerText(),'Awaiting pricing');
  assert.doesNotMatch(await modal.innerText(),/-2\.50\$|0 IQD/);
  await modal.locator('[data-close]').first().click();
  await page.setViewportSize({width:1280,height:844});
  const download=async suffix=>{
    const [file]=await Promise.all([page.waitForEvent('download'),page.locator('[data-export]').click()]);
    assert.ok(file.suggestedFilename().endsWith(suffix),file.suggestedFilename());
    return await readFile(await file.path());
  };
  const bytes=await download('.xlsx');
  const wb=xlsx.read(bytes,{type:'buffer'}), sheet=index=>xlsx.utils.sheet_to_json(wb.Sheets[wb.SheetNames[index]],{defval:''});
  assert.equal(wb.SheetNames.length,2);
  const rows=sheet(0);
  for (const [name,,,,,expected] of cases) {
    const row=rows.find(item=>item['جۆر']===name);
    assert.deepEqual(['$','IQD','تێچوی بار $','قازانج $'].map(k=>row[k]),expected,name);
  }
  assert.equal(sheet(1)[0]['قازانج $'],'');
  await page.evaluate(()=>{
    window.XLSX=undefined;
    window.gcMedia={loadXlsx:async()=>null};
  });
  const csv=(await download('.csv')).toString('utf8');
  assert.match(csv,/"'=1\+1"/);
  assert.match(csv,/"-2\.5"/);
  await page.setViewportSize({width:390,height:844});
  const dashboard=async()=>{
    await page.evaluate(()=>{void window.gcCargoOps.dashboard()});
    await page.locator('[data-op-reload]').waitFor();
  };
  await dashboard();
  const transitTotal=page.locator('[data-transit-weight]');
  const transitWeight=id=>page.locator('[data-load="road-'+id+'"] td').last();
  assert.equal(await transitTotal.textContent(),'12.75 kg');
  assert.equal(await transitWeight(0).textContent(),'—','An unweighed load is not a 0 kg load');
  assert.equal(await transitWeight(1).textContent(),'12.75 kg');
  await page.getByText('Recorded origin weight',{exact:true}).waitFor();
  await page.getByRole('columnheader',{name:'Origin weight',exact:true}).waitFor();
  const margins=page.locator('#gcoMargins'), filter=page.locator('[data-margin-only]');
  const cell=(code,column)=>margins.locator('[data-load="'+code+'"] td').nth(column);
  const value=async(code,column)=>cell(code,column).locator('bdi').first().textContent();
  assert.equal(await value(id,4),'42.25$');
  assert.equal(await value(id,5),'50.00$');
  assert.equal(await value('FREE',4),'0.00$');
  assert.ok((await cell('EVEN',4).locator('.gco-margin-note').innerText()).trim());
  assert.notEqual(await cell(id,4).locator('.gco-margin-note').innerText(), await cell('EVEN',4).locator('.gco-margin-note').innerText());
  assert.equal(await value('EVEN',4),'0.00$');
  assert.equal(await value('LOSS',4),'-240.00$');
  for(const code of ['COST','CBM','SELL','CHECK']) assert.equal(await value(code,4),'—',code);
  assert.equal(await value('COST',2),'400.00$');
  assert.equal(await value('COST',3),'—');
  assert.equal(await value('SELL',2),'—');
  assert.equal(await value('SELL',3),'240.00$');
  assert.equal(await value('FREE',2),'0.00$');
  assert.equal(await filter.locator('bdi').textContent(),'4','Count a load once even if it lacks weight and price');
  for(const [lang,reason] of [['ar','حجم الشحنة غير محدد'],['ckb','قەبارەی بار دیاری نەکراوە'],['en','Volume missing']]){
    await setSiteLanguage(page,lang);
    await cell('CBM',3).getByText(reason).waitFor();
    assert.ok(await margins.evaluate(t=>t.parentElement.scrollWidth<=t.parentElement.clientWidth+1),lang);
  }
  await filter.click();
  const pending=async()=>margins.locator('tr[data-load]:visible').evaluateAll(rows=>rows.map(r=>r.dataset.load));
  assert.deepEqual(await pending(),['COST','CBM','SELL','CHECK']);
  await page.locator('[data-op-reload]').click();
  await filter.waitFor();
  assert.equal(await filter.getAttribute('aria-pressed'),'true');
  await margins.locator('[data-load="COST"]').press('Enter');
  await page.locator('.gl-lines tbody tr').first().waitFor();
  await page.locator('#view [data-back]').first().click();
  await filter.waitFor();
  assert.deepEqual(await pending(),['COST','CBM','SELL','CHECK']);
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.load),'COST');
  await filter.click();
  assert.equal((await pending()).length,8);
  brokenReport=true;
  await page.locator('[data-op-reload]').click();
  await page.locator('#view [role="alert"] [data-retry]').waitFor();
  assert.equal(await margins.count(),0);
  brokenReport=false;
  dashAccess=false;
  await page.locator('#view [data-retry]').click();
  await page.locator('[data-op-reload]').waitFor();
  assert.equal(await page.locator('.gco-margins, [data-op-accounts]').count(),0,'No financial details for warehouse-only roles');
  assert.equal(await transitTotal.textContent(),'—','Transit with no recorded kg stays unmeasured');
  assert.equal(await transitWeight(0).textContent(),'—');
  assert.doesNotMatch(await page.locator('#view').innerText(),/217\.75|42\.25|Synthetic customer/);
  assert.deepEqual(errors,[]);
  console.log('✓ Dashboard keeps pending costs out of margins, checks totals, preserves the filter and respects access.');
  console.log('✓ Unknown rates and missing weight stay pending. Valid zero, negative profit and fractional costs survive both exports.');
}finally{await browser.close()}
