// Exercise the shared row and private-file policy with a disposable auth
// schema. No Supabase login, factor or production session is created.
export default async function({exec,query,migr,fail,uid,uid2,assert}){
  await exec(`reset role;
    create schema if not exists private;
    create schema if not exists auth;
    create schema if not exists storage;
    create table auth.mfa_factors(user_id uuid,status text);
    create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$;
    create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
    grant usage on schema private,auth,storage to anon,authenticated;
    create table public.private_sample(owner_id uuid, memo text);
    create table storage.objects(owner_id uuid, memo text);
    create function private.is_real_authenticated_session() returns boolean language sql stable security definer set search_path=pg_catalog as $$select auth.uid() is not null and coalesce((auth.jwt()->>'is_anonymous')::boolean,false) is false$$;
    revoke all on function private.is_real_authenticated_session() from public,anon;
  `);
  for(const table of ['public.private_sample','storage.objects']){
    await exec(`insert into ${table} values ('${uid}','one'),('${uid2}','two');
      grant select,insert,update on ${table} to authenticated;
      alter table ${table} enable row level security;
      create policy sample_own on ${table} for all to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
      create policy sample_session on ${table} as restrictive for all to authenticated
      using((select private.is_real_authenticated_session())) with check((select private.is_real_authenticated_session()));`)
  }
  await migr('enforce_enrolled_mfa_sessions')
  await exec('set role anon')
  await fail('select private.is_real_authenticated_session()',/permission denied/)
  await exec('set role authenticated')
  await fail('select * from auth.mfa_factors',/permission denied/)
  const verify=async (claims,ok)=>{
    await query(`select set_config('request.jwt.claims','${JSON.stringify(claims)}',false)`)
    assert.equal((await query('select private.is_real_authenticated_session() as ok'))[0].ok,ok)
    for(const table of ['public.private_sample','storage.objects']){
      const rows=await query('select * from '+table)
      assert.deepEqual(rows.map(row=>row.owner_id),ok?[claims.sub]:[])
    }
  }
  const low={sub:uid,aal:'aal1',is_anonymous:false}
  await verify({},false)
  await verify(low,true)
  await verify({sub:uid2},true)
  await verify({...low,is_anonymous:true},false)
  await exec(`reset role; insert into auth.mfa_factors values ('${uid}','unverified'); set role authenticated;`)
  await verify(low,true)
  await exec(`reset role; update auth.mfa_factors set status='verified' where user_id='${uid}'; set role authenticated;`)
  await verify({...low,user_metadata:{aal:'aal2'}},false)
  await verify({sub:uid},false)
  await verify(low,false)
  await fail(`insert into public.private_sample values ('${uid}','blocked')`,/row-level security/)
  assert.equal((await query("update storage.objects set memo='blocked' returning *")).length,0)
  await verify({...low,aal:'aal2',is_anonymous:true},false)
  await verify({...low,sub:uid2},true)
  await verify({...low,aal:'aal2'},true)
  assert.equal((await query("update storage.objects set memo='updated' returning *")).length,1)
  await fail(`insert into storage.objects values ('${uid2}','wrong owner')`,/row-level security/)
  await exec('reset role')
  console.log('✓ Signed-in, anonymous, pending, enrolled, old session and AAL2 access on both records and private files')
}
