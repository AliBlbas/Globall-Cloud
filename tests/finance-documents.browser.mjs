// Run against an isolated bundle or shipped static assets. Only same-site
// asset GETs leave Playwright. The documents use synthetic records.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {onlySiteGet,launchStaffBrowser} from './harness/staff-page.mjs';
import {customerPayload,installMocks,seedSession} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8798').origin;
const sid=n=>'00000000-4444-4444-8444-'+String(n).padStart(12,'0');
const day='2026-12-18';
const bill={id:sid(1),invoice_number:'INV-2026-0914',status:'partially_paid',receipt_no:'RC-58',
  invoice_date:day,day,due_day:'2026-12-31',total:1841.25,currency:'USD',subtotal:1775,previous_debt:75,discount:18.75,
  additional_charges:10,tax:0,paid_total:1500,paid:1500,due:341.25,credit:0,
  lines:[{description:'ناردنی کاڵا بۆ هەولێر GC-340',quantity:10,unit:'kg',unit_price:125,amount:1250},
   {description:'مستلزمات منزلية رقم 25-B / Cargo',quantity:2.5,unit:'kg',unit_price:210,amount:525}]};
const paid={id:sid(2),invoice_id:bill.id,invoice_number:bill.invoice_number,transaction_type:'payment',kind:'payment',
  status:'succeeded',amount:1500,currency:'USD',provider:'manual',method:'cash',day,paid_at:day};
const cargo={id:sid(7),amount:150000,currency:'IQD',amount_usd:100,fx_iqd_per_usd:1500,
   method:'transfer',received_on:day,day,load_code:'DXB-001'};
const payload=customerPayload();
payload.invoices=[{...bill,line_items:bill.lines},{...bill,id:sid(8),invoice_number:'INV-VOID',status:'void'}];
payload.payments=[paid,{...paid,id:sid(3),transaction_type:'refund'},{...paid,id:sid(4),status:'pending'},
  {...paid,id:sid(5),transaction_type:'adjustment'},{...paid,id:sid(6),status:'reversed'},{...paid,id:sid(9),invoice_id:sid(8)}];
payload.cargo_account={billed_usd:95,paid_usd:100,due_usd:-5,unpriced_lines:1,payments:[cargo]};
const statement={totals:[{currency:'USD',total:1841.25,paid:1500,due:341.25,credit:0},{currency:'IQD',total:102000,paid:0,due:102000,credit:0}],
  invoices:[bill,...Array.from({length:102},(_,i)=>({invoice_number:'CHINA-'+String(i+1).padStart(3,'0'),day,currency:'IQD',total:1000,paid:0,due:1000}))],
  payments:[paid],cargo:{currency:'USD',total:95,paid:100,due:0,credit:5,unpriced:1},cargo_payments:[cargo],
  moves:[{day,reference:'LONG-'+('8'.repeat(92)),kind:'customer_charge',amount:57.75,currency:'USD'}]};
const records={invoice:bill,receipt:paid,cargo_receipt:cargo,statement};
let problem=false;
const requests=[];
const service=(url,req)=>{
  if(req.method()==='GET')return {ok:true,count:0};
  const {action,data}=req.postDataJSON();
  if(action!=='financial_document')return {ok:true,more:false,rows:[],rates:[]};
  requests.push(data);
  const record=records[data.kind];
  if(!record||data.id!==(record.id||null))return {ok:false};
  return {ok:true,document:{type:data.kind,customer:'شیلان ئەحمەد',code:'GC-340',generated:'2026-12-18T10:26:00Z',
    record:problem?{...record,id:sid(999)}:record}};
};
try{
  const context=await browser.newContext({baseURL,viewport:{width:375,height:812},hasTouch:true,isMobile:true,
    reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:true,timezoneId:'Asia/Baghdad'});
  const assets=[];
  const serve=onlySiteGet(baseURL);
  await context.route('**/*',route=>{
    const r=route.request(),u=new URL(r.url());
    if(r.method()==='GET'&&u.origin===baseURL){assets.push(u.pathname);return serve(route)}
    return route.abort();
  });
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page=await context.newPage();
  page.setDefaultTimeout(20000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':payload,'fn:business-controls':service}});
  await page.goto('/#finance');
  await page.locator('#invoiceList [data-fin-detail]').first().waitFor();
  assert.equal(assets.filter(p=>/finance-pdf|pdfkit|bidi-|\.ttf/.test(p)).length,0);
  assert.equal(await page.locator('#paymentList [data-fin-pdf]').count(),1);
  assert.equal(await page.locator('#finCargo [data-fin-pdf]').count(),1);
  const fit=async()=>assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('html,#finDetail,.fin-bar,.row-item,.cargo-payments,.btn')].filter(el=>
    el.clientWidth&&el.scrollWidth-el.clientWidth>2).map(el=>[el.tagName,el.className,el.scrollWidth-el.clientWidth])),[]);
  const button=kind=>page.locator((kind==='cargo_receipt'?'#finCargo ':'')+'[data-fin-pdf='+kind+']');
  const save=async(kind,lang)=>{
    const dl=page.waitForEvent('download',{timeout:25000}).catch(()=>null);
    const n=requests.length;
    await button(kind).click();
    await page.locator('[download][href^="blob:"],[data-fin-pdf]+[role=alert]').first().waitFor();
    const issue=await page.locator('[data-fin-pdf]+[role=alert]').allTextContents();
    assert.deepEqual(issue,[],'Could not generate '+kind+' '+lang+' '+errors.join(' / '));
    const download=await dl;
    assert.ok(download,'Expected attachment');
    assert.equal(await download.failure(),null);
    const suffix=kind==='statement'?'':'-'+records[kind].id.slice(-8);
    assert.equal(download.suggestedFilename(),'Globall-Cloud-'+kind+'-'+lang+'-'+day+suffix+'.pdf');
    assert.equal(requests.length,n+1);
    assert.deepEqual(Object.keys(requests.at(-1)).sort(),['id','kind']);
    const file=await readFile(await download.path());
    assert.ok(file.length>7500);
    assert.equal(file.subarray(0,5).toString(),'%PDF-');
    assert.equal(file.subarray(-6).toString().trim(),'%%EOF');
    if(process.env.GC_SHOTS)await download.saveAs(process.env.GC_SHOTS+'/'+kind+(kind==='statement'&&!records.statement.totals.length?(records.statement.cargo?'-loads':'-credit'):'')+'-'+lang+'.pdf');
    await fit();
  };
  await page.locator('[data-fin-detail="'+sid(8)+'"]').first().click();
  assert.equal(await button('invoice').count(),0);
  await page.locator('#finDetail [value=close]').click();
  for(const [lang,width] of [['ckb',375],['ar',320],['en',800]]){
    await page.setViewportSize({width,height:844});
    await page.locator('[data-site-lang]:visible').selectOption(lang);
    await page.locator('#invoiceList [data-fin-detail]').first().click();
    await save('invoice',lang);
    await page.locator('#finDetail [value=close]').click();
    await save('statement',lang);
    await save('receipt',lang);
    if(!await page.locator('#finCargo details').getAttribute('open')&&!(await button('cargo_receipt').isVisible()))await page.locator('#finCargo summary').click();
    await save('cargo_receipt',lang);
    console.log('✓ '+lang+' real invoice, multipage statement, settled payment and FX cargo receipt downloads at '+width+'px');
  }
  // A shipment balance with no legacy invoices is a complete statement too.
  records.statement = {totals:[], invoices:[], payments:[], cargo_payments:[], moves:[],
    cargo:{currency:'USD',total:7.35,paid:0,due:7.35,credit:0,unpriced:0}};
  for (const lang of ['ar','en','ckb']) {
    await page.locator('[data-site-lang]:visible').selectOption(lang);
    await save('statement',lang);
  }
  // Receipts pre-dating the first load should produce a statement with
  // credit, with no synthetic shipment, invoice or second copy of the receipt.
  const early={...cargo,load_code:null,amount_usd:1.5,currency:'USD',amount:1.5};
  payload.cargo_lines=[];
  payload.cargo_account={lines:0,unpriced_lines:0,billed_usd:0,paid_usd:1.5,due_usd:-1.5,payment_count:1,payments:[early]};
  records.statement={totals:[],invoices:[],payments:[],moves:[],cargo:null,cargo_payments:[early]};
  await page.reload();
  await page.locator('#invoiceList [data-fin-detail]').first().waitFor();
  for (const lang of ['ar','en','ckb']) {
    await page.locator('[data-site-lang]:visible').selectOption(lang);
    await save('statement',lang);
  }
  records.statement.cargo_payments=[{...early,amount_usd:2}];
  await button('statement').click();
  await page.locator('[data-fin-pdf]+[role=alert]').waitFor();
  assert.equal(await page.locator('[download]').count(),0,'stale payment totals cannot be printed');
  await page.reload();
  await page.locator('#invoiceList [data-fin-detail]').first().waitFor();
  problem=true;
  await button('receipt').click();
  await page.locator('[data-fin-pdf]+[role=alert]').waitFor();
  assert.equal(await page.locator('[download]').count(),0);
  assert.ok(await button('receipt').isEnabled());
  assert.deepEqual(errors,[]);
  console.log('✓ No downloads for void, pending, reversed or refunded transactions or mismatched responses. PDF assets load on demand.');
  await context.close();
}finally{await browser.close();}
