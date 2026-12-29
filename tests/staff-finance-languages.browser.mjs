// The actual staff bundle, with all auth, finance services and mutations intercepted locally.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchStaffBrowser,staffPage } from './harness/staff-page.mjs';
import { staffProfile, cargoLoadsMock } from './harness/mock-supabase.mjs';

const mock = {
  kind:'finance', transactions:Array.from({length:53},(_,i)=>({id:'txn-'+i,type:i===0?'customer_payment':i%2?'income':'expense',gc_code:'GC-0001',amount_usd:1854.23,reference:i===1?'=SUM(1,3)':'REFERENCE-'+i,note:'INVOICE '+i,created_at:i===1?'2026-12-15T21:10:00':'2026-12-15T20:55:00'})),
  summary:{shipment_count:4, revenue_usd:135410.25,collected_usd:10290,outstanding_usd:125120.25,other_income_usd:45,operating_cost_usd:145.73,manual_expense_usd:5.88,expense_usd:151.61,profit_usd:135303.64,
    revenue_by_currency:{IQD:1154200,USD:134590},collected_by_currency:{IQD:145600,USD:10000},outstanding_by_currency:{USD:124590,IQD:1008600},costs_by_currency:{USD:142,IQD:5570},cartons:15,volume_cbm:6.25,weight_kg:121.33,
    customer_charges_usd:100,customer_payments_usd:66,refunds_usd:30},
  company_costs:[{id:'cost-1',category:'transport',currency:'IQD',amount:3570000,description:'Truck rental',branch:'dubai',route_key:'dubai → erbil',occurred_at:'2026-12-12T14:10:00Z'}],
  customers:[{gc_code:'GC-0001',name:'Customer A',phone:'+000000000',shipment_count:2,shipment_total:2500,shipment_paid:714.22,account_balance:1350,credit_usd:0,ledger_delta:-435.78},
    {gc_code:'GC-0002',name:'Customer B',shipment_count:0,shipment_total:0,shipment_paid:0,account_balance:0,credit_usd:50,ledger_delta:-50}],
  cash_entries:[{branch:'hawler',currency:'USD',direction:'opening',amount:2457,entry_date:'2026-12-05',kind:'Start'},{branch:'dubai',currency:'AED',direction:'in',amount:7800,entry_date:'2026-12-07',kind:'Sales'}],
  cash_balances:[{branch:'hawler',currency:'USD',entry_count:1,balance:2457},{branch:'dubai',currency:'AED',entry_count:1,balance:7800}],
  loans:[{side:'hawler',status:'open',party:'Customer A',amount_usd:1350.50,entry_date:'2026-12-07'}],
  transfers:[{from_branch:'hawler',to_branch:'dubai',amount_usd:2150,status:'completed',entry_date:'2026-12-07'}],
  exchange_rate_usd_iqd:1500,
  load_count:6,
  cargo_accounts:[
    {customer_key:'example-a',customer_label:'Customer A',gc_code:'GC-0001',billed_usd:190,paid_usd:120,due_usd:70,lines:3,unpriced_lines:1},
    {customer_key:'example-b',customer_label:'Customer B',gc_code:'GC-0002',billed_usd:0,paid_usd:1.5,due_usd:-1.5,lines:0,unpriced_lines:0},
    {customer_key:'4321',customer_label:'4321',gc_code:null,billed_usd:0,paid_usd:0,due_usd:0,lines:1,unpriced_lines:1},
  ],
};
const report = month => ({kind:'monthly_report',period:{month},summary:mock.summary,exchange_rate_usd_iqd:1500,
  load_activity:{loads:6,billed_usd:190,paid_usd:121.5,receipts:2,
    routes:[{route:'china → hawler',shipments:6,weight_kg:12,volume_cbm:0,cartons:5,revenue_usd:190}],
    modes:[{mode:'land',shipments:6,weight_kg:12,volume_cbm:0,cartons:5,revenue_usd:190}]},
  routes:[{route:'dubai → erbil',shipments:2,weight_kg:55,volume_cbm:3,cartons:2,revenue_usd:2541.25}],
  modes:[{mode:'air',shipments:2,weight_kg:55,volume_cbm:3,cartons:2,revenue_usd:2541.25}]});
const inv = {id:'inv1',invoice_number:'INV-242-5687',currency:'USD',bill_to_name:'Customer A',receipt_no:'REC-0602',total:2150,paid_total:530,shipment_id:'11111111-0000-0000-0000-111111111111',status:'partially_paid',due_at:'2026-12-31T00:00:00Z',line_items:[{description:'Accessories',quantity:1,unit_price:2150}]};
const invoices = [
  inv,
  {...inv,id:'void',invoice_number:'INV-VOID',receipt_no:'VOID',status:'void'},
  {...inv,id:'draft',invoice_number:'INV-DRAFT',receipt_no:'DRAFT',status:'draft',paid_total:0,due_at:'2020-01-01'},
  {...inv,id:'dinars',invoice_number:'INV-IQD',receipt_no:'DINAR',currency:'IQD',status:'issued',paid_total:0,total:105000},
  ...Array.from({length:197},(_,i) => ({...inv,id:'extra'+i,invoice_number:'EXTRA-'+i,receipt_no:'B-'+i,status:'issued',paid_total:0}))
];
const entries = [], cash = [], invoiceWrites = [];
let failReadback = false;
const overrides = {
  'fn:finance-control/':u => u.searchParams.has('month') ? report(u.searchParams.get('month')) : mock,
  'fn:finance-control':() => failReadback ? {} : mock,
  'fn:staff-ops-hub/':(u,request) => {
    if (request.method() !== 'POST') return {transactions:mock.transactions};
    const payload = request.postDataJSON();
    entries.push(payload);
    return {transaction:{...payload.data,id:payload.data.id || 'saved-entry'}};
  },
  'fn:logistics-control-plane':(u,request) => {
    if (request.method()==='POST') {
      const body = request.postDataJSON();
      invoiceWrites.push(body);
      return {item:{...body.data,id:'created-invoice',total:2.02,paid_total:0}};
    }
    const kind = u.searchParams.get('kind');
    const offset = Number(u.searchParams.get('offset') || 0);
    if (kind==='invoices') return {kind,items:invoices.slice(offset,offset+200),offset,limit:200};
    if (kind==='invoice_options') return {kind,items:[{id:inv.shipment_id,customer_gc_code:'GC-0001',
      customer_name:'Customer A',created_at:'2026-12-14T21:05:00Z',status:'delivered'}],exchange_rate_usd_iqd:1687.5,market_rate_id:'market-id'};
    return {items:[]};
  },
  'rest:ledger_cash_entries': (url,request) => {
    if (request.method()==='POST') cash.push(request.postDataJSON());
    return [];
  },
  'rest:rpc/set_shipment_invoice_print_details': {id:'created-invoice'}
};
const browser = await launchStaffBrowser();
const languages = [
  ['en','ltr','Finance','New invoice','Invoice history','Invoice number','Invoice','Partially paid','Balance due','New transaction'],
  ['ar','rtl','المالية','فاتورة جديدة','سجل الفواتير','رقم الفاتورة','فاتورة','مدفوعة جزئياً','المتبقي','تسجيل حركة'],
  ['ckb','rtl','دارایی','پسووڵەی نوێ','مێژووی پسووڵەکان','ژمارەی پسووڵە','پسووڵە','بەشێکی دراوە','ماوە','تۆمارکردنی مامەڵە']
];
try {
  const {page:p,context,errors,seen} = await staffPage(browser,{tab:'finance',overrides,timezoneId:'America/Los_Angeles'});
  p.setDefaultTimeout(10000);
  const loc = s => p.locator(s).first();
  const txt = s => loc(s).innerText();
  const click = s => loc(s).click();
  // A language may load its messages first (scripts/locale-split.mjs).
  const lang = async v => {
    await loc('[data-site-lang]:visible').selectOption(v);
    await p.waitForFunction(value => window.GCLocale.lang === value, v);
  };
  const fit = async selector => {
    const clipped = await p.locator(selector).evaluateAll(nodes=>nodes.filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+2).map(el=>[el.id || el.className,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(clipped,[],JSON.stringify(clipped));
  };
  const download = async selector => {
    const [file] = await Promise.all([p.waitForEvent('download'),click(selector)]);
    const text = await readFile(await file.path(),'utf8');
    await file.delete();
    return text;
  };
  const changeMonth = value => loc('#reportMonth').evaluate((el,value)=>{
    el.value=value;
    el.dispatchEvent(new Event('input',{bubbles:true}));
  },value);
  const invoiceQuery = '[data-gc-invoice-search]';
  await loc('[data-gc-invoice-view]').waitFor();
  assert.equal(await loc('#view').getAttribute('lang'),'ckb');
  await loc(invoiceQuery).fill('REC-0602');
  await loc('[data-gc-invoice-status]').selectOption('partially_paid');
  await click('#gcCashToggle');
  await loc('#gcCashBranch').selectOption('dubai');
  assert.equal(await loc('#gcCashCurrency').inputValue(),'AED');
  await loc('#gcCashForm [name=amount]').fill('230.5');
  await loc('#gcCashForm textarea').fill('Keep this note');
  await loc('#financeSearch').fill('INVOICE');
  await click('#financePages [data-fin-next]');
  await loc('#finCustomerFilter').selectOption('credit');
  for (const [code,dir,title,add,history,number,invoice,state,balance,newEntry] of languages) {
    await lang(code);
    assert.equal(await txt('#pageTitle'),title);
    assert.equal(await txt('#gcStaffMobileDock [data-mobile-tab=finance] .gc-staff-mobile-label'),title);
    assert.equal(await loc('#view').getAttribute('lang'),code);
    assert.equal(await loc('#view').evaluate(el=>getComputedStyle(el).direction),dir);
    assert.equal(await p.locator('#view :is([data-fin-lang],[data-site-lang],.gc-fin-languages)').count(),0);
    assert.equal(await loc('[data-site-lang]:visible').inputValue(),code);
    assert.ok((await txt('#gcInvoiceTemplateBtn')).includes(add));
    assert.ok((await txt('#newFinance')).includes(newEntry),await txt('#newFinance'));
    assert.equal(await txt('#gcInvoiceHistoryPanel h3'),history);
    assert.equal(await loc(invoiceQuery).inputValue(),'REC-0602');
    assert.equal(await loc('[data-gc-invoice-status]').inputValue(),'partially_paid');
    assert.equal(await txt('[data-gc-invoice-count]'),'1 / 200');
    assert.equal(await txt('#financeCount'),'53 / 53');
    assert.equal(await txt('#financePages bdi'),'2 / 3');
    assert.equal(await loc('#financeSearch').inputValue(),'INVOICE');
    assert.equal(await loc('#gcCashForm [name=amount]').inputValue(),'230.5');
    assert.equal(await loc('#gcCashForm textarea').inputValue(),'Keep this note');
    assert.equal(await loc('#gcCashCurrency').inputValue(),'AED');
    assert.equal(await loc('#gcCashToggle').getAttribute('aria-expanded'),'true');
    assert.equal(await loc('#finCustomerFilter').inputValue(),'credit');
    assert.ok((await txt('#financeCustomerRows')).includes('Customer B'));
    assert.ok(!(await txt('#financeCustomerRows')).includes('Customer A'));
    assert.equal(await loc('#financeCargoCard').count(),0);
    assert.equal(await loc('#financePrior').getAttribute('open'),null);
    assert.match(await txt('#financeCustomerRows'),/1\.50 USD/);
    assert.doesNotMatch(await txt('#financeCustomerRows'),/-1\.50 USD/);
    assert.match(await txt('[data-balance-summary]'),/70\.00 USD/);
    assert.match(await txt('[data-balance-summary]'),/121\.50 USD/);
    assert.equal(await loc('[data-fin-target="financeCustomerCard"]').count(),1);
    assert.equal(await loc('[data-fin-target="financeCargoCard"]').count(),0);
    assert.match(await txt('#financeCostsRows'),/3,570,000\.00 IQD/);
    assert.doesNotMatch(await txt('[data-balance-summary]'),/125,120\.25 USD/);
    assert.match(await loc('#financePrior .gc-fin-summary').textContent(),/125,120\.25 USD/);
    await loc('#financeCustomerSearch').fill('does not match');
    await click('[data-price-notice]');
    assert.equal(await loc('#financeCustomerSearch').inputValue(),'');
    assert.equal(await loc('#finCustomerFilter').inputValue(),'unpriced');
    assert.equal(await txt('#financeCustomerCount'),'2 / 3');
    await loc('#finCustomerFilter').selectOption('noCode');
    assert.ok((await txt('#financeCustomerRows')).includes('4321'));
    await loc('#finCustomerFilter').selectOption('settled');
    assert.equal(await txt('#financeCustomerCount'),'0 / 3');
    await loc('#finCustomerFilter').selectOption('owing');
    await loc('#financeCustomerSearch').fill('gc ٠٠٠۱');
    assert.equal(await txt('#financeCustomerCount'),'1 / 3');
    assert.match(await txt('#financeCustomerRows'),/70\.00 USD/);
    await loc('#financeCustomerSearch').fill('');
    await loc('#finCustomerFilter').selectOption('credit');
    for (const width of [320,390,768,1440]) {
      await p.setViewportSize({width,height:844});
      await fit('html,#view,#financeTop,#gc-branch-cash-module,.gc-fin-summary,.gc-fin-card,#gcInvoiceHistoryPanel,.gc-fin-toolbar');
    }
    await p.setViewportSize({width:390,height:844});
    await click('[data-gc-invoice-view]');
    assert.equal(await loc('.gc-invoice-modal-card').evaluate(el=>getComputedStyle(el).direction),dir);
    assert.ok((await txt('#gcInvoiceModal')).includes(state));
    assert.ok((await txt('#gcInvoiceModal')).includes(balance));
    assert.equal(await txt('[data-invoice-balance]'),'1,620.00 USD');
    await p.keyboard.press('Escape');
    await click('#gcInvoiceTemplateBtn');
    assert.ok((await txt('#gcInvoiceForm')).includes(number));
    await loc('#gcInvoiceForm select[name=shipment_id]').selectOption(inv.shipment_id);
    assert.equal(await loc('#gcInvoiceForm [name=shipment_date]').inputValue(),'2026-12-15');
    assert.equal(await loc('#gcInvoiceForm [name=iqd_exchange_rate]').inputValue(),'1687.5');
    await fit('.gc-invoice-modal-card,.gc-invoice-modal-foot,.gc-invoice-modal-body');
    await p.keyboard.press('Escape');
    for(const [theme,currency] of [['classic','USD'],['modern','USD'],['gold','IQD']]){
      const html = await p.evaluate(data=>{
        let text = '';
        window.gcInvoicePrint(data,{closed:true,addEventListener(){},document:{open(){},write(chunk){text += chunk},close(){}}});
        return text;
      },{...inv,theme,currency,bill_to_name:'<em>Unsafe</em>',notes:'Never print these internal notes'});
      assert.ok(html.includes(`<html lang="${code}" dir="${dir}">`));
      for (const key of [invoice,state,balance,'&lt;em&gt;Unsafe&lt;/em&gt;','1,620.00']) assert.ok(html.includes(key),theme+'/'+code+' '+key);
      assert.ok(!html.includes('Never print these internal notes'));
      if(currency === 'IQD') assert.ok(!html.includes('1 USD =') && !html.includes('TOTAL USD'));
    }
  }
  assert.equal(seen.filter(s=>s.startsWith('GET ') && s.includes('kind=invoices')).length,1);
  assert.equal(seen.filter(s=>s.startsWith('GET ') && s.includes('finance-control')).length,1);
  await lang('en');
  await click('#gcCashToggle');
  await loc(invoiceQuery).fill('');
  await loc('[data-gc-invoice-status]').selectOption('all');
  assert.equal(await p.locator('[data-gc-invoice-view]').count(),25);
  await click('[data-history-next]');
  assert.equal(await txt('[data-history-pages] bdi'),'2 / 8');
  await lang('ar');
  assert.equal(await txt('[data-history-pages] bdi'),'2 / 8');
  await lang('en');
  await loc(invoiceQuery).fill('EXTRA-196');
  assert.equal(await p.locator('[data-gc-invoice-view]').count(),0);
  await click('[data-history-more]');
  await loc('[data-gc-invoice-view=extra196]').waitFor();
  assert.equal(await txt('[data-gc-invoice-count]'),'1 / 201');
  for (const [state,id] of [['draft','draft'],['cancelled','void']]) {
    await loc(invoiceQuery).fill('');
    await loc('[data-gc-invoice-status]').selectOption(state);
    await click(`[data-gc-invoice-view="${id}"]`);
    assert.equal(await txt('[data-invoice-balance]'),'0.00 USD');
    await p.keyboard.press('Escape');
    await click(`[data-gc-invoice-edit="${id}"]`);
    assert.equal(await loc('#gcInvoiceForm [name=paid_correct]').isEditable(),false);
    await p.keyboard.press('Escape');
  }
  await click('#finClear');
  const csv = await download('#finCsv');
  assert.ok(csv.includes("'=SUM(1,3)") && !csv.includes('"=SUM(1,3)"'));
  assert.equal(csv.trim().split(/\r?\n/).length,54);
  await loc('#finFrom').fill('2026-12-16');
  assert.equal(await txt('#financeCount'),'1 / 53');
  assert.ok((await txt('#financeRows')).includes('=SUM(1,3)'));
  await loc('#finTo').fill('2026-12-15');
  assert.ok(await loc('#finRangeError').isVisible());
  assert.equal(await loc('#finCsv').isEnabled(),false);
  await click('#finClear');
  await loc('#gcLedgerType').selectOption('customer_payment');
  assert.equal(await txt('#financeCount'),'1 / 53');
  assert.ok((await txt('#financeRows')).includes('15 Dec 2026'));
  await click('[data-fin-edit=txn-0]');
  assert.equal(await loc('#editFinance [name=amount_usd]').inputValue(),'1854.23');
  await p.keyboard.press('Escape');
  await click('#newFinance');
  const form = '#financeForm ';
  await loc(form+'[name=type]').selectOption('customer_payment');
  for(const invalid of ['0','-1','1.006']){
    await loc(form+'[name=amount_usd]').fill(invalid);
    await click('#saveFinance');
    assert.match(await txt('#finEntryMsg'),/positive amount/);
  }
  await loc(form+'[name=amount_usd]').fill('30.26');
  await click('#saveFinance');
  assert.match(await txt('#finEntryMsg'),/requires a customer code/);
  await loc(form+'[name=gc_code]').fill('wrong');
  await click('#saveFinance');
  assert.match(await txt('#finEntryMsg'),/valid GC code/);
  assert.equal(entries.length,0);
  await loc(form+'[name=gc_code]').fill(' gc – 0001 ');
  await loc(form+'[name=reference]').fill('Synthetic test');
  await loc('#saveFinance').evaluate(button=>{button.click();button.click()});
  await loc('#gcModal').waitFor({state:'detached'});
  await loc('#gcInvoiceTemplateBtn').waitFor();
  assert.equal(entries.length,1);
  assert.equal(entries[0].action,'finance_create');
  assert.equal(entries[0].data.amount_usd,30.26);
  assert.equal(entries[0].data.gc_code,'GC-0001');
  assert.equal(await txt('#pageTitle'),'Finance');

  await p.locator('#financeTop .ws-fold').click();
  await click('#monthlyReportBtn');
  await loc('#finReportPrint:enabled').waitFor();
  await changeMonth('');
  await click('#loadMonthlyReport');
  assert.ok(await loc('#finReportCsv').isDisabled());
  assert.match(await txt('#monthlyReportBody'),/valid month/);
  let release,started;
  const gate = new Promise(resolve=>{ release=resolve; });
  const pending = new Promise(resolve=>{ started=resolve; });
  await p.route('**/finance-control/**',async route=>{
    const request=route.request();
    const url=new URL(request.url());
    if(request.method()!=='GET'||url.searchParams.get('month')!=='2024-01') return route.fallback();
    started();
    await gate;
    await route.fulfill({json:report('2024-01'),headers:{'access-control-allow-origin':'*'}});
  });
  await changeMonth('2024-01');
  await click('#loadMonthlyReport');
  await pending;
  await changeMonth('2026-12');
  await click('#loadMonthlyReport');
  await loc('#finReportPrint:enabled').waitFor();
  const oldDone = p.waitForResponse(r=>r.url().includes('?month=2024-01') && r.request().method()==='GET');
  release();
  await oldDone;
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.ok((await txt('#monthlyReportBody')).includes('2026-12'));
  assert.ok(!(await txt('#monthlyReportBody')).includes('2024-01'));
  assert.ok((await txt('#monthlyReportBody')).includes('Dubai → Erbil'));
  assert.match(await txt('#monthlyReportBody'),/2,541\.25/);
  const reportCsv=await download('#finReportCsv');
  assert.ok(reportCsv.includes('2026-12') && reportCsv.includes('2541.25'));
  assert.match(await txt('[data-month-loads]'),/China → Erbil/);
  assert.match(await txt('[data-month-loads]'),/121\.50 USD/);
  assert.ok(reportCsv.includes('China → Erbil') && reportCsv.includes('121.5'));
  assert.ok(reportCsv.indexOf('Monthly shipments')<reportCsv.indexOf('Earlier records'));
  await p.evaluate(()=>{window.print=()=>{window.__printed=document.querySelector('#monthlyReportBody h3').textContent}});
  await click('#finReportPrint');
  assert.match(await p.evaluate(()=>window.__printed),/2026-12/);
  await p.keyboard.press('Escape');
  await p.reload();
  await loc('#gcInvoiceTemplateBtn').waitFor();
  assert.equal(await txt('#pageTitle'),'Finance','Language survives a fresh visit');
  assert.equal(await loc('#view').getAttribute('dir'),'ltr');

  await click('#gcInvoiceTemplateBtn');
  const invoiceField = field => loc(`#gcInvoiceForm [name=${field}]`);
  await invoiceField('shipment_id').selectOption(inv.shipment_id);
  await click('#gcSaveInvoice');
  assert.match(await txt('#gcInvoiceMsg'),/Complete the invoice number/);
  await invoiceField('invoice_number').fill('INV-SYNTHETIC');
  await invoiceField('description').fill('Test item');
  await invoiceField('unit_price').fill('1.005');
  await click('#gcAddInvoiceLine');
  await p.locator('#gcInvoiceForm [name=description]').last().fill('Second row');
  await p.locator('#gcInvoiceForm [name=unit_price]').last().fill('1.005');
  assert.equal(await txt('#gcInvoiceTotal'),'2.02');
  assert.equal(await txt('[data-invoice-hundred]'),'$100 = 168,750 IQD');
  await invoiceField('iqd_exchange_rate').fill('168750');
  assert.equal(await txt('#gcInvoiceTotalIQD'),'—');
  await click('#gcSaveInvoice');
  assert.match(await txt('#gcInvoiceMsg'),/per dollar/);
  assert.equal(invoiceWrites.length,0);
  await invoiceField('iqd_exchange_rate').fill('1687.5');
  assert.equal(await txt('#gcInvoiceTotalIQD'),'3,409 IQD');
  const [printPage]=await Promise.all([p.waitForEvent('popup'),click('#gcSaveInvoice')]);
  await printPage.locator('main.gc-classic').waitFor();
  assert.equal(await printPage.locator('html').getAttribute('lang'),'en');
  assert.equal(invoiceWrites.length,1);
  assert.equal(invoiceWrites[0].data.subtotal,2.02);
  assert.equal(invoiceWrites[0].data.iqd_exchange_rate,1687.5);
  assert.equal(invoiceWrites[0].data.market_rate_id,'market-id');
  assert.ok(await loc('#gcSaveInvoice').isDisabled());
  await printPage.close();
  await click('#gcInvoiceModal [data-invoice-close]');

  await click('#gcCashToggle');
  await loc('#gcCashBranch').selectOption('hawler');
  await loc('#gcCashCurrency').selectOption('IQD');
  await loc('#gcCashForm [name=amount]').fill('168750');
  await loc('#gcCashFx').fill('168750');
  await click('#gcCashSave');
  assert.match(await txt('#gcCashStatus'),/exchange rate/);
  assert.equal(cash.length,0);
  await loc('#gcCashBranch').selectOption('dubai');
  await loc('#gcCashForm [name=amount]').fill('150');
  await loc('#gcCashFx').fill('0');
  await click('#gcCashSave');
  assert.match(await txt('#gcCashStatus'),/exchange rate/);
  assert.equal(cash.length,0);
  await loc('#gcCashFx').fill('3.67');
  failReadback=true;
  let releaseWrite, notifyStarted;
  const pendingWrite = new Promise(resolve => { releaseWrite = resolve; });
  const writeStarted = new Promise(resolve => { notifyStarted = resolve; });
  await p.route('**/rest/v1/ledger_cash_entries*', async route => {
    if (route.request().method() === 'POST') {
      notifyStarted();
      await pendingWrite;
    }
    await route.fallback();
  });
  await loc('#gcCashSave').evaluate(button=>{button.click();button.click()});
  await writeStarted;
  await lang('ar');
  assert.ok(await loc('#gcCashSave').isDisabled(), 'Language changes must not interrupt a pending cash entry');
  assert.equal(await loc('#gcCashForm [name=amount]').inputValue(), '150');
  releaseWrite();
  await loc('#gcCashStatus button').waitFor();
  assert.match(await txt('#gcCashStatus'), /[ء-ي]/);
  await lang('en');
  assert.equal(await txt('#gcCashStatus button'), 'Refresh balances');
  assert.ok(await loc('#gcCashSave').isDisabled(), 'A recorded entry stays locked after a language switch');
  assert.equal(cash.length,1);
  assert.equal(cash[0].branch,'dubai');
  assert.equal(cash[0].currency,'AED');
  assert.equal(cash[0].amount,150);
  assert.equal(cash[0].recorded_by,staffProfile().id);
  assert.equal(cash[0].fx_rate_to_usd,1/3.67);
  failReadback = false;
  await click('#gcCashStatus button');
  await loc('#gcCashSave:enabled').waitFor({state:'attached'});
  assert.equal(cash.length,1);
  await p.evaluate(()=>window.gcStaffLoadTab('settings'));
  await loc('#profileForm').waitFor();
  assert.equal(await loc('#view').getAttribute('lang'),null);
  assert.equal(await loc('#view').getAttribute('dir'),null);
  assert.deepEqual(errors,[]);
  await context.close();

  // Opening a register row uses the exact account key, including a numeric
  // walk-in label. An advance before the first shipment is still printable.
  const lookups=[];
  let missing=true;
  const snapshot=()=>missing ? {...mock,cargo_accounts:null} : mock;
  const second=await staffPage(browser,{tab:'finance',width:360,overrides:{
    'fn:finance-control':snapshot,'fn:finance-control/':snapshot,
    'fn:cargo-loads':(url,request)=>{
      if(url.searchParams.get('view')!=='account') return cargoLoadsMock(url,request);
      const key=url.searchParams.get('key');
      lookups.push([key,url.searchParams.get('code')]);
      const row=mock.cargo_accounts.find(x=>x.customer_key===key);
      if (!row) return {ok:false};
      return {ok:true,customer:{key,name:row.customer_label,gc_code:row.gc_code},
        balance:{...row,payments:row.paid_usd?1:0},fx_iqd_per_usd:1500,
        lines:row.lines?[{id:'g',load_id:'shipment-1',load_code:'L-42',item_type:'Fixture',boxes:1,payment_status:'unpaid'}]:[],
        payments:row.paid_usd?[{id:'payment-1',received_on:'2026-12-15',amount:row.paid_usd,currency:'USD',amount_usd:row.paid_usd,method:'transfer'}]:[]};
    }
  }});
  const account=second.page;
  account.setDefaultTimeout(10000);
  await account.locator('[data-balances-retry]').waitFor();
  assert.equal(await account.locator('[data-balance-summary]').count(),0);
  missing=false;
  await account.locator('[data-balances-retry]').click();
  await account.locator('#finCustomerFilter').selectOption('credit');
  await account.locator('[data-balance-open]').click();
  await account.locator('.gco-account-totals').waitFor();
  assert.deepEqual(lookups,[['example-b',null]]);
  assert.match(await account.locator('.gco-kpi-clear').innerText(),/1\.50/);
  assert.equal(await account.locator('[data-pay],[data-inv-load],[data-history="goods"]').count(),0);
  assert.equal(await account.locator('[data-history="payments"] tbody tr').count(),1);
  const statement=await account.evaluate(()=>{
    window.print=()=>{
      window.__statementPrinted=true;
      window.dispatchEvent(new Event('afterprint'));
    };
    document.querySelector('[data-print]').click();
    const sheet=document.querySelector('#gcoPrintSheet');
    return [sheet.querySelector('.gco-inv-sum .due b').textContent,sheet.querySelectorAll('.gco-inv-pay tbody tr').length];
  });
  assert.deepEqual(statement,['1.50$',1]);
  // A phone may still show its print preview here: the sheet leaves at the next touch.
  // The preview waits for the logo and two animation frames. Measure the
  // mobile touch grace period from print(), not from creation of the sheet.
  await account.waitForFunction(()=>window.__statementPrinted===true);
  await account.waitForTimeout(700);
  assert.equal(await account.locator('#gcoPrintSheet').count(),1);
  await account.locator('[data-back]').click();
  await account.locator('#gcoPrintSheet').waitFor({state:'detached'});
  await account.locator('[data-load-directory]').waitFor();
  await account.evaluate(()=>window.gcStaffLoadTab('finance',true));
  await account.locator('#finCustomerFilter').selectOption('noCode');
  await account.locator('[data-balance-open]').click();
  await account.locator('.gco-account-totals [dir=ltr]').first().waitFor();
  await account.locator('[data-pay]').waitFor();
  await account.evaluate(()=>window.gcStaffLoadTab('shipments',true));
  await account.locator('[data-pay]').waitFor();
  assert.deepEqual(lookups.slice(1),[['4321',null],['4321',null]]);
  assert.deepEqual(second.errors,[]);
  await second.context.close();
  console.log('Staff finance passed across three languages, invoices, cash, ledger, reports, exports, dates, stale reads and duplicate-submit guards.');
} finally {
  await browser.close();
}
