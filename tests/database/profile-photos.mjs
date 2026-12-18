// Local-only copy of the Storage checks. The restore role must be able to
// bring back all pre-existing files after a database restore.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const dir='supabase/migrations/';
const files=readdirSync(dir).filter(n=>n.endsWith('_private_profile_photos.sql'));
assert.equal(files.length,1);
const migration=readFileSync(dir+files[0],'utf8');
const db=new PGlite();
const me='10000000-1111-4222-8333-111111111111';
const other='20000000-1111-4222-8333-111111111111';
const exec=sql=>db.exec(sql);
const rows=async sql=>(await db.query(sql)).rows;
const upload=(name,mime,size=100,bucket='avatars')=>db.query(
  'insert into storage.objects(bucket_id,name,metadata) values ($1,$2,$3)',[bucket,name,mime&&{mimetype:mime,size}]);
const denied=job=>assert.rejects(job,/row-level security/);
try{
  await exec(`create role authenticated;
    create role anon;
    create role service_role bypassrls;
    create schema storage;
    create schema auth;
    create function auth.uid() returns uuid stable language sql as $$select '${me}'::uuid$$;
    create table storage.buckets(id text primary key,name text not null,public boolean,file_size_limit bigint);
    create table storage.objects(bucket_id text,name text,metadata jsonb,primary key(bucket_id,name));
    insert into storage.buckets values('avatars','avatars',true,null),('elsewhere','elsewhere',false,50000000);
    grant usage on schema auth,storage to anon,authenticated,service_role;
    grant select,insert,update on storage.objects to anon,authenticated,service_role;
    alter table storage.objects enable row level security;
    create policy own_files on storage.objects for all to authenticated
      using (split_part(name,'/',1)=(select auth.uid())::text)
      with check (split_part(name,'/',1)=(select auth.uid())::text);`);
  await upload(me+'/original.jpg','image/jpeg');
  await upload('old.zip','application/zip');
  await upload('old.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  await upload(other+'/photo.png','image/png');
  const before=await rows('select * from storage.objects order by name');
  await exec(migration);
  assert.deepEqual(before,await rows('select * from storage.objects order by name'));
  assert.deepEqual(await rows('select id,public,file_size_limit::int as cap from storage.buckets order by id'),[
    {id:'avatars',public:false,cap:5242880},{id:'elsewhere',public:false,cap:50000000}
  ]);
  await exec('set role anon');
  assert.equal((await rows('select * from storage.objects')).length,0);
  await denied(()=>upload(me+'/fake.jpg','image/jpeg'));
  await exec('set role authenticated');
  assert.deepEqual(await rows('select name from storage.objects'),[{name:me+'/original.jpg'}]);
  await upload(me+'/preflight.png',null);
  await upload(me+'/valid.png','image/png',5242880);
  await upload(me+'/valid.webp','image/webp');
  await upload(me+'/valid.jpeg','image/jpeg');
  await exec(`update storage.objects set metadata='{"mimetype":"image/webp","size":104}' where name='${me}/valid.webp'`);
  for (const args of [[me+'/large.png','image/png',5242881],[other+'/new.jpg','image/jpeg'],
    [me+'/bad.jpg','image/svg+xml'],[me+'/bad.png','application/zip'],[me+'/zip.zip','application/zip'],
    [me+'/bad.svg','image/svg+xml'],[me+'/bad.webp','image/png'],[me+'/invalid.png','image/png',0],
    [me+'/folder/photo.jpg','image/jpeg'],[me+'/../foreign.jpeg','image/jpeg']])await denied(()=>upload(...args));
  await denied(()=>exec(`update storage.objects set metadata='{"mimetype":"application/zip","size":110}' where name='${me}/valid.webp'`));
  await upload(me+'/big.pdf','application/pdf',9000000,'elsewhere');
  await exec('set role service_role');
  await upload('restore/old.zip','application/zip');
  assert.equal((await rows("select name from storage.objects where name='restore/old.zip'")).length,1);
  console.log('✓ Profile photos only for the owner. Account isolation, limits, MIME on insert and update, original files and private restore checked.');
}finally{await db.close()}
