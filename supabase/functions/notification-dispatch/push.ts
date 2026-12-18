// RFC 8292 (VAPID) with an empty signal. The push service never receives
// shipment data, a customer ID or anything supplied in a message body.
type Db={rpc:(name:string,args?:Record<string,unknown>)=>PromiseLike<{error?:unknown;data?:any}>}
const binary=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
const b64=(a:Uint8Array)=>btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const encode=(v:unknown)=>b64(new TextEncoder().encode(JSON.stringify(v)))
export function pushTarget(value:unknown):URL|undefined {
  if(typeof value!=='string'||value.length<45||value.length>1800||/[\s\\#]/.test(value))return
  let url:URL
  try{url=new URL(value)}catch{return}
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.href!==value)return
  if(url.hostname==='fcm.googleapis.com'&&!url.search&&/^\/(?:fcm\/send|wp)\/[A-Za-z0-9:_=-]+$/.test(url.pathname))return url
  if(url.hostname==='updates.push.services.mozilla.com'&&!url.search&&/^\/wpush\/v[12]\/[A-Za-z0-9_=-]+$/.test(url.pathname))return url
  if(url.hostname==='web.push.apple.com'&&!url.search&&/^\/[A-Za-z0-9_=-]+$/.test(url.pathname))return url
  if(/^[a-z0-9-]{1,63}\.notify\.windows\.com$/.test(url.hostname)&&url.pathname==='/w/'&&/^\?token=[A-Za-z0-9%_+=./-]+$/.test(url.search))return url
}
export async function pushKey(){
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  return {
    p_public:b64(new Uint8Array(await crypto.subtle.exportKey('raw',keys.publicKey))),
    p_material:JSON.stringify({
      private:b64(new Uint8Array(await crypto.subtle.exportKey('pkcs8',keys.privateKey))),
      wrap:b64(crypto.getRandomValues(new Uint8Array(32)))
    })
  }
}
async function signal(job:{endpoint:string;private:string;publicKey:string},post:typeof fetch){
  const target=pushTarget(job.endpoint)
  if(!target)return 'invalid'
  if(!/^B[A-Za-z0-9_-]{86}$/.test(job.publicKey))return 'retry'
  const key=await crypto.subtle.importKey('pkcs8',binary(job.private),{name:'ECDSA',namedCurve:'P-256'},false,['sign'])
  const claims={aud:target.origin,exp:Math.floor(Date.now()/1000)+600,sub:'https://globallcloud.com/'}
  const token=encode({typ:'JWT',alg:'ES256'})+'.'+encode(claims)
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(token))
  const auth='vapid t='+token+'.'+b64(new Uint8Array(sig))+', k='+job.publicKey
  const response=await post(target.href,{method:'POST',body:new Uint8Array(0),redirect:'error',credentials:'omit',
    signal:AbortSignal.timeout(6200),headers:{Authorization:auth,TTL:'180',Urgency:'normal',Topic:'gc-account-update'}})
  await response.body?.cancel().catch(()=>{})
  return response.ok?'accepted':[404,410].includes(response.status)?'expired':'retry'
}
export async function deliverPush(db:Db,post=fetch){
  // Do not affect other channels on a temporary outage. Only a fresh lease
  // can open an address or acknowledge it. Never log provider URLs or errors.
  try{
    const batch=await db.rpc('gc_push_reserve')
    if(batch.error)return
    if(batch.data?.provision===true){
      await db.rpc('gc_push_provision',await pushKey())
      return
    }
    if(!Array.isArray(batch.data?.rows))return
    const jobs=batch.data.rows.slice(0,12)
    const consume=async()=>{
      while(jobs.length){
        const job=jobs.shift()
        if(!job?.id||!job.lease)continue
        const ref={p_id:job.id,p_lease:job.lease}
        try{
          const record=await db.rpc('gc_push_open',ref)
          if(record.error||!record.data)continue
          const p_state=await signal(record.data,post).catch(()=>'retry')
          await db.rpc('gc_push_finish',{...ref,p_state})
        }catch{/* The lease expires automatically. */}
      }
    }
    await Promise.all([consume(),consume(),consume(),consume()])
  }catch{/* A missed worker interval is visible through the heartbeat. */}
}
