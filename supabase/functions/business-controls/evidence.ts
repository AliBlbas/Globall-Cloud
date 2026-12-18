// Private, re-encoded JPEGs only. Never take a URL, path, bucket or MIME type
// from a browser. Authorization for the parent record precedes every call here.
type Db=any
type Purpose='damage'|'delivery'|'signature'|'returned'
const pathFor=(purpose:Purpose,id:string,digest:string)=>(purpose==='delivery'?'cargo/':'')+purpose+'/'+id+'/'+digest+'.jpg'
export class PhotoError extends Error {}
function check(ok:unknown,code='invalid_photo'):asserts ok { if(!ok)throw new PhotoError(code) }
export function jpeg(base64:unknown) {
  check(typeof base64==='string'&&base64.length>=136&&base64.length<=1400000&&base64.length%4===0)
  let b:Uint8Array
  try{b=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))}catch{throw new PhotoError('invalid_photo')}
  check(b.length>=100&&b.length<=1050000&&b[0]===255&&b[1]===216&&b.at(-2)===255&&b.at(-1)===217)
  let p=2,frame=false,scan=false
  const pair=(n:number)=>b[n]*256+b[n+1]
  while(p+3<b.length){
    check(b[p++]===255)
    const tag=b[p++],len=pair(p)
    check(len>=2&&p+len<=b.length-2)
    // Camera input is redrawn on a canvas. Reject original EXIF, comments
    // and embedded thumbnails instead of saving location or device metadata.
    if(tag===0xe1||tag===0xed||tag===0xfe)throw new PhotoError('invalid_photo')
    if(tag===0xc0||tag===0xc2){
      check(len>=8&&b[p+2]===8)
      const h=pair(p+3),w=pair(p+5)
      check(h>0&&w>0&&w<=1800&&h<=1800)
      frame=true
    }
    if(tag===0xda){check(len>=6&&p+len<b.length-2);scan=true;break}
    p+=len
  }
  check(frame&&scan)
  return b
}
async function hash(b:Uint8Array) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(b))),x=>x.toString(16).padStart(2,'0')).join('')
}
async function privateBucket(db:Db,purpose:Purpose,create=false){
  const bucket=purpose==='delivery'?'warehouse-receipts':'gc-operations-evidence'
  let response=await db.storage.getBucket(bucket)
  if(!response.data&&create&&purpose!=='delivery'){
    // Provision only on the first authorized photo. A concurrent creation
    // is safe because configuration is always read back before any upload.
    await db.storage.createBucket(bucket,{public:false,fileSizeLimit:1050000,allowedMimeTypes:['image/jpeg']})
    response=await db.storage.getBucket(bucket)
  }
  check(!response.error&&response.data?.id===bucket&&response.data.public===false,'photo_unavailable')
  return db.storage.from(bucket)
}
async function readObject(store:Db,path:string,sha256:string) {
  const res=await store.download(path)
  check(!res.error&&res.data&&res.data.size<=1050000,'photo_unavailable')
  const b=new Uint8Array(await res.data.arrayBuffer())
  check(await hash(b)===sha256,'photo_unavailable')
  return b
}
export async function attach(db:Db,actor:string,key:string,subject:string,purpose:Purpose,encoded:unknown) {
  const bytes=jpeg(encoded),sha256=await hash(bytes)
  const path=pathFor(purpose,key,sha256)
  const files=await privateBucket(db,purpose,true)
  const intent=await db.from('gc_evidence_intents').insert({id:key,subject,actor,purpose,path,bytes:bytes.length,sha256})
  if(intent.error){
    check(intent.error.code==='23505','photo_unavailable')
    const row=await db.from('gc_evidence_intents').select('subject,actor,path,purpose').eq('id',key).maybeSingle()
    check(!row.error&&row.data?.actor===actor&&row.data.subject===subject&&row.data.path===path&&row.data.purpose===purpose,'conflict')
  }
  const upload=await files.upload(path,bytes,{contentType:'image/jpeg',cacheControl:'0',upsert:false})
  // A dropped response may mean the exact file is already there. Never
  // replace it. Verify the content before attaching to a signed event.
  if(upload.error||!upload.data?.path)await readObject(files,path,sha256)
  return key
}
export async function preview(db:Db,id:string,subject:string,purpose:Purpose) {
  const file=await db.from('gc_evidence_intents').select('path,sha256,subject,purpose').eq('id',id).maybeSingle()
  check(!file.error&&file.data?.subject===subject&&file.data.purpose===purpose,'photo_unavailable')
  const obj=file.data
  check(obj.path===pathFor(purpose,id,obj.sha256),'photo_unavailable')
  const bytes=await readObject(await privateBucket(db,purpose),obj.path,obj.sha256)
  let raw=''
  for(let n=0;n<bytes.length;n+=16000)raw+=String.fromCharCode(...bytes.subarray(n,n+16000))
  return {image:'data:image/jpeg;base64,'+btoa(raw)}
}
