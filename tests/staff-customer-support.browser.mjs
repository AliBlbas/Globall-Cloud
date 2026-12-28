// Local staff sessions only. An open notification, thread switch and language
// change must never send an answer or mark a request as completed.
import assert from 'node:assert/strict';
import {launchStaffBrowser,staffPage,setSiteLanguage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
const id=n=>'ff101010-1000-4000-8000-'+String(n).padStart(12,'0');
const since=minutes=>new Date(Date.now()-minutes*60000).toISOString();
const threads=[1,2,3].map(n=>({id:id(n),customer_user_id:id(n+10),gc_code:'GC-'+(100+n),subject:n===1?'کۆگا':'Shipment '+n,
  status:n===3?'closed':'open',assigned_staff_id:n===1?staffProfile().id:null,last_message_at:since(n)}));
const msg=(n,i,minutes,sender_type='customer')=>({id:id(i),thread_id:id(n),sender_type,
  sender_user_id:sender_type==='staff'?staffProfile().id:id(n+10),body:'Test '+n+' · '+i,created_at:since(minutes)});
const messages=[msg(1,20,110),msg(2,21,320),msg(2,22,2),msg(1,23,10,'staff'),msg(1,24,1),msg(3,25,999)];
const queries=[2,4,6].map(n=>({id:id(n+30),customer_user_id:n===6?null:id(n+10),customer_name:'Case '+n,
  status:n===2?'rejected':'pending',request_type:'quote',created_at:since(180),origin_key:'dubai',dest_key:'erbil',transport_mode:'land'}));
const personal=[{id:id(50),kind:'new_quote_request',entity_type:'quote_request',entity_id:id(32),title:'Closed request',
    action_url:'https://example.invalid/no',created_at:since(120)},
  {id:id(51),entity_type:'other',entity_id:id(32),title:'Unrelated example',created_at:since(10)},
  {id:id(52),entity_type:'quote_request',entity_id:'invalid',title:'Invalid reference',created_at:since(10)}];
const posts=[];
let ambiguous=true;
const ops=(url,req)=>{
  if(req.method()==='POST'){
    const sent=req.postDataJSON();
    posts.push(sent);
    if(ambiguous===true) return {ok:true};
    const message={...msg(2,posts.length+24,0,'staff'),body:sent.data.body};
    messages.push(message);
    if(ambiguous==='saved')return {ok:true};
    return {thread_id:message.thread_id,message};
  }
  if(url.searchParams.get('kind')==='chat')return {threads,messages};
  return {items:[]};
};
const browser=await launchStaffBrowser();
try{
  const {page,context,errors}=await staffPage(browser,{tab:'customer-chat',width:390,overrides:{
    'fn:account-admin/':(url,req)=>{
      if(req.method()==='POST')posts.push('marked');
      return {items:url.searchParams.get('kind')==='notification'?personal:[]};
    },
    'fn:operations-v4/':ops,
    'fn:customer-requests/':{items:queries}
  }});
  page.setDefaultTimeout(16000);
  const q=selector=>page.locator(selector);
  const go=name=>page.evaluate(tab=>window.gcStaffLoadTab(tab,true),name);
  const input=q('#customerMessage'), title=q('#customerChatTitle');
  const room=n=>q('[data-thread="'+id(n)+'"]');
  await input.waitFor();
  const owner=await page.evaluate(()=>window.gcStaffIdentity.id);
  assert.equal(owner,staffProfile().id);
  assert.equal((await q('[data-scope=free] bdi').textContent()).trim(),'1');
  assert.equal(await q('[data-scope=waiting] bdi').textContent(),'2');
  assert.match(await q('[data-oldest]').innerText(),/GC-102/);
  assert.doesNotMatch(await q('.gc-support').innerText(),/ff101010/);
  await input.fill('Private draft A');
  await q('[data-oldest]').click();
  assert.match(await title.innerText(),/GC-102/);
  assert.equal(await input.inputValue(),'');
  await input.fill('Private draft B');
  for(const lang of ['ar','en','ckb']){
    await setSiteLanguage(page,lang);
    assert.equal(await input.inputValue(),'Private draft B');
    for(const width of [320,390,768,1366]){
      await page.setViewportSize({width,height:844});
      const clipped=await q('html,#view,.gc-support,.gc-support-body,.gc-support-detail,#customerMessages,#customerChatForm,.gc-support-room')
        .evaluateAll(xs=>xs.filter(x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+2).map(x=>[x.id||x.className,x.scrollWidth,x.clientWidth]));
      assert.deepEqual(clipped,[],lang+' at '+width+'px '+JSON.stringify(clipped));
    }
  }
  await page.setViewportSize({width:390,height:844});
  await q('[data-scope=all]').click();
  await room(1).click();
  assert.equal(await input.inputValue(),'Private draft A');
  assert.doesNotMatch(await q('#customerMessages').innerText(),/Test 2/);
  await room(3).click();
  assert.equal(await input.count(),0,'No composer on a closed thread');
  await room(2).click();
  const submit=()=>q('#customerChatForm').evaluate(form=>{form.requestSubmit();form.requestSubmit()});
  await submit();
  await q('.gc-support [role=alert]').waitFor();
  assert.equal(posts.length,1);
  assert.deepEqual(posts[0],{action:'chat_send',data:{thread_id:id(2),body:'Private draft B'}});
  assert.ok(await q('#customerChatForm button').isDisabled());
  await q('.gc-support [data-refresh]').click();
  await q('#customerChatForm button:enabled').waitFor();
  assert.equal(await input.inputValue(),'Private draft B');
  ambiguous=false;
  await submit();
  await q('#customerMessages').getByText('Private draft B').waitFor();
  assert.equal(posts.length,2);
  assert.equal(await input.inputValue(),'');
  await go('alerts');
  const personalTab=q('#gcStaffInbox[aria-busy=false] [data-staff-filter=personal]');
  await personalTab.click();
  await q('[data-open-quote]').waitFor();
  assert.equal(await q('[data-open-quote]').count(),1);
  await q('[data-open-quote]').click();
  const target=q('.gc-target-request');
  await target.waitFor();
  assert.equal(await target.getAttribute('data-request-id'),id(32));
  assert.equal(await target.getAttribute('data-request-status'),'rejected');
  assert.equal(await q('[data-request-id="'+id(36)+'"] [data-request-chat]').count(),0);
  await target.locator('[data-request-chat]').click();
  await room(2).waitFor();
  assert.equal(await q('[data-thread]').count(),1);
  assert.match(await title.innerText(),/GC-102/);
  await q('.gc-support [data-back]').click();
  await q('[data-request-chat="'+id(34)+'"]').click();
  await q('.gc-support [role=status]').waitFor();
  assert.equal(await q('[data-thread], #customerMessage').count(),0);
  await q('.gc-support [data-show-all]').click();
  await room(1).click();
  assert.equal(await input.inputValue(),'Private draft A');
  assert.equal(posts.length,2,'No writes from opening any source');
  await room(2).click();
  ambiguous='saved';
  await input.fill('Confirmed after refresh');
  await submit();
  await q('.gc-support [role=alert]').waitFor();
  await q('.gc-support [data-refresh]').click();
  await q('#customerMessages').getByText('Confirmed after refresh').waitFor();
  assert.equal(await input.inputValue(),'','An acknowledged-after-reload message must not become a second draft');
  assert.equal(posts.length,3);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Support passed for private drafts, oldest unreplied messages, account-bound requests, alert links, lost replies, 3 languages and 4 widths.');
}finally{await browser.close();}
