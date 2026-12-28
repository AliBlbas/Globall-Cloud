import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// npm run build, then PLAYWRIGHT_PACKAGE=<playwright package dir> node tests/e2e/staff-context-chain.mjs
// All backend replies are fixtures; no real accounts, writes, or credentials.
const packageRoot=process.env.PLAYWRIGHT_PACKAGE
if (!packageRoot) throw new Error('PLAYWRIGHT_PACKAGE is required')
const engine=process.env.GC_BROWSER_ENGINE==='webkit'?'webkit':'chromium'
const { [engine]:launcher }=await import(pathToFileURL(path.resolve(packageRoot,'index.mjs')).href)
const assets=fileURLToPath(new URL('../../public/',import.meta.url))
const browser=await launcher.launch({
  ...(engine==='chromium' && process.env.GC_CHROMIUM_EXECUTABLE ? {executablePath:process.env.GC_CHROMIUM_EXECUTABLE} : {}),
  ...(engine==='chromium' ? {args:['--no-sandbox','--disable-dev-shm-usage']} : {}),headless:true
})
const id='00000000-0000-4000-8000-000000000099', other='00000000-0000-4000-8000-000000000088'
const shipment={id,tracking_id:'GC-CHAIN-FIXTURE',customer_gc_code:'GC-1001',customer_name:'Chain fixture',status:'in_transit',origin_warehouse:'Dubai',destination_warehouse:'Erbil',route:'Dubai → Erbil',created_at:'2026-12-16T09:00:00Z'}
const run=[]
const widthLabel=()=>Number(process.env.GC_TEST_WIDTH || 390)
try {
 for(const role of ['admin','operations']){
 const width=Number(process.env.GC_TEST_WIDTH || 390)
 const ctx=await browser.newContext({viewport:{width,height:812},isMobile:true,hasTouch:true,serviceWorkers:'block'})
 const page=await ctx.newPage()
 const writes=[]
 await page.route('http://127.0.0.1:8171/**',async r=>{
  const u=new URL(r.request().url()), file=path.join(assets,u.pathname)
  const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'}
  try{await r.fulfill({contentType:types[path.extname(file)]??'application/octet-stream',body:await fs.readFile(file)})}catch{await r.fulfill({status:404,body:'Not found'})}
 })
 await page.addInitScript({content:`(() => {window.__chainCalls=[];const row=${JSON.stringify(shipment)};window.supabase={createClient:()=>({from:()=>({select:()=>({eq:(column,value)=>({maybeSingle:async()=>{window.__chainCalls.push([column,value]);return {data:row[column]===value?row:null}}})})}),rpc:async(name,args)=>{window.__chainCalls.push([name,args.p_shipment_id]);return {data:[{event_type:"shipment_created",source_table:"shipments",source_id:row.id,payload:{},occurred_at:row.created_at},{event_type:"invoice",source_table:"shipment_invoices",source_id:"test-invoice",payload:{total:42},occurred_at:row.created_at}]};},auth:{getSession:async()=>({data:{session:{access_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:row.id,email:'fixture@example.invalid'}}}}),signOut:async()=>({error:null}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1',nextLevel:'aal1'}})}}})};})();`})
 await page.route('https://ahslifnthiwfkmaswjno.supabase.co/functions/v1/**',r=>{
   const u=new URL(r.request().url()), name=u.pathname.split('/')[3], kind=u.searchParams.get('kind')
   if (r.request().method()==='POST' && name!=='staff-auth-verify') writes.push(name)
   const body=name==='staff-auth-verify'?{authorized:true,staff:{id,email:'fixture@example.invalid',full_name:'Staff fixture',role,branch:'dubai',is_active:true}}:
     kind==='customers'?{items:[{id,auth_user_id:null,is_active:true}]}:
     kind==='alerts'?{items:[{id,title:'ناردنی مانیفێستی ستاف',body:'ئاگادارییەکی ساختەی درێژ بۆ تاقیکردنەوەی خوێندنەوە لە مۆبایل',read_by:[]},
       {id:other,title:'ئاگاداریی دووەم',body:'ستاف',read_by:[]}]}:
     kind==='shipment'?{shipment,events:[],packages:[],cargo_items:[],receipts:[]}:
     kind==='invoice_options'?{items:[shipment,{id:other,customer_name:'Other shipment'}],exchange_rate_usd_iqd:1680}:
     name==='finance-control'?{transactions:[],customers:[],company_costs:[],summary:{}}:{items:[]}
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)})
 })
 await page.goto('http://127.0.0.1:8171/staff-os-v5.html?staff_login=success')
 await page.locator('#gcStaffMobileDock').waitFor({timeout:20000})
 // Both roles see alerts. The unlinked-account feed is reserved for super admins.
 // Follow the mobile dashboard's notice to reveal the follow-up panel.
 await page.locator('.ws-notice').click()
 const followups=page.locator('#view .gc-followup-action')
 await followups.first().waitFor()
 assert.equal(await followups.count(),2)
 assert.deepEqual(await followups.evaluateAll(rows=>rows.map(row=>row.dataset.focusAlert).sort()),[id,other].sort())
 await page.waitForFunction(()=>Array.from(document.styleSheets).some(s=>s.href?.includes('gc-staff-command-deck-20261023.css')))
 for(const row of await followups.all()) {
   const layout=await row.evaluate(el=>({row:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,text:el.querySelector('.gc-followup-copy').getBoundingClientRect().width,display:getComputedStyle(el).display}))
   assert(layout.text>=layout.row*0.65 && layout.height<165 && layout.display==='flex', JSON.stringify({engine,width,role,...layout}))
 }
 await followups.filter({hasText:'ناردنی مانیفێستی ستاف'}).click()
 await page.locator('#gcDubaiAlertFilter').waitFor()
 const nav=page.locator('#gcStaffMobileDock')
 assert.equal(await nav.locator('[data-mobile-tab=finance]').count(),role==='admin'?1:0)
 assert.equal(await nav.locator('[data-mobile-tab=alerts]').count(),0)
 await nav.locator('[data-mobile-tab=requests]').click()
 await page.locator('.gc-request-switch').getByText('ئاگادارییەکان',{exact:true}).click()
 await page.locator('#gcDubaiAlertFilter').waitFor()
 assert.equal(await nav.locator('[data-mobile-tab=requests]').getAttribute('aria-current'),'page')
 await page.locator('.gc-request-switch').getByText('داواکارییەکان',{exact:true}).click()
 await page.locator('.gc-request-switch [aria-current="page"]').filter({hasText:'داواکارییەکان'}).waitFor()
 if(role==='admin'){
   await nav.locator('[data-mobile-tab=finance]').click()
   await page.locator('#financeSearch').waitFor()
   assert.equal(await page.locator('.gc-request-switch').count(),0)
 }
 await page.waitForFunction(()=>typeof window.gcOpenStaffWorkflowChain==='function')
 await page.evaluate(shipmentId=>window.gcOpenStaffWorkflowChain({shipmentId}),id)
 assert.deepEqual((await page.evaluate(()=>window.__chainCalls)).slice(-2),[['id',id],['get_staff_workflow_chain',id]])
 await page.getByRole('button',{name:'وردەکاریی ئەم بارە',exact:true}).click()
 await page.locator('.shipment-command-banner').waitFor()
 await page.getByRole('button',{name:'زنجیرەی ئەم بارە',exact:true}).click()
 await page.locator('#gcChainResult .gc-chain-actions').waitFor()
 if(role==='admin'){
   await page.getByRole('button',{name:'فاتورەی ئەم بارە',exact:true}).click()
   const select=page.locator('#gcInvoiceModal select[name=shipment_id]')
   await page.waitForFunction(id=>document.querySelector('#gcInvoiceModal select[name=shipment_id]')?.value===id,id)
   assert.equal(await select.locator('option').count(),2)
   assert.equal(await select.inputValue(),id)
   await page.evaluate(shipmentId=>{window.gcInvoiceForShipment(shipmentId)},'not-authorized-fixture')
   await page.waitForFunction(()=>document.getElementById('gcInvoiceMsg')?.textContent.includes('ڕێپێدراوەکاندا نییە'))
   assert(await page.locator('#gcSaveInvoice').isDisabled())
 } else {
   assert.equal(await page.getByRole('button',{name:'فاتورەی ئەم بارە',exact:true}).count(),0)
   assert.equal(await page.locator('#gcChainResult').getByText('test-invoice',{exact:false}).count(),0)
 }
 assert.deepEqual(writes,[])
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await ctx.close();run.push(role)
 }
 console.log('Mobile navigation and same-shipment chain passed:',engine,widthLabel(),run)
} finally {await browser.close()}
