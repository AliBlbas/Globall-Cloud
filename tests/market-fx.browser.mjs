// Built staff application on a local read-only host. Prices, identities,
// posted rate changes and receipt replies are all in-memory fixtures.
import assert from 'node:assert/strict'
import { launchStaffBrowser, setSiteLanguage, staffPage } from './harness/staff-page.mjs'
import { cargoLoadsMock, staffProfile } from './harness/mock-supabase.mjs'

const browser = await launchStaffBrowser()
const id = n => '30000000-0000-4000-8000-' + String(n).padStart(12,'0')
const shot = async (page,name) => {
  if (process.env.GC_FX_PROOF) await page.screenshot({path:process.env.GC_FX_PROOF+'/'+process.env.GC_BROWSER_ENGINE+'-'+name+'.png'})
}
const old = new Date(Date.now()-7*86400000).toISOString()
const stamp = new Date().toISOString()
const entry = (n,rate,manual=false) => ({id:id(n),rate,usd_to_iqd:rate,is_active:true,
  base_currency:'USD',quote_currency:'IQD',source:manual?'manual:fixed':'auto:TNFX/IQD',
  market_checked_at:stamp,market_set_at:old,updated_at:stamp,effective_from:old.slice(0,10)})
let active=entry(1,1687.5), offline=false, refetch=false
const writes=[]
const pricing=(url,request)=>{
  if(request.method()==='GET') return url.searchParams.get('kind')==='pricing'
    ? {rates:[],exchange_rates:[active,{...entry(0,1505),is_active:false}]} : {items:[]}
  const {action,data}=request.postDataJSON()
  writes.push({action,data})
  if(action!=='fx_update') return {error:'unexpected'}
  active=entry(2,data.usd_to_iqd,true)
  return {rate:active}
}
const fx=(_,req)=>{
  const body=req.postDataJSON()
  if(offline)return {error:'market_stale'}
  if(!body.apply)return {rate:1688.25,sell_100:168825,buy_100:168325,provider_updated_at:stamp,
    source:'auto:TNFX/IQD',erbil:{sell_100:168900,read_at:stamp},applied:false}
  writes.push(body)
  if(refetch)return {error:'fx_changed'}
  active=entry(3,1688.25)
  return {applied:true,row:active}
}
const overrides={'fn:operations-v4/':pricing,'fn:fx-refresh':fx}
async function fit(p,label) {
  const clipped=await p.locator('html, #view, #currentFx, .gc-fx-details, .gc-fx-top, #fxPreview, .gc-modal-body, #fxForm, #glModal .modal, .gc-fx-values, .modal-foot, [data-pay-form]')
    .evaluateAll(nodes=>nodes.filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+2)
      .map(n=>[n.id||n.className||n.tagName,n.clientWidth,n.scrollWidth]))
  assert.deepEqual(clipped,[],label)
}
try {
  const {page:p,errors,context}=await staffPage(browser,{tab:'pricing',width:390,overrides})
  p.setDefaultTimeout(10000)
  const current=p.locator('#currentFx')
  await current.waitFor()
  assert.match(await current.innerText(),/168,750 IQD/)
  assert.match(await current.innerText(),/1,687\.5 IQD/)
  await current.locator('summary').click()
  for(const [lang,width,expected] of [['ckb',390,'نرخی فرۆشتنی TNFX'],['ar',320,'سعر بيع الدولار'],['en',360,'TNFX selling rate'],['ckb',768,'نرخی فرۆشتنی TNFX'],['en',1366,'TNFX selling rate']]){
    await p.setViewportSize({width,height:width<350?640:844})
    await setSiteLanguage(p,lang)
    await current.getByText(expected,{exact:false}).first().waitFor()
    await fit(p,lang+width)
    await shot(p,'rate-'+lang+width)
    await p.locator('#previewFx').click()
    await p.locator('#fxPreview strong').first().waitFor()
    assert.match(await p.locator('#fxPreview').innerText(),/168,825 IQD/)
    assert.match(await p.locator('#fxPreview').innerText(),/168,900 IQD/)
    assert.equal(await p.locator('#useMarket').isEnabled(),true)
    if(lang==='en')assert.doesNotMatch(await p.locator('#fxPreview').innerText(),/[\u0600-\u06ff]/)
    await fit(p,'preview '+lang+width)
    await shot(p,'preview-'+lang+width)
    await p.locator('#gcModal .modal-head [data-close]').click()
  }
  assert.equal(writes.length,0)
  await p.setViewportSize({width:360,height:730})
  await setSiteLanguage(p,'ckb')
  await p.locator('#newFx').click()
  for(const [input,output] of [['168750','1687.5'],['١٦٨٬٧٥٠','1687.5'],['۱۶۸,۷۵۰','1687.5'],['168 825','1688.25'],['1,68,750',''],['1687.50','']]){
    await p.locator('#fxHundred').fill(input)
    assert.equal(await p.locator('#fxOne').inputValue(),output,input)
  }
  await p.locator('#fxOne').fill('168750')
  await p.locator('#saveFx').click()
  assert.equal(writes.length,0)
  await p.locator('#fxOne').fill('١٦٩٠٫٢٥')
  assert.equal(await p.locator('#fxHundred').inputValue(),'169025')
  await fit(p,'manual')
  await shot(p,'manual')
  await p.locator('#saveFx').click()
  await current.getByText('نرخی دەستی',{exact:true}).waitFor()
  assert.equal(writes.length,1)
  assert.equal(writes[0].data.usd_to_iqd,1690.25)
  assert.equal(writes[0].data.expected_id,id(1))
  offline=true
  await p.locator('#previewFx').click()
  await p.locator('#fxError').waitFor()
  assert.equal(await p.locator('#useMarket').isEnabled(),false)
  await p.locator('#gcModal .modal-head [data-close]').click()
  assert.equal(writes.length,1)
  offline=false
  refetch=true
  await p.locator('#previewFx').click()
  await p.locator('#useMarket').click()
  await p.locator('#fxError').waitFor()
  assert.equal(active.id,id(2))
  await p.locator('#gcModal .modal-head [data-close]').click()
  refetch=false
  await p.locator('#previewFx').click()
  await p.locator('#useMarket').click()
  await current.getByText(/168,825/).first().waitFor()
  assert.equal(writes.length,3)
  assert.deepEqual(writes[2],{apply:true,expected_id:id(2),expected_rate:1688.25})
  assert.deepEqual(errors,[])
  await context.close()
  console.log('✓ Desk vs bourse, five widths, three languages, Eastern digits, manual hold, failed refresh and resume.')
  active={...entry(4,1687.5),market_checked_at:old}
  const readOnly=await staffPage(browser,{tab:'pricing',width:320,overrides:{...overrides,
    'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'operations'}}}})
  await readOnly.page.locator('#currentFx .gc-fx-alert').waitFor({timeout:9500})
  assert.equal(await readOnly.page.locator('#newFx,#previewFx').count(),0)
  assert.deepEqual(readOnly.errors,[])
  await readOnly.context.close()
  const market={id:id(4),rate:1687.5,source:'auto:TNFX/IQD',checked_at:stamp}
  const tx=[]
  const cargo=await staffPage(browser,{tab:'loads-dubai',width:390,overrides:{
    'fn:cargo-loads':(url,req)=>({...cargoLoadsMock(url,req),market_fx:market})
  }})
  const cp=cargo.page
  cp.setDefaultTimeout(10500)
  await cp.locator('[data-new-load]').first().click()
  assert.equal(await cp.locator('#glNewFx').inputValue(),'1687.5')
  assert.match(await cp.locator('#glFxHelp').innerText(),/168,750/)
  await cp.locator('#glNewFx').fill('۱۶۸۸٫٢٥')
  assert.match(await cp.locator('#glFxHelp').innerText(),/168,825/)
  assert.doesNotMatch(await cp.locator('#glFxHelp').innerText(),/TNFX/)
  await cp.locator('#glNewFx').fill('168750')
  assert.doesNotMatch(await cp.locator('#glFxHelp').innerText(),/IQD|TNFX/)
  await cp.locator('#glNewFx').fill('1687.50')
  assert.match(await cp.locator('#glFxHelp').innerText(),/TNFX/)
  await fit(cp,'new load')
  await shot(cp,'load')
  await cp.locator('#glModal [data-close]').first().click()
  await cp.route('**/functions/v1/cargo-loads*',route=>{
    if (route.request().method()!=='POST')return route.fallback()
    tx.push(route.request().postDataJSON())
    return route.fulfill({status:409,headers:{'access-control-allow-origin':'*'},json:{code:'payment_fx_changed',error:'Changed'}})
  })
  const show=async value=>cp.evaluate(a=>window.gcCargoOps.account(a.customer.key,a),{
    customer:{key:'test',gc_code:'GC-TEST',name:'Example'},fx_iqd_per_usd:1680,market_fx:value,
    lines:[{load_id:'load-1',load_code:'L-1',rate_usd_per_kg:10,boxes:1,weight_kg:10,amount_usd:100,fx_iqd_per_usd:1680,payment_status:'unpaid',item_type:'Test'}],
    payments:[],balance:{billed_usd:100,paid_usd:0,payments:0,due_usd:100}})
  await show(market)
  assert.match(await cp.locator('[data-account-rate]').innerText(),/168,750/)
  await cp.locator('[data-pay]').click()
  await cp.locator('#gcoCur').selectOption('IQD')
  assert.equal(await cp.locator('#gcoFx').inputValue(),'1687.5')
  for (const bad of ['168750','16875','168.75']) {
    await cp.locator('#gcoFx').fill(bad)
    assert.ok(await cp.locator('[data-pay-form] [data-all]').isDisabled())
    await cp.locator('[data-pay-form] [type=submit]').click()
    assert.equal(tx.length,0)
  }
  await cp.locator('#gcoFx').fill('1687.5')
  await cp.locator('[data-pay-form] [data-all]').click()
  assert.equal(await cp.locator('#gcoAmt').inputValue(),'168750')
  await fit(cp,'new receipt')
  await shot(cp,'receipt')
  await cp.locator('[data-pay-form] [type=submit]').click()
  await cp.locator('[data-payment-error=payment_fx_changed]').waitFor()
  assert.equal(tx.length,1)
  assert.equal(tx[0].data.market_rate_id,id(4))
  assert.equal(tx[0].data.fx_iqd_per_usd,'1687.5')
  await cp.locator('[data-pay-form] [data-close]').click()
  await show(null)
  await cp.locator('[data-pay]').click()
  await cp.locator('#gcoCur').selectOption('IQD')
  assert.equal(await cp.locator('#gcoFx').inputValue(),'')
  assert.deepEqual(cargo.errors,[])
  await cargo.context.close()
  console.log('✓ View-only staff, overdue quote, new load, new payment, stale form and unavailable source.')
} finally {await browser.close()}
