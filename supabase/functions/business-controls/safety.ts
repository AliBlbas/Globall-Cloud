// Public Actions metadata only. A manual repair must never be mistaken for
// evidence that the next scheduled run will start. No tokens or URLs are returned.
type Job = 'backup.yml' | 'production-domain-watch.yml'
type Sample = {id:number; at:string; state:'running'|'passed'|'failed'}
type Entry = {previous?:Sample; last?:Sample}
const recent = new Map<Job,{until:number; data:Entry}>()
export async function scheduled(file:Job,fetcher=fetch, now=Date.now()):Promise<Entry|null> {
  const cached=recent.get(file)
  if (fetcher===fetch && cached && cached.until>now) return cached.data
  try {
    const url='https://api.github.com/repos/AliBlbas/Globall-Cloud/actions/workflows/'+file+
      '/runs?event=schedule&branch=Product&per_page=5'
    const response=await fetcher(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{Accept:'application/vnd.github+json','User-Agent':'Globall-Cloud-Operations'}})
    if (!response.ok) return null
    const runs=(await response.json()).workflow_runs
    if (!Array.isArray(runs)) return null
    const rows:Sample[]=[]
    for (const run of runs) {
      if (run.path!=='.github/workflows/'+file || run.head_branch!=='Product'||run.event!=='schedule'||
        !Number.isSafeInteger(run.id)||run.id<1||typeof run.created_at!=='string'||
        !Number.isFinite(Date.parse(run.created_at))||Date.parse(run.created_at)>now+300000||
        !['completed','in_progress','queued','pending','waiting','requested'].includes(run.status)) return null
      rows.push({id:run.id,at:new Date(run.created_at).toISOString(),state:run.status==='completed'?
        run.conclusion==='success'?'passed':'failed':'running'})
    }
    rows.sort((a,b)=>b.at.localeCompare(a.at)||b.id-a.id)
    const data={last:rows[0],previous:rows[1]}
    if(fetcher===fetch)recent.set(file,{until:now+300000,data})
    return data
  } catch {return null}
}
