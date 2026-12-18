// Offline only. The supplied transport never connects to the network.
import {providerConfig,phaseText,refreshStages,processWhatsApp} from '../supabase/functions/notification-dispatch/stages.ts'
import {handle} from '../supabase/functions/business-controls/rules.ts'
type Row=Record<string,any>
const check=(value:unknown,label='check')=>{if(!value)throw Error(label)}
const env:Row={META_ACCESS_TOKEN:'synthetic-not-live',META_PHONE_NUMBER_ID:'123456789',META_APP_SECRET:'example',
  META_WEBHOOK_VERIFY_TOKEN:'sample',GC_WA_STAGE_TEMPLATE:'stage_update',GC_WA_STAGE_LANGUAGE:'en_US',GC_WA_STAGE_ENABLED:'true'}
const config=providerConfig(k=>env[k])
const flags={...config.flags,checked_at:new Date().toISOString(),healthy:true}
const actor='00000000-4444-4444-8444-000000000001',directory='00000000-4444-4444-8444-000000000002'
const item={id:actor,event_key:'gc-stage:example',customer_user_id:actor,payload:{body:'PRIVATE',media_url:'PRIVATE'},recipient:'PRIVATE'}
const stage={result:'stage',phone:'9647500000123',locale:'ckb',source:'cargo',reference:'DXB-123',stage:'erbil'}
const auth={id:actor,phone_confirmed_at:'2026-12-17',phone:'9647500000123'}
Deno.test('Worker readiness requires separate activation, approved template settings and signed webhooks',async()=>{
  check(config.ready)
  for(const key of Object.keys(env)){
    const partial=providerConfig(k=>k===key?undefined:env[k])
    check(!partial.ready,key)
  }
  const state:Row[]=[]
  const db={rpc:(name:string)=>{state.push({name});return {data:0}},
    from:()=>({upsert:(data:Row)=>{state.push(data);return {error:null}}})}
  const off=providerConfig(()=>undefined)
  check(await refreshStages(db,off));check(state.length===1&&state[0].enabled===false)
  check(await refreshStages(db,config));check(state.length===3&&state[1].name==='gc_wa_refresh')
  check(!/synthetic|123456789|sample|stage_update/.test(JSON.stringify(state)))
})
Deno.test('Only verified current status can produce a single template parameter',async()=>{
  const texts=['کۆگا','المستودع','Cargo']
  for(const [i,locale] of ['ckb','ar','en'].entries())check(phaseText({...stage,locale}).includes(texts[i]))
  check(!phaseText({...stage,reference:'<img src=PRIVATE>'}).includes('PRIVATE'))
  const log:Row[]=[]
  let next:Row=stage
  const db={auth:{admin:{getUserById:()=>({data:{user:auth}})}},rpc:(name:string,data:Row)=>{
    log.push({name,...data});return {data:name==='gc_wa_prepare'?next:'sent'}
  }}
  let sent=0
  const transport:typeof fetch=async(url,options)=>{
    sent++
    check(String(url)==='https://graph.facebook.com/v23.0/123456789/messages')
    const body=JSON.parse(String(options?.body))
    check(body.to===stage.phone && body.type==='template'&&body.template.components.length===1)
    check(body.template.components[0].parameters[0].text===phaseText(stage)&&!JSON.stringify(body).includes('PRIVATE'))
    return Response.json({messages:[{id:'mid-1'}]})
  }
  check(await processWhatsApp(db,item,config,transport)==='sent')
  check(sent===1&&log[0].p_verified===auth.phone&&log[1].p_message==='mid-1'&&log[1].p_result==='accepted')
  for(const result of ['cancelled','deferred','skip','failed','sent']){
    next={result}
    check(await processWhatsApp(db,item,config,transport)===result)
  }
  check(sent===1)
  next=stage
  for(const [code,expect] of [[429,'retry'],[400,'rejected'],[500,'unknown'],[200,'unknown'],[0,'unknown']] as const){
    await processWhatsApp(db,item,config,async()=>{
      if(!code)throw Error('lost acknowledgement')
      return Response.json({error:'PRIVATE'},{status:code})
    })
    check(log.at(-1)?.p_result===expect && !JSON.stringify(log).includes('PRIVATE'))
  }
})
Deno.test('Customer opt-in is bound to the session and denied if inactive or stale. Opt-out stays available.',async()=>{
  const requests:Row[]=[]
  let heartbeat:Row=flags,role=''
  const db={
    auth:{getUser:()=>({data:{user:auth}})},
    from:(table:string)=>{
      const q:Row={select:()=>q,eq:()=>q,maybeSingle:()=>({data:table==='staff'?(role?{role,id:actor,is_active:true}:null):
        table==='customer_directory'?{id:directory,is_active:true}:heartbeat})}
      return q
    },
    rpc:(name:string,args:Row)=>{requests.push({name,...args});return {data:{history:[]}}}
  }
  const call=async(data:Row,action='wa_consent')=>handle(new Request('https://example.org',{method:'POST',
    headers:{origin:'https://globallcloud.com',authorization:'Bearer synthetic','content-type':'application/json'},
    body:JSON.stringify({action,data})}),()=>db)
  const input={enable:true,digits:'0123',consent:'stages-v1',language:'ar',p_actor:directory,p_verified:'PRIVATE',phone:'PRIVATE'}
  check((await call(input)).ok)
  check(requests[0].p_actor===actor&&requests[0].p_customer===directory&&requests[0].p_verified===auth.phone)
  check(!JSON.stringify(requests[0]).includes('PRIVATE'))
  for(const patch of [{language:'xx'},{consent:'yes'},{enable:'yes'},{digits:'bad'}]){
    check((await call({...input,...patch})).status===400)
  }
  role='super_admin'
  check((await call(input)).status===403)
  role=''
  for(const patch of [{enabled:false},{webhook:false},{provider:false},{template:false},{healthy:false},
    {checked_at:'2021-02-01'},{checked_at:'invalid'}]){
    heartbeat={...flags,...patch}
    check((await call(input)).status===503)
    check((await call({enable:false,prior:directory})).ok)
    const response=await (await call({},'wa_status')).json()
    check(!response.ready&&response.ok&&!('provider' in response))
  }
})
