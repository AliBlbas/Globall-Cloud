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
let lines;
function fixture(url,request) {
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
  assert.deepEqual(errors,[]);
  console.log('✓ Unknown rates and missing weight stay pending. Valid zero, negative profit and fractional costs survive both exports.');
}finally{await browser.close()}
