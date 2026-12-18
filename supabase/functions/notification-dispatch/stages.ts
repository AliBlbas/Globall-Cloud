// Called only from the existing authorized worker. Keep provider configuration
// server-side. The one-parameter utility template must be approved in Meta.
type Db=any
type Row=Record<string,any>
type Locale='ckb'|'ar'|'en'
type Read=(key:string)=>string|undefined
const phrases:Record<string,string[]>={
  cargo:['باری کۆگا','شحنة المستودع','Cargo'],
  shipment:['بارنامە','الشحنة','Shipment'],
  received:['لە کۆگای دوبەی وەرگیرا.','تم الاستلام في مستودع دبي.','Received at the Dubai warehouse.'],
  transit:['لە ڕێگایە.','في الطريق.','In transit.'],
  hub:['گەیشتە ناوەندی گواستنەوە.','وصلت إلى مركز العبور.','Reached the transit hub.'],
  customs:['لە گومرگە.','قيد التخليص الجمركي.','At customs.'],
  arrived:['گەیشتە شوێنی مەبەست.','وصلت إلى وجهتها.','Reached its destination.'],
  erbil:['گەیشتە کۆگای هەولێر.','وصلت إلى مستودع أربيل.','Arrived at the Erbil warehouse.'],
  out:['دەرچوو بۆ گەیاندن.','خرجت للتسليم.','Out for delivery.'],
  delivered:['گەیەنرا.','تم التسليم.','Delivered.'],
}
export function phaseText(data:Row){
  const i={ckb:0,ar:1,en:2}[data.locale as Locale]
  if(!Number.isInteger(i)||!['shipment','cargo'].includes(data.source)||!Object.hasOwn(phrases,data.stage)
    ||['shipment','cargo'].includes(data.stage))throw Error('Invalid shipment stage')
  const ref=typeof data.reference==='string'&&/^[A-Za-z0-9._/-]{1,60}$/.test(data.reference)?' '+data.reference:''
  return phrases[data.source][i]+ref+' · '+phrases[data.stage][i]
}
export function providerConfig(read:Read){
  const token=(read('META_ACCESS_TOKEN')||read('WHATSAPP_ACCESS_TOKEN')||'').trim()
  const sender=(read('META_PHONE_NUMBER_ID')||read('WHATSAPP_PHONE_NUMBER_ID')||'').trim()
  const template=(read('GC_WA_STAGE_TEMPLATE')||'').trim()
  const language=(read('GC_WA_STAGE_LANGUAGE')||'').trim()
  const flags={
    provider:!!token && /^[0-9]{5,30}$/.test(sender),
    template:/^[a-z0-9_]{1,512}$/.test(template) && /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language),
    webhook:!!(read('WHATSAPP_WEBHOOK_APP_SECRET')||read('META_APP_SECRET')) &&
      !!(read('WHATSAPP_WEBHOOK_VERIFY_TOKEN')||read('META_WEBHOOK_VERIFY_TOKEN')),
    enabled:read('GC_WA_STAGE_ENABLED')==='true',
  }
  return {flags,ready:Object.values(flags).every(Boolean),token,sender,template,language}
}
type Config=ReturnType<typeof providerConfig>
export async function refreshStages(service:Db,config:Config){
  let healthy=true
  if(config.ready){
    try{
      const {data,error}=await service.rpc('gc_wa_refresh')
      healthy=!error&&Number.isSafeInteger(data)
    }catch{healthy=false}
  }
  try{
    const result=await service.from('gc_wa_health').upsert({
      ...config.flags,healthy,singleton:true,checked_at:new Date().toISOString(),
    },{onConflict:'singleton'})
    if(result.error)return false
  }catch{return false}
  return healthy
}

export async function processWhatsApp(service:Db,item:Row,config:Config,post:typeof fetch=fetch){
  const stage=String(item.event_key||'').startsWith('gc-stage:')
  let verified=null
  if(stage&&item.customer_user_id){
    const auth=await service.auth.admin.getUserById(item.customer_user_id)
    const u=auth?.data?.user
    if(auth.error||!u||u.is_anonymous||u.id!==item.customer_user_id)throw Error('Recipient unavailable')
    if(u.phone_confirmed_at)verified=u.phone||null
  }
  const first=await service.rpc('gc_wa_prepare',{p_id:item.id,p_verified:verified,p_enabled:config.ready})
  if(first.error||!first.data)throw Error('Delivery check unavailable')
  const {data}=first
  if(data.result==='legacy'&&!stage)return null
  if(['skip','failed','deferred','cancelled','sent'].includes(data.result))return data.result as string
  if(!stage||data.result!=='stage'||!config.ready||!/^[1-9][0-9]{8,14}$/.test(data.phone))throw Error('Invalid delivery')
  let outcome='unknown',message:string|null=null
  try{
    const body=phaseText(data)
    const response=await post(`https://graph.facebook.com/v23.0/${config.sender}/messages`,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
      headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json','Idempotency-Key':'gc-stage-'+item.id},
      body:JSON.stringify({messaging_product:'whatsapp',to:data.phone,type:'template',
        template:{name:config.template,language:{code:config.language},
          components:[{type:'body',parameters:[{type:'text',text:body}]}]}}),
    })
    if(response.ok){
      const id=(await response.json())?.messages?.[0]?.id
      if(typeof id==='string'&&/^[!-~]{1,512}$/.test(id)){outcome='accepted';message=id}
    }else if(response.status===429)outcome='retry'
    else if(response.status>=400&&response.status<500&&response.status!==408)outcome='rejected'
  }catch{/* Lost acknowledgement. Do not send the same message twice. */}
  const final=await service.rpc('gc_wa_finish',{p_id:item.id,p_result:outcome,p_message:message})
  // If the write failed, the 'sending' marker survives to block lease replay.
  if(final.error||!final.data)return 'uncertain'
  return String(final.data)
}
