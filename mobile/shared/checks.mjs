// Offline checks. No contacts, website sessions, personal data or external calls.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {strict as assert} from 'node:assert';
import {DUBAI, ERBIL, SITE, WHATSAPP} from '../../scripts/public-pages/facts.mjs';

const load = path => readFileSync(new URL(path,import.meta.url),'utf8');
const resource = '../android/app/src/main/';
const android = resource+'java/com/globallcloud/mobile/';
const ios = '../ios/GloballCloud/';
const bridge = load(ios+'share.js');
assert.equal(load(resource+'assets/share.js'),bridge);

// A launch must show the real page, including its own staff link and styles.
// The device tools may be invoked separately from the app icon.
assert.match(load('../../index.html'), /<a href="\/staff">کۆنسۆڵی ستاف<\/a>/);
const androidPortal = load(android+'PortalActivity.java');
const applePortal = load(ios+'PortalHost.swift');
assert.ok(androidPortal.includes('entry=BASE+(staff?"/staff":"/")'));
assert.ok(applePortal.includes('let route = staff ? "/staff" : "/"'));
assert.doesNotMatch(androidPortal,/toolbar\(|gc_app=/);
assert.doesNotMatch(applePortal,/gc_app=/);
assert.ok(androidPortal.includes('WebView.setDataDirectorySuffix(expected)'));
assert.ok(applePortal.includes('WKWebsiteDataStore(forIdentifier: staff ? Self.employees : Self.customers)'));
assert.ok(load(android+'MainActivity.java').includes('return PortalActivity.Customer.class;'));
assert.ok(load(ios+'GloballCloudApp.swift').includes('PortalHost(staff: false'));
assert.ok(applePortal.includes('action.navigationType == .linkActivated'));
assert.ok(androidPortal.includes('gesture && activeOrigin()'));
for(const client of [load(android+'HelpActivity.java'),load(ios+'BranchView.swift')]){
  for(const key of [WHATSAPP, ERBIL.map, DUBAI.map, '/app/delete/', '/app/privacy/'])assert.ok(client.includes(key),key);
}
for(const file of ['privacy','delete']){
  const html=load('../../app/'+file+'/index.html');
  assert.ok(html.includes('https://wa.me/'+WHATSAPP));
  assert.ok(html.includes('tel:'+ERBIL.phones[0].replaceAll(' ','')));
  assert.ok(html.includes(SITE+'/app/'+file+'/'));
  assert.doesNotMatch(html,/auth-token|<form|<iframe|\bonclick=/);
}

class Reader {
  async readAsDataURL(blob) {
    this.result='data:;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');
    this.onload();
  }
}
function simulate(mode, overrides={}) {
  const packets=[],events={}, frame={};
  const send=async value=>{
    const packet=JSON.parse(value);
    packets.push(packet);
    return packet.op==='present' && mode==='cancel' ? 'cancel' : 'ok';
  };
  const ctx={
    location:{origin:SITE},top:frame,self:frame,DOMException,File,FileReader:Reader,URL,
    navigator:{userActivation:{isActive:true}},
    document:{addEventListener(type,fn){events[type]=fn;}},
    addEventListener(type,listener){events[type]=listener;},
    removeEventListener(type){delete events[type];},
    ...overrides
  };
  ctx.window=ctx;
  if(mode!=='android')ctx.webkit={messageHandlers:{gcShare:{postMessage:send}}};
  runInNewContext(bridge,ctx);
  return {ctx,packets,events,port:{
    async postMessage(message){this.onmessage({data:await send(message)});}
  }};
}
const mock=new File([new Uint8Array(98309)],'PARCEL-01.jpg',{type:'image/jpeg'});
const fileBody={files:[mock],text:'TEST-01'};
for(const client of ['android','apple']){
  const {ctx,packets,events,port}=simulate(client);
  const nav=ctx.navigator;
  if(client==='android'){
    assert.equal(nav.share,undefined);
    events.message({data:'gc.share.1',source:{},ports:[port]});
    assert.equal(nav.share,undefined);
    events.message({data:'gc.share.1',source:null,ports:[port]});
  }
  assert.equal(typeof nav.share,'function');
  assert.equal(nav.canShare(fileBody),true);
  for(const data of [{},{url:SITE},{text:'a'.repeat(8001)},{files:new Array(26).fill(mock)},
    {files:[new File(['x'],'script.html',{type:'text/html'})]},{files:[new File([],'empty.png',{type:'image/png'})]},
    {files:[{size:1,type:'image/jpeg'}]}]) assert.equal(nav.canShare(data),false);
  const many=new File([new Uint8Array(2*1024*1024+1)],'many.jpg',{type:'image/jpeg'});
  assert.equal(nav.canShare({files:new Array(24).fill(many)}),false);
  nav.userActivation.isActive=false;
  await assert.rejects(nav.share(fileBody),{name:'NotAllowedError'});
  nav.userActivation.isActive=true;
  assert.equal(packets.length,0);
  const sharing=nav.share(fileBody);
  await assert.rejects(nav.share(fileBody),{name:'NotAllowedError'});
  await sharing;
  assert.deepEqual(packets.map(x=>x.op),['start','file','bytes','bytes','bytes','present']);
  assert.equal(packets[0].text,'TEST-01');
  assert.equal(packets[1].index,1);
  assert.deepEqual(packets.filter(x=>x.op==='bytes').map(x=>Buffer.from(x.payload,'base64').length),[49152,49152,5]);
  await nav.share({text:'TEST-02'});
  assert.equal(packets.at(-1).op,'present');
}
for (const opts of [{self:{}},{location:{origin:'https://example.invalid'}},{location:{origin:'http://globallcloud.com'}}])
  assert.equal(simulate('apple',opts).ctx.navigator.share,undefined);
const native=()=>{};
assert.equal(simulate('apple',{navigator:{share:native}}).ctx.navigator.share,native);
let localDownload,fetches=0;
const download=simulate('apple',{navigator:{userActivation:{isActive:true},share:data=>{localDownload=data;}},
  fetch:async url=>{fetches++;assert.equal(url,'blob:'+SITE+'/test');return {blob:async()=>mock};}});
const click=(href,downloadName,owns=false)=>{
  let stopped=false;
  download.events.click({target:{closest:()=>({href,download:downloadName,hasAttribute:key=>owns && key==='data-receipt-share'})},preventDefault(){stopped=true;}});
  return stopped;
};
assert.equal(click('https://example.invalid/bill.pdf','bill.pdf'),false);
assert.equal(click('blob:'+SITE+'.invalid/test','bill.pdf'),false);
assert.equal(click('blob:'+SITE+'/test','bad.exe'),false);
assert.equal(click('blob:'+SITE+'/test','bill.pdf',true),false);
assert.equal(click('blob:'+SITE+'/test','receipt.jpg'),true);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(fetches,1);
assert.equal(localDownload.files[0].name,'receipt.jpg');
assert.equal(localDownload.files[0].size,mock.size);
const {ctx,packets}=simulate('cancel');
await assert.rejects(ctx.navigator.share(fileBody),{name:'AbortError'});
assert.equal(packets.at(-1).op,'reset');
console.log('Mobile public contacts, native share opt-in, file limits, chunks, double taps, reset and origin checks passed.');
