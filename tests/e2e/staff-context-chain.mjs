import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// npm run build, then PLAYWRIGHT_PACKAGE=<playwright package dir> node tests/e2e/staff-context-chain.mjs
// All backend replies are fixtures; no real accounts, writes, or credentials.
const packageRoot=process.env.PLAYWRIGHT_PACKAGE
if (!packageRoot) throw new Error('PLAYWRIGHT_PACKAGE is required')
const engine=process.env.GC_BROWSER_ENGINE==='webkit'?'webkit':'chromium'
const { [engine]: launcher }=await import(pathToFileURL(path.resolve(packageRoot,'index.mjs')).href)
const assets=fileURLToPath(new URL('../../public/',import.meta.url))
const browser=await launcher.launch({
  ...(engine==='chromium' && process.env.GC_CHROMIUM_EXECUTABLE ? {executablePath:process.env.GC_CHROMIUM_EXECUTABLE} : {}),
  ...(engine==='chromium' ? {args:['--no-sandbox','--disable-dev-shm-usage']} : {}),headless:true
})
const id='00000000-0000-4000-8000-000000000099', other='00000000-0000-4000-8000-000000000088'
const shipment={id,tracking_id:'GC-CHAIN-FIXTURE',customer_gc_code:'GC-1001',customer_name:'Chain fixture',status:'in_transit',origin_warehouse:'Dubai',destination_warehouse:'Erbil',route:'Dubai → Erbil',created_at:'2026-12-16T09:00:00Z'}
const run=[]
try {
 for(const role of ['admin','operations']){
 const width=390
 const ctx=await browser.newContext({viewport:{width,height:812},isMobile:true,hasTouch:true,serviceWorkers:'block'})
 const page=await ctx.newPage()
 const writes=[]
 await page.route('http://127.0.0.1:8171/**',async r=>{
  const u=new URL(r.request().url()), file=path.join(assets,u.pathname)
  const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'}
  try{await r.fulfill({contentType:types[path.extname(file)]??'application/octet-stream',body:await fs.readFile(file)})}catch{await r.fulfill({status:404,body:'Not found'})}
 })
 await page.route('**/vendor/supabase*.js',r=>r.fulfill({contentType:'application/javascript',body:`window.__chainCalls=[];const row=${JSON.stringify(shipment)};window.supabase={createClient:()=>({rpc:async(name,args)=>{window.__chainCalls.push([name,args.p_lookup,args.p_by_tracking]);return {data:args.p_lookup===row.id||args.p_lookup===row.tracking_id?{shipment:row,events:[{event_type:"shipment_created",source_table:"shipments",source_id:row.id,payload:{},occurred_at:row.created_at},{event_type:"invoice",source_table:"shipment_invoices",source_id:"test-invoice",payload:{total:42},occurred_at:row.created_at}]}:null};},auth:{getSession:async()=>({data:{session:{access_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:row.id,email:'fixture@example.invalid'}}}}),signOut:async()=>({error:null}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1',nextLevel:'aal1'}})}}})};`}))
 await page.route('https://ahslifnthiwfkmaswjno.supabase.co/functions/v1/**',r=>{
   const u=new URL(r.request().url()), name=u.pathname.split('/')[3], kind=u.searchParams.get('kind')
   if (r.request().method()==='POST' && name!=='staff-auth-verify') writes.push(name)
   const body=name==='staff-auth-verify'?{authorized:true,staff:{id,email:'fixture@example.invalid',full_name:'Staff fixture',role,branch:'dubai',is_active:true}}:
     kind==='shipment'?{shipment,events:[],packages:[],cargo_items:[],receipts:[]}:
     kind==='invoice_options'?{items:[shipment,{id:other,customer_name:'Other shipment'}],exchange_rate_usd_iqd:1680}:
     name==='finance-control'?{transactions:[],customers:[],company_costs:[],summary:{}}:{items:[]}
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)})
 })
 await page.goto('http://127.0.0.1:8171/staff-os-v5.html?staff_login=success')
 await page.locator('#gcStaffMobileDock').waitFor({timeout:20000})
 const nav=page.locator('#gcStaffMobileDock')
 assert.equal(await nav.locator('[data-mobile-tab=finance]').count(),role==='admin'?1:0)
 assert.equal(await nav.locator('[data-mobile-tab=alerts]').count(),0)
 await nav.locator('[data-mobile-tab=requests]').click()
 await page.locator('.gc-request-switch').getByText('ئاگادارییەکانی دوبەی').click()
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
 assert.deepEqual((await page.evaluate(()=>window.__chainCalls)).slice(-1),[['get_staff_workflow_chain_v2',id,false]])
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
 // A manual tracking lookup uses the same scoped RPC, and a missing/forbidden
 // tracking number must clear the previous result rather than show old buttons.
 await page.evaluate(()=>window.gcOpenStaffWorkflowChain())
 const search=page.locator('#gcChainInput')
 const submit=page.locator('#gcChainForm button')
 await search.fill(shipment.tracking_id)
 await submit.click()
 await page.locator('#gcChainResult .gc-chain-actions').waitFor()
 assert.deepEqual((await page.evaluate(()=>window.__chainCalls)).slice(-1),[['get_staff_workflow_chain_v2',shipment.tracking_id,true]])
 await search.fill('NOT-AVAILABLE-FIXTURE')
 await submit.click()
 await page.locator('#gcChainResult .gc-chain-empty').filter({hasText:'بارێکی پەیوەست'}).waitFor()
 assert.equal(await page.locator('#gcChainResult .gc-chain-actions').count(),0)
 assert.equal(await page.locator('#gcChainResult .gc-chain-meta').count(),0)
 assert.deepEqual(writes,[])
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await ctx.close();run.push(role)
 }
 console.log('Mobile navigation and same-shipment chain passed:',engine,run)
} finally {await browser.close()}
