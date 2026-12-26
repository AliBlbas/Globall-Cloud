// Authenticated finance, synthetic invoice data, exact read endpoint only.
import assert from 'node:assert/strict';
import {launchStaffBrowser,staffPage,setSiteLanguage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const invoice={id:'a1111111-1111-4111-8111-111111111111',shipment_id:'b1111111-1111-4111-8111-111111111111',
 invoice_number:'FICTIONAL-101',bill_to_name:'Example Express',bill_to_address:'Fictional city',customer_mobile:'00000000000',customer_mobile2:'00000000001',
 status:'issued',currency:'USD',total:201.25,total_iqd:340113,paid_total:99,box_count:14,line_items:[]};
let exact={...invoice}, calls=[];
try{
 const {page:p,context,errors}=await staffPage(browser,{tab:'finance',width:390,overrides:{
   'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'accountant',branch:'all'}},
   'fn:logistics-control-plane':(url,request)=>{
     if(request.method()!=='GET')throw Error('Unexpected mutation');
     const kind=url.searchParams.get('kind');
     if(kind==='invoice_label'){calls.push(url.searchParams.get('invoice_id'));return {kind,invoice:exact,customer_gc_code:'GC-907',customer_name:'Example Express'}}
     if(kind==='invoices')return {items:[invoice,{...invoice,id:'a2222222-2222-4222-8222-222222222222',status:'void'}]};
     return {items:[]};
   },
   'fn:finance-control':()=>({transactions:[],summary:{},company_costs:[],customers:[]}),
   'fn:finance-control/':()=>({transactions:[],summary:{},company_costs:[],customers:[]}),
 }});
 p.setDefaultTimeout(15000);
 const modal=p.locator('#gcInvoiceModal');
 const view=async()=>{await p.locator('[data-gc-invoice-view="'+invoice.id+'"]').click();await modal.locator('[data-invoice-local-labels]').click()};
 const prepare=async()=>{await view();await modal.locator('[data-delivery-confirm]').waitFor()};
 await p.evaluate(()=>{window.print=()=>{window.printed=(window.printed||0)+1}});
 await prepare();
 assert.deepEqual(calls,[invoice.id]);
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),true);
 assert.equal(await modal.locator('.gcdl-amount').count(),1);
 assert.match(await modal.locator('.gcdl-amount').innerText(),/340,113 IQD/);
 assert.match(await modal.locator('.gcdl-amount').innerText(),/201.25 USD/);
 assert.doesNotMatch(await modal.locator('.gcdl-label').first().innerText(),/00000000001/);
 assert.doesNotMatch(await modal.locator('.gcdl-amount').innerText(),/102.25/);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 await modal.locator('[data-delivery-confirm]').check();
 await modal.locator('[data-delivery-paper-ref]').fill('FICTIONAL-101');
 await modal.locator('[data-delivery-actual-count]').fill('14');
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),true,'no contacts confirmed');
 await modal.locator('[data-delivery-contact="0"]').check();
 assert.doesNotMatch(await modal.locator('.gcdl-phones').first().innerText(),/00000000001/);
 await modal.locator('[data-delivery-contact="1"]').check();
 assert.match(await modal.locator('.gcdl-label').first().innerText(),/00000000001/);
 await modal.locator('[data-delivery-paper-ref]').fill('FICTIONAL-OTHER');
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),true);
 await modal.locator('[data-delivery-paper-ref]').fill('FICTIONAL-101');
 await modal.locator('[data-delivery-actual-count]').fill('4');
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),true);
 await modal.locator('[data-delivery-actual-count]').fill('14');
 await modal.locator('[data-delivery-print]').click();
 const sheet=p.locator('#gcDeliverySheet'), labels=sheet.locator('.gcdl-label');
 assert.equal(await labels.count(),14);
 const codes=await labels.evaluateAll(nodes=>nodes.map(n=>n.dataset.deliveryCode));
 assert.equal(new Set(codes).size,14);
 assert.ok(codes.every(c=>/^LDEL-\d{42}$/.test(c)));
 assert.equal(await sheet.locator('.gcdl-amount').count(),1);
 assert.equal(await labels.first().locator('.gcdl-amount').count(),1);
 assert.equal(await sheet.locator('svg').count(),28);
 assert.equal(await p.evaluate(()=>window.printed),1);
 if(process.env.GC_LABEL_PDF&&process.env.GC_BROWSER_ENGINE!=='webkit'){
   await p.pdf({path:process.env.GC_LABEL_PDF,preferCSSPageSize:true,printBackground:true});
 }
 await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 assert.equal(await sheet.count(),1,'early afterprint must preserve the print copy');
 await p.evaluate(()=>window.dispatchEvent(new Event('pointerdown')));
 assert.equal(await sheet.count(),0);
 await modal.locator('[data-delivery-print]').click();
 assert.deepEqual(await labels.evaluateAll(nodes=>nodes.map(n=>n.dataset.deliveryCode)),codes,'same saved invoice reprints same IDs');
 await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 await modal.locator('[data-invoice-close]').first().click();
 // A void invoice must never offer this action.
 await p.locator('[data-gc-invoice-view="a2222222-2222-4222-8222-222222222222"]').click();
 assert.equal(await modal.locator('[data-invoice-local-labels]').count(),0);
 await modal.locator('[data-invoice-close]').first().click();
 // Never use a stale history total or invent missing carton's count.
 exact={...invoice,total:null};
 await view();await p.waitForFunction(()=>document.querySelector('[data-delivery-message]')?.textContent.includes('پێویستن'));
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),true);
 await modal.locator('[data-invoice-close]').first().click();
 exact={...invoice,box_count:0};
 await view();await p.waitForFunction(()=>document.querySelector('[data-delivery-message]')?.textContent.includes('پێویستن'));
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),true);
 await modal.locator('[data-invoice-close]').first().click();
 exact={...invoice,total:99,total_iqd:null,box_count:2};
 await setSiteLanguage(p,'en');await prepare();
 assert.match(await modal.locator('.gcdl-amount').innerText(),/99.00 USD/);
 assert.doesNotMatch(await modal.locator('.gcdl-amount').innerText(),/IQD/);
 assert.deepEqual(errors,[]);
 await context.close();
 console.log('Local labels: exact saved invoice, 14 unique stable references, total only on first, no payment/dispatch writes, no phantom total/cartons, invoice permission and receipt distinction.');
}finally{await browser.close()}
