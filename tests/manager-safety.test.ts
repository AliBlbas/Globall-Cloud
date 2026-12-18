import {scheduled} from '../supabase/functions/business-controls/safety.ts'
import {dispatch} from '../supabase/functions/business-controls/rules.ts'
const check=(x:unknown)=>{if(!x)throw Error('Unexpected result')}
Deno.test('Read-only schedule health refuses manual runs, other branches, invalid times and arbitrary metadata',async()=>{
  const sample={id:108,path:'.github/workflows/backup.yml',head_branch:'Product',event:'schedule',created_at:'2026-12-18T05:00:00Z',status:'completed',conclusion:'success',private:'sensitive'}
  const get=(changes:Record<string,unknown>)=>scheduled('backup.yml', (async(url,opts)=>{
    check(String(url).endsWith('backup.yml/runs?event=schedule&branch=Product&per_page=5'))
    check(opts?.redirect==='error' && opts?.method==='GET' && Object.keys(opts?.headers||{}).length===2)
    return Response.json({workflow_runs:[{...sample,...changes}]})
  }) as typeof fetch,Date.parse('2026-12-18T09:00:00Z'))
  check((await get({}))?.last?.state==='passed')
  check((await get({status:'queued'}))?.last?.state==='running')
  check((await get({conclusion:'cancelled'}))?.last?.state==='failed')
  check(!JSON.stringify(await get({})).includes('sensitive'))
  for(const changes of [{event:'workflow_dispatch'},{id:'109'},{head_branch:'test'},{created_at:'2035-01-01'}, {created_at:'bad'}]) check(await get(changes)===null)
})
Deno.test('Staff assurance accepts only the verified owner ID',async()=>{
  let calls=0
  const db={rpc:(name:string,params:{p_actor:string})=>{calls++;check(name==='gc_staff_assurance'&&params.p_actor==='verified');return {data:null}}}
  for (const role of ['admin','warehouse','driver','finance','accountant','customer','operations','super_admin']) {
    let denied=false
    try {await dispatch(db,{id:'verified',role,branch:'all'},'assurance',{p_actor:'not-me'})}
    catch {denied=true}
    check(denied)
  }
  check(calls===1)
})
