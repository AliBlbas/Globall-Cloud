// Run the actual Edge modules offline. The fake transport cannot forward an
// HTTP request, even if the code accidentally accepts a different endpoint.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';

const modules = new Map(), env = { SUPABASE_URL:'https://fixture.invalid', SUPABASE_ANON_KEY:'anon', SUPABASE_SERVICE_ROLE_KEY:'server' };
let user = null, transport = () => assert.fail('unexpected Meta call'), backend;
function load(name) {
  if (name.startsWith('npm:')) return {createClient: (_url, key) => key === 'anon'
    ? {auth:{getUser:async()=>({data:{user},error:null})}} : backend};
  if (modules.has(name)) return modules.get(name);
  const url = new URL('../supabase/functions/cargo-group-photos/' + name, import.meta.url);
  const src = readFileSync(url,'utf8').replace('if (import.meta.main) Deno.serve(handler)','');
  const js = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports = {};
  runInNewContext(js,{exports, require:load, crypto:webcrypto, fetch:(...args)=>transport(...args),
    AbortSignal,Request,Response,TextDecoder,TextEncoder,Blob,FormData,atob,Deno:{env:{get:key=>env[key]}}});
  modules.set(name,exports);
  return exports;
}
const { handler } = load('./index.ts');
const { codeOf, plan, WhatsApp } = load('./groups.ts');
const { directory, photos } = load('./service.ts');
const id = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor = id(1), sender = '12345678', target = 'grp_alpha_123', code = 'GC-340';
const customers = Array.from({length:1200},(_,i)=>({code:'GC-'+(i+1),id:id(i+1)}));
const book = {customers,bindings:[]};
const line = {item:id(36), customer:id(340), load:id(92), code, updated:'2026-12-30T10:00:01Z'};
const post = (body,authorization='Bearer fixture',origin='https://globallcloud.com') =>
  handler(new Request('https://fixture.invalid/cargo-group-photos',{method:'POST',
    headers:{'Content-Type':'application/json',authorization,origin},body:JSON.stringify(body)}));
assert.equal((await post({},'')).status,401);
assert.equal((await post({},undefined,'https://attacker.invalid')).status,403);
assert.equal((await post({action:'directory'})).status,401);
user = {id:actor, is_anonymous:true};
assert.equal((await post({action:'directory'})).status,401);
user = {id:actor, factors:[{status:'verified'}]};
assert.equal((await post({action:'directory'})).status,401);
user = {id:actor};
backend = {rpc:async(fn,args)=>{
  assert.equal(args.p_actor,actor);
  return {error:{message:'gc_forbidden'}};
}};
assert.equal((await post({action:'directory'})).status,403);
assert.equal((await post({action:'review',line,photos:[{index:0,tracking:'JTE340'}]})).status,403);
backend = {rpc:async()=>({data:book})};
const auto = await post({action:'directory'});
assert.equal(auto.headers.get('cache-control'),'no-store');
const listing = await auto.json();
assert.equal(listing.rows.length,1200);
assert.equal(listing.connected,false);
assert.ok(listing.rows.every(r=>r.status==='auto' && r.title===r.code && !r.id && !r.destination));
const app = {action:'preview',source:'app',names:['GC-340','GC-9001','GC-78']};
const preview = await (await post(app)).json();
assert.deepEqual(preview.rows.map(r=>r.status),['ready','missing','ready']);
assert.equal(preview.count,2);
assert.ok(!JSON.stringify(preview).includes(id(340)));
assert.equal((await post({...app, action:'bind', names:['GC-34'], key:preview.key})).status,409);
assert.equal((await post({...app, destination:target})).status,400);
assert.equal((await post({action:'preview',source:'cloud'})).status,503);
assert.equal((await post({action:'send',line,photos:[],to:target})).status,400);
for (const s of ['GC-340','Gc-٣٤٠ Name','gc-۳۴۰',' GC-340 ']) assert.equal(codeOf(s),code);
for (const s of ['GC-3400','GC-0340','GC-3404 Hi','GC-34','GC-340-A','GC-340.0','GC-340 +1','GC-340a','GC-340 GC-78',
  'Name GC-340','GC-340\u202e','GC-340\nGC-78','GC-340 https://wa.me/123','GC-340/4','GC-340 2']) assert.notEqual(codeOf(s),code);
const duplicates = plan(book,[{title:'GC-34'},{title:'GC-340 A'},{title:'GC-۳۴۰ B'},{title:'GC-3400'}],null);
assert.equal(duplicates.changes.length,1);
assert.equal(duplicates.changes[0].code,'GC-34');
assert.equal(duplicates.rows.filter(r=>r.status==='duplicate').length,2);
console.log('PASS staff gate, disabled integration, 1200 automatic search names, exact codes and preview isolation');

const calls = [], groups = [{id:target,subject:code}], person = {wa_id:'10000000001',user_id:'p1'};
let members=[person], reply='accepted', suspended=false, cursor='normal', downloads=0, uploaded=false, afterUpload=false;
const path = i => 'cargo/'+line.load+'/dubai/2026-12-30/'+id(i+1)+'-parcel.jpg';
const makeRows = n => Array.from({length:n},(_,index)=>({index,tracking:'JTE3000'+String(index+1).padStart(6,'0')}));
const rows = makeRows(1000), saved = rows.map(p=>({...p,path:path(p.index),status:'new'}));
const binding = {id:id(991), title:code, customer:line.customer, code, sender,destination:target,phone:'+1 000 000 0001',roster:null};
const events = [], sendLog = [], claims = [];
let file = new Blob([new Uint8Array([255,216,255,224,0,1,2])],{type:'image/jpeg'});
transport = async (url,init) => {
  const prefix = 'https://graph.facebook.com/v27.0/';
  assert.ok(url.startsWith(prefix)); assert.equal(init.redirect,'error');
  assert.equal(init.headers.Authorization,'Bearer example'); assert.ok(!url.includes('example'));
  const action=url.slice(prefix.length); calls.push(action);
  if (action.startsWith(sender+'/groups?')) {
    if (!action.includes('after=') || cursor==='cycle') return Response.json({
      data:{groups:Array.from({length:1024},(_,i)=>({id:'first_page_'+i,subject:'GC-'+(i+10000)}))},
      paging:{next:'https://foreign.invalid/next',cursors:{after:cursor==='missing'?null:'abc+/='}},
    });
    assert.equal(action,sender+'/groups?limit=1024&after=abc%2B%2F%3D');
    return Response.json({data:{groups}});
  }
  if (action.startsWith(target+'?fields=')) {
    const current = uploaded && afterUpload ? [...members,{wa_id:'10000000002',user_id:'p2'}] : members;
    return Response.json({id:target,subject:code,suspended,total_participant_count:current.length,participants:current});
  }
  if (action===sender+'/media') {
    assert.ok(init.body instanceof FormData); assert.equal(init.body.get('file').type,'image/jpeg');
    assert.equal(init.body.get('messaging_product'),'whatsapp'); assert.equal(init.body.get('type'),'image/jpeg');
    assert.equal(init.body.get('file').name,'parcel.jpg');
    uploaded=true; events.push('upload'); return Response.json({id:'media_123'});
  }
  if (action===sender+'/messages') {
    const payload = JSON.parse(init.body);
    assert.equal(payload.to,target); assert.equal(payload.recipient_type,'group');assert.equal(payload.type,'image');
    assert.equal(payload.image.id,'media_123');assert.equal(payload.messaging_product,'whatsapp');
    assert.ok(!init.body.includes('phone') && !init.body.includes('https://'));
    sendLog.push(payload); events.push('post');
    if (reply==='lost') throw Error('lost response');
    if (reply==='refused') return Response.json({error:{code:123}},{status:400});
    if (reply==='empty') return Response.json({});
    return Response.json({messages:[{id:'wamid.example'}]});
  }
  assert.fail(action);
};
const wa = new WhatsApp('send',sender,'example',transport);
const db = {
  download:async key=>{assert.ok(saved.find(p=>p.path===key));downloads++;events.push('download');return file;},
  rpc:async (fn,args) => {
    assert.equal(actor,args.p_actor);
    if (fn==='cargo_wa_directory_v1') return book;
    if (fn==='cargo_wa_bind_v1') {
      assert.equal(args.p_rows[0].destination,target);
      assert.equal(args.p_rows[0].customer,id(340));
      return args.p_rows.length;
    }
    if (fn==='cargo_wa_approve_v1') {
      assert.equal(args.p_binding,binding.id);assert.equal(args.p_code,code);
      binding.approved=true;binding.roster=args.p_roster;return true;
    }
    if (fn==='cargo_wa_photos_v1') {
      const i=args.p_index;
      if (args.p_claim) {
        assert.equal(args.p_claim.path,saved[i].path);assert.equal(args.p_claim.tracking,saved[i].tracking);
        assert.equal(args.p_claim.binding,binding.id);
        assert.equal(saved[i].status,'new');saved[i].status='sending';binding.roster=args.p_claim.roster;
        claims.push(i);events.push('claim');
        return {ticket:id(i+5000)};
      }
      return {...binding, photos:i==null?saved:[saved[i]]};
    }
    if (fn==='cargo_wa_finish_v1') {
      const i=Number(args.p_ticket.slice(-12))-5000;
      assert.equal(saved[i].status,'sending'); saved[i].status=args.p_state==='rejected'?'new':args.p_state;
      assert.equal(args.p_reference,args.p_state==='accepted'?'wamid.example':null);events.push('finish');return;
    }
    assert.fail(fn);
  },
};
const cloud = await directory(db,wa,actor,{action:'preview',source:'cloud'});
assert.equal(cloud.count,1);assert.equal(cloud.rows.length,1025);
assert.ok(!JSON.stringify(cloud).includes(target));
const linked = await directory(db,wa,actor,{action:'bind',source:'cloud',key:cloud.key});
assert.equal(linked.saved,1);
for (const broken of ['missing','cycle']) {
  cursor=broken;
  await assert.rejects(()=>wa.active(),/incomplete/);
}
cursor='normal';
const review = entries => photos(db,wa,actor,{action:'review',line,photos:entries});
const send = (result,i) => photos(db,wa,actor,{action:'send',line,photos:[rows[i]],key:result.keys[i],expires:result.expires});
groups.push({id:'group_B',subject:'GC-340 duplicate'});
await assert.rejects(()=>review(rows),/mismatch/);
groups.pop();
members=[{wa_id:'10000000002',user_id:'p2'}];
await assert.rejects(()=>review(rows),/membership/);
members=[person];suspended=true;
await assert.rejects(()=>review(rows),/mismatch/);
suspended=false;
saved[9].path='cargo/'+id(111)+'/dubai/2026-12-30/test.jpg';
await assert.rejects(()=>review(rows),/tracking/);
saved[9].path=path(9);
await assert.rejects(()=>review([{index:0,tracking:'DIFFERENT'}]),/tracking/);
await assert.rejects(()=>review([rows[0],rows[0]]),/invalid/);
await assert.rejects(()=>review(makeRows(1001)),/invalid/);
await assert.rejects(()=>photos(db,wa,actor,{action:'send',line,photos:[rows[0]],url:'https://foreign.invalid'}),/invalid/);
binding.phone=null; binding.can_approve=false;
const needsAdmin=await review(rows);
assert.equal(needsAdmin.mode,'approval');assert.equal(needsAdmin.canApprove,false);
assert.ok(!needsAdmin.hints && !needsAdmin.key);
await assert.rejects(()=>photos(db,wa,actor,{action:'approve',line,photos:rows,confirm:code}),/forbidden/);
binding.can_approve=true;
const verify=await review(rows);
assert.equal(verify.hints[0],'…0001');
assert.ok(!JSON.stringify(verify).includes(person.wa_id));
const approval={action:'approve',line,photos:rows,key:verify.key,expires:verify.expires,confirm:code};
await assert.rejects(()=>photos(db,wa,actor,{...approval,confirm:'GC-34'}),/changed/);
members.push({wa_id:'10000000002',user_id:'p2'});
await assert.rejects(()=>photos(db,wa,actor,approval),/changed/);
members.pop();
assert.equal((await photos(db,wa,actor,approval)).approved,true);
assert.equal((await review(rows)).mode,'send');
assert.equal(sendLog.length,0);
binding.phone='+1 000 000 0001';binding.approved=false;binding.roster=null;
const prepared = await review(rows);
assert.equal(prepared.keys.length,1000);assert.equal(prepared.members,1);
assert.equal(downloads,0);assert.equal(sendLog.length,0);
const readOnly = new WhatsApp('check',sender,'example',transport);
await assert.rejects(()=>photos(db,readOnly,actor,{action:'send',line,photos:[rows[0]],key:prepared.keys[0],expires:prepared.expires}),/unavailable/);
await assert.rejects(()=>send({...prepared,expires:0},0),/changed/);
await assert.rejects(()=>send({...prepared,keys:[prepared.keys[1]]},0),/changed/);
assert.equal(downloads,0);
console.log('PASS second-page discovery, rejected partial results, 1000 checked photo links and no post on review');
const first = await send(prepared,0);
assert.equal(first.state,'accepted');
assert.equal(sendLog[0].image.caption,'Globall Cloud · GC-340\n'+rows[0].tracking);
assert.deepEqual(events,['download','upload','claim','post','finish']);
await assert.rejects(()=>send(prepared,0),/changed/);
assert.equal(sendLog.length,1);
afterUpload=true;uploaded=false;
await assert.rejects(()=>send(prepared,1),/membership/);
assert.equal(sendLog.length,1);assert.deepEqual(claims,[0]);
afterUpload=false;reply='lost';
assert.equal((await send(prepared,1)).state,'unknown');
await assert.rejects(()=>send(prepared,1),/changed/);
reply='refused';assert.equal((await send(prepared,2)).state,'rejected');
reply='empty';assert.equal((await send(prepared,3)).state,'unknown');
const again=await review(rows);
assert.equal(again.accepted,1);assert.equal(again.held,2);assert.equal(again.keys[0],null);assert.equal(again.keys[1],null);
assert.ok(again.keys[2]);assert.equal(again.keys[3],null);
file=new Blob(['no JPEG'],{type:'image/jpeg'});
await assert.rejects(()=>send(prepared,4),/format/);
assert.equal(sendLog.length,4);
console.log('PASS private media, one claim per photo, precise captions, roster changes and uncertain delivery holds');
