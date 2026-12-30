import assert from 'node:assert/strict';
import {launchStaffBrowser,staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const id='12345678-2222-4333-8444-555555555555',time='2026-12-30T05:12:00Z';
const leg={id,tracking:'IQ-99771',carrier:'Cargo Express',delivery:'delivered',state:'unpriced',gc:'GC-340',sent_at:time,finished_at:time,
  expected:null,received:0,outstanding:null,revision:0,last_event:null};
const writes=[],events=[],reads=[];
let mismatch=false;
function overrides(role){
  return {
    'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role}},
    'fn:finance-control/':{kind:'finance',summary:{},customers:[],cash_entries:[],cash_balances:[],transactions:[],company_costs:[]},
    'fn:business-controls':(_,req)=>{
      if(req.method()==='GET')return {ok:true,count:0};
      const {action,data}=req.postDataJSON();
      if(action==='finance_review')return {ok:true,tab:'pending',counters:{pending:0,unassigned:0,gaps:0,loans:0},rows:[],page:0};
      if(action==='carrier_cash_board'){
        reads.push(data);
        if(data.shipment)return {ok:true,leg,events,page:0};
        const totals={shipments:1,due:1,unpriced:0,review:0,in_transit:85000,received:70000,expected:100000,outstanding:30000};
        return {ok:true,rows:data.find==='NONE'?[]:[leg],totals,page:0};
      }
      if(action==='carrier_cash_event'){
        writes.push(data);
        if(mismatch){mismatch=false;return {ok:true,saved:'wrong'};}
        const {kind,iqd,reference,key}=data;
        if(kind==='expected')leg.expected=iqd;
        else if(kind==='received')leg.received+=iqd;
        else {events[0].voided_by=leg.revision+1;leg.received-=events[0].iqd;}
        leg.outstanding=leg.expected-leg.received;
        leg.state=leg.outstanding?(leg.received?'partial':'open'):'settled';
        leg.revision++;
        leg.last_event=kind==='void'?events[1].id:key;
        events.unshift({id:key,kind,reference,recorded_at:time,staff:'Staff',iqd,revision:leg.revision,
          reversed_entry:kind==='void'?leg.revision-1:null});
        return {ok:true,saved:key,revision:leg.revision};
      }
      return {ok:true};
    }
  };
}
const session=async(role,width)=>{
  const x=await staffPage(browser,{tab:'finance',width,overrides:overrides(role)});
  const p=x.page;
  p.setDefaultTimeout(12000);
  const attempts=[];
  if(role==='admin')await p.route(/\/app\/staff-carrier-cash\.js\?/,async route=>{
    assert.equal(route.request().method(),'GET');
    const u=new URL(route.request().url());attempts.push(u.search);
    if(u.searchParams.get('gc_asset_retry')==='1')return route.fallback();
    return route.fulfill({status:404,contentType:'text/html',body:'Deployment Not Found'});
  });
  await p.locator('#financeTop .ws-fold').click();
  await p.locator('[data-tool=finance-review]').click();
  const panel=p.locator('dialog[data-work=finance-review]'),q=selector=>panel.locator(selector);
  await q('[data-board=carrierCash]').click();
  await q('[data-cash-view]').waitFor();
  return {...x,p,panel,q,attempts};
};
try{
  const {p,panel,q,context,errors,attempts}=await session('admin',390);
  const language=lang=>p.evaluate(l=>window.GCLocale.set(l),lang);
  const check=async tag=>{
    assert.deepEqual(await q('.gb-body,.gb-sheet,.gb-tools,.gb-grid,.gb-cell,.gb-form,[data-cash-leg],button,summary').evaluateAll(els=>
      els.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.scrollWidth,x.clientWidth])),[],tag);
    assert.equal(await q('img').count(),0);
    if(process.env.GC_SHOTS)await panel.screenshot({path:process.env.GC_SHOTS+'/cash-'+tag+'.png'});
  };
  assert.equal(reads.length,1);
  await q('[data-cash-scope]').click();await q('[data-cash-clear]').waitFor();
  assert.equal(reads.at(-1).carrier,leg.carrier);
  await q('[data-cash-clear]').click();await q('[data-cash-view]').waitFor();
  const find=q('[data-cash-find] input');
  await find.fill('NONE');await find.press('Enter');await q('[data-cash-mode]').waitFor();
  assert.equal(await q('[data-cash-view]').count(),0);
  await find.fill('GC-٣٤٠');await find.press('Enter');await q('[data-cash-view]').waitFor();
  assert.equal(reads.at(-1).find,'GC-340');
  await q('[data-cash-mode]').selectOption('unpriced');await q('[data-cash-view]').waitFor();
  assert.equal(reads.at(-1).tab,'unpriced');
  await q('[data-cash-view]').click();
  const add=kind=>q('[data-cash-add="'+kind+'"]');
  const expected=add('expected'),received=add('received'),undo=add('void');
  await expected.locator('[name=iqd]').fill('۱۰۰٬۰۰۰');
  const key=await expected.getAttribute('data-id');
  for(const [languageCode,width] of [['en',1140],['ar',320],['ckb',390]]){
    await language(languageCode);
    await p.setViewportSize({width,height:844});
    assert.equal(await expected.getAttribute('data-id'),key);
    assert.equal(await expected.locator('[name=iqd]').inputValue(),'۱۰۰٬۰۰۰');
    assert.match(await expected.locator('output').innerText(),/100,000 IQD/);
    await check('value-'+languageCode);
  }
  assert.equal(writes.length,0);
  const submit=async form=>{
    await form.locator('[name=confirmed]').check();
    await form.locator('button[type=submit]').evaluate(b=>{b.click();b.click()});
  };
  await submit(expected);
  await received.waitFor();
  assert.deepEqual(writes[0],{key,shipment:id,delivery:'delivered',revision:0,kind:'expected',iqd:100000,reference:'IQ-99771',confirmed:true});
  const pay=received.locator('[name=iqd]');
  await received.locator('[name=reference]').fill('TX-007');
  await language('en');
  for(const bad of ['120,000','0','3e3','1.55','1,00','-20']){
    await pay.fill(bad);await submit(received);
    assert.equal(writes.length,1);
    assert.match(await received.locator('[data-form-result]').innerText(),/exceeds|whole IQD/);
  }
  await pay.fill('٧٠٬٠٠٠');
  assert.equal(await received.locator('[name=confirmed]').isChecked(),false);
  assert.match(await received.locator('output').innerText(),/30,000 IQD/);
  mismatch=true;
  await submit(received);
  await received.getByText(/uncertain/).waitFor();
  assert.equal(writes.length,2);
  await submit(received);await q('.gb-success').waitFor();
  assert.equal(writes.length,3);
  assert.equal(writes[2].key,writes[1].key);
  assert.equal(writes[2].iqd,70000);
  assert.equal(writes[2].revision,1);
  assert.equal(writes[2].fee,undefined);
  assert.match(await q('[data-cash-leg]').innerText(),/30,000 IQD/);
  await language('ckb');await check('partial-ckb');
  await q('[data-cash-back]').click();await q('[data-cash-view]').waitFor();
  assert.equal(reads.at(-1).find,'GC-340');
  await q('[data-cash-mode]').selectOption('due');await q('[data-cash-view]').waitFor();
  await check('due-ckb');
  await q('[data-cash-view]').click();
  await pay.fill('30,000');
  await received.locator('[name=reference]').fill('TX-008');
  await submit(received);await q('.gb-success').waitFor();
  assert.equal(writes.length,4);
  assert.equal(await received.count(),0);
  assert.equal(await q('[data-cash-log]').count(),3);
  await q('details summary').click();
  await undo.locator('[name=reference]').fill('Wrong receipt <img src=x>');
  await submit(undo);await received.waitFor();
  assert.equal(writes.length,5);
  assert.equal(writes[4].reverses,writes[3].key);
  assert.equal(writes[4].iqd,undefined);
  assert.equal(await q('[data-cash-log]').count(),4);
  assert.match(await q('[data-cash-leg]').innerText(),/30,000 IQD/);
  await check('reversed-ckb');
  await q('[data-cash-back]').click();
  await q('[data-area]').selectOption('pending');
  await q('[data-board=carrierCash]').waitFor();
  assert.match(attempts[0],/^\?v=[0-9a-f]{16}$/);
  assert.deepEqual(attempts,[attempts[0],attempts[0]+'&gc_asset_retry=1']);
  assert.deepEqual(errors,[]);
  await context.close();
  for(const role of ['accountant','finance']){
    const s=await session(role,320);
    await s.q('[data-cash-view]').click();await s.q('[data-cash-back]').waitFor();
    assert.equal(await s.q('[data-cash-add=void]').count(),0);
    assert.equal(await s.q('[data-cash-add=received]').count(),role==='accountant'?1:0);
    assert.deepEqual(s.errors,[]);
    await s.context.close();
  }
  console.log('✓ Carrier cash in three languages. Separate waybill value, partial receipts, retries, correction, role scope and mobile width.');
}finally{await browser.close()}
