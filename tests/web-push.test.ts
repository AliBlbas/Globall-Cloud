import {pushTarget,deliverPush,pushKey} from '../supabase/functions/notification-dispatch/push.ts'
type Row=Record<string,any>
const check=(value:unknown)=>{if(!value)throw Error('Assertion failed')}
const part=(n:string)=>Uint8Array.from(atob(n.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0))
const endpoint='https://web.push.apple.com/'+'b'.repeat(90)
Deno.test('Only known push-service endpoint formats can receive an empty signal',()=>{
  for(const host of ['web.push.apple.com/','fcm.googleapis.com/fcm/send/','updates.push.services.mozilla.com/wpush/v2/','ab.notify.windows.com/w/?token='])
    check(pushTarget('https://'+host+'a'.repeat(80))?.protocol==='https:')
  for(const target of [endpoint.replace('https','http'),endpoint+'?extra=1',endpoint+'#fragment',endpoint.replace('apple.com','apple.com.e.invalid'),
    endpoint.replace('apple.com','apple.com:444'),endpoint.replace('web.','user@web.'),'https://example.invalid/'+'b'.repeat(90),endpoint+'/../item'])
    check(!pushTarget(target))
})
Deno.test('VAPID audience and ES256 signature, empty body, no redirects, revoked devices and temporary failure',async()=>{
  const signer=await pushKey()
  const privateKey=JSON.parse(signer.p_material).private
  const publicKey=await crypto.subtle.importKey('raw',part(signer.p_public),{name:'ECDSA',namedCurve:'P-256'},true,['verify'])
  check(signer.p_public.length===87&&privateKey.length>=120&&privateKey.length<=255)
  let checks=0
  for(const [status,state] of [[201,'accepted'],[410,'expired'],[404,'expired'],[429,'retry'],[503,'retry'],[0,'retry']]){
    const completed:Row[]=[]
    const rpc=async(name:string,args:Row={})=>{
      if(name==='gc_push_reserve')return {data:{rows:[{id:'1',lease:'test'},{id:'2',lease:'denied'},{id:'3',lease:'rejected'}]}}
      if(name==='gc_push_open')return {data:args.p_id==='2'?null:{endpoint:args.p_id==='3'?'https://example.invalid':endpoint,
        private:privateKey,publicKey:signer.p_public,body:'never send',customer_id:'private'}}
      check(name==='gc_push_finish');completed.push(args);return {}
    }
    await deliverPush({rpc},async(url,init)=>{
      check(url===endpoint&&init?.method==='POST'&&init?.redirect==='error'&&init?.credentials==='omit')
      check(init?.body instanceof Uint8Array&&init.body.length===0)
      const header=new Headers(init?.headers)
      const auth=header.get('Authorization')!
      check(auth.endsWith(', k='+signer.p_public))
      const [head,body,sig]=auth.slice(8).split(',')[0].split('.')
      const data=JSON.parse(new TextDecoder().decode(part(body)))
      check(data.aud==='https://web.push.apple.com'&&data.sub==='https://globallcloud.com/'&&data.exp>Date.now()/1000)
      check(!JSON.stringify(data).includes('private')&&header.get('TTL')==='180')
      check(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,part(sig),new TextEncoder().encode(head+'.'+body)))
      checks++
      if(!status)throw Error('unreachable')
      return new Response(null,{status:Number(status)})
    })
    check(completed.length===2&&completed.find(x=>x.p_id==='3')?.p_state==='invalid'&&completed.find(x=>x.p_id==='1')?.p_state===state)
  }
  check(checks===6)
})
Deno.test('Provisioning only on a request from the worker database, no address or browser involved',async()=>{
  let count=0
  await deliverPush({rpc:async(name,args)=>{
    if(name==='gc_push_reserve')return {data:{provision:true}}
    if(name==='gc_push_provision'&&String(args?.p_public).length===87)count++
    return {}
  }},()=>{throw Error('Unexpected request')})
  check(count===1)
})
