// Real finance UI, local staff session and generated accounts. No remote mutations.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchStaffBrowser, staffPage, setSiteLanguage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
try {
  const day = 86400000;
  const today = new Date(Date.now()+3*3600000).toISOString().slice(0,10);
  const boundary = Date.parse(today+'T00:00:00+03:00') - 29*day;
  const balances = Array.from({length:27},(_,i)=>({
    customer_key:'demo-'+i, gc_code:'GC-'+(7000+i), customer_label:i===0?'  =SUM(1,3)':'Local '+i,
    lines:3, unpriced_lines:0, billed_usd:0.31, paid_usd:0.2, due_usd:0.11,
    oldest_unpaid_at: i<2 ? new Date(boundary-1+i).toISOString() : null,
  }));
  const blank = {billed_usd:0,paid_usd:0,due_usd:0,lines:0,unpriced_lines:0};
  balances.push(
    {...blank,customer_key:'advance',gc_code:'GC-8001',customer_label:'Local credit',paid_usd:3,due_usd:-3},
    {...blank,customer_key:'unpriced',customer_label:'Waiting',lines:1,unpriced_lines:1},
    // A historical settlement is not a new debt or manual receipt.
    {...blank,customer_key:'prior',gc_code:'GC-9000',customer_label:'Settled',lines:1,billed_usd:90}
  );
  let reads=0;
  const {page:p,errors,seen}=await staffPage(browser,{
    tab:'finance',width:390,timezoneId:'America/Los_Angeles',
    overrides:{
      'fn:finance-control/':()=>{
        reads++;
        return {kind:'finance',transactions:[],cargo_accounts:balances,company_costs:[],cash_entries:[],cash_balances:[],
          summary:{other_income_usd:0,expense_usd:0},costs_available:false,load_count:8};
      },
      'fn:logistics-control-plane':{items:[]},
    },
  });
  p.setDefaultTimeout(9500);
  const loc=s=>p.locator(s);
  const count=()=>loc('#financeCustomerCount').innerText();
  const totals=()=>loc('#finCustomerTotals').innerText();
  const search=loc('#financeCustomerSearch'), filter=loc('#finCustomerFilter'), csv=loc('#finCustomerCsv');
  await search.waitFor();
  await setSiteLanguage(p,'en');
  await loc('#view[lang=en] #finCustomerFilter').waitFor();
  const open=key=>loc('[data-balance-filter="'+key+'"]').click();
  assert.equal(await count(),'30 / 30');
  assert.equal(await loc('#financeTop [data-biz=cash]').count(),1);
  await loc('[data-fin-receive]').click();
  assert.equal(await p.evaluate(()=>document.activeElement?.id),'financeCustomerSearch');
  await search.fill('Local');
  await search.press('Enter');
  await p.waitForFunction(()=>document.activeElement?.id==='financeCustomerCard');
  assert.equal(await loc('#gcModal').count(),0);
  await search.fill('');
  await loc('[data-fin-expense]').click();
  assert.equal(await loc('#financeForm [name=type]').inputValue(),'expense');
  await p.keyboard.press('Escape');
  await loc('#financeForm').waitFor({state:'hidden'});
  assert.match(await loc('[data-balance-filter=owing]').innerText(),/2\.97 USD/);
  assert.match(await loc('[data-balance-filter=credit]').innerText(),/3\.00 USD/);
  assert.equal(await loc('[data-balance-summary] .kpi:last-child strong').innerText(),'—');
  await search.fill('unmatched');
  assert.ok(await csv.isDisabled());
  assert.ok(await loc('#finCustomerTotals').isHidden());
  await open('owing');
  assert.equal(await search.inputValue(),'');
  assert.equal(await count(),'27 / 30');
  assert.match(await totals(),/2\.97 USD/);
  assert.ok(await loc('#financeCustomerCard').evaluate(el=>el===document.activeElement));
  await loc('#financeCustomerPages [data-fin-next]').click();
  assert.equal(await loc('#financeCustomerRows tr').count(),2);
  assert.match(await totals(),/2\.97 USD/);
  const [file]=await Promise.all([p.waitForEvent('download'),csv.click()]);
  const records=(await readFile(await file.path(),'utf8')).split('\r\n');
  await file.delete();
  assert.equal(records.length,28);
  assert.match(records[1],/"'  =SUM\(1,3\)"/);
  assert.ok(records.at(-1).includes('"GC-7026"'));
  assert.ok(!records.some(x=>x.includes('GC-8001')));
  await filter.selectOption('oldUnpaid');
  assert.equal(await count(),'1 / 30');
  assert.match(await loc('#financeCustomerRows').innerText(),/GC-7000/);
  assert.match(await totals(),/0\.11 USD/);
  await open('credit');
  assert.equal(await count(),'1 / 30');
  assert.match(await totals(),/3\.00 USD/);
  assert.doesNotMatch(await totals(),/-3\.00 USD/);
  await open('hasPayment');
  assert.equal(await count(),'28 / 30');
  assert.match(await totals(),/8\.37 USD/);
  assert.match(await totals(),/8\.40 USD/);
  await search.fill('Local');
  assert.match(await totals(),/2\.86 USD/);
  assert.match(await totals(),/3\.00 USD/);
  await open('unpriced');
  assert.match(await totals(),/Pricing pending/);
  await filter.selectOption('settled');
  assert.equal(await count(),'1 / 30');
  assert.match(await loc('#financeCustomerRows').innerText(),/GC-9000/);
  await loc('#finCustomerClear').click();
  assert.equal(await count(),'30 / 30');
  assert.ok(await loc('#finCustomerTotals').isHidden());
  for (const [language,width] of [['ckb',320],['ar',390],['en',768],['en',1440]]) {
    await p.setViewportSize({width,height:780});
    await setSiteLanguage(p,language);
    await loc('#view[lang='+language+'] #finCustomerFilter').waitFor();
    assert.ok(await search.evaluate(el=>el.getBoundingClientRect().top<document.querySelector('[data-balance-summary]').getBoundingClientRect().top));
    assert.ok(await loc('.fin-daily-actions button').evaluateAll(nodes=>nodes.length===3&&nodes.every(n=>n.clientHeight>=44&&n.clientWidth>=44&&n.scrollWidth<=n.clientWidth+1)));
    await open('credit');
    assert.equal(await count(),'1 / 30');
    assert.equal(await loc('#view [data-fin-lang]').count(),0);
    const clipped=await loc('#view,.gc-fin-links,.fin-find,.fin-daily,.fin-daily-actions,#financeTop .kpi,#financeCustomerCard,#financeCustomerRows td,#finCustomerTotals,.gc-fin-toolbar').evaluateAll(
      all=>all.filter(x=>x.clientWidth && x.scrollWidth>x.clientWidth+2).map(x=>x.id||x.className||x.tagName));
    assert.deepEqual(clipped,[],language+' at '+width);
    if (width<1000) await loc('#finJump').selectOption('financeCard');
    else await loc('[data-fin-target=financeCard]').click();
    await p.waitForFunction(()=>document.activeElement?.id==='financeCard');
    await p.waitForFunction(()=>{
      const bar=document.querySelector('.gc-fin-links').getBoundingClientRect();
      const section=document.getElementById('financeCard').getBoundingClientRect();
      return bar.top>=-1 && bar.bottom<=section.top+1 && section.top<innerHeight-100;
    },null,{timeout:5000});
    await loc('[data-fin-top]').click();
    await p.waitForFunction(()=>document.activeElement?.id==='financeTop');
  }
  assert.equal(reads,1,'filters, exports and language changes all use the loaded snapshot');
  assert.deepEqual(seen.filter(x=>/^POST .*\/(finance-control|staff-ops-hub|cargo-loads)/.test(x)),[]);
  assert.deepEqual(errors,[]);
  console.log('Verified account shortcuts, separate credits, Baghdad aging, safe exports across pages and mobile navigation in three languages.');
} finally {
  await browser.close();
}
