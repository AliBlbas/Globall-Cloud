// Only synthetic rows. Exercise the same flow on a phone and on a desktop.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {launchStaffBrowser, staffPage, setSiteLanguage} from './harness/staff-page.mjs';
import {cargoLoadsMock} from './harness/mock-supabase.mjs';

const loadId='7a1f0000-0000-4000-8000-000000000054';
const revision='2026-12-28T09:10:11.012345+00:00';
let phase='receiving', sea=false, readOnly=false, moved=false;
const writes=[],intakes=[];
const amounts=[null, null];
const versions=[revision,revision];
const xlsx=createRequire(import.meta.url)('../vendor/xlsx-0.20.3.full.min.js');
function fixture(url,request) {
  if (request.method()==='POST') {
    if (request.headers()['content-type']?.startsWith('multipart/')) {
      const raw=request.postData()||'';
      intakes.push(raw.match(/name="dubai_weight_kg"\r\n\r\n([^\r]+)\r\n/)?.[1]);
      return cargoLoadsMock(url,request);
    }
    const payload = request.postDataJSON();
    writes.push(payload);
    const {id, dubai_weight_kg:value}=payload.data;
    if(moved) return {ok:false};
    amounts[0]=value;
    versions[0]='2026-12-28T09:10:11.012346+00:00';
    return {ok:true,item:{id, dubai_weight_kg:value,updated_at:versions[0]}};
  }
  const res=cargoLoadsMock(url,request);
  const view=url.searchParams.get('view');
  if(view==='loads') Object.assign(res.loads.find(l=>l.id===loadId),{status:phase,
    dubai_weight_kg:amounts.reduce((s,x)=>s+(x||0),0),weight_kg:phase==='arrived'?8.5:0,arrived_lines:phase==='arrived'?1:0});
  if(!['load','item'].includes(view))return res;
  const awaiting=phase!=='arrived';
  const load={...res.load, id:loadId, load_code:'WEIGHT-TEST', origin:'dubai', status:phase, lines:2,
    mode:sea?'sea':'land',billing_unit:sea?'cbm':'kg',arrived_at:null,shipped_at:null,arrived_lines:awaiting?0:1,
    customers:2,boxes:13,pieces:9,weight_kg:awaiting?0:8.5,cbm:0,amount_usd:0};
  const row=(i,n)=>({...i,id:'line-'+n,load_id:loadId,boxes:n?7:6,pieces:n?0:9,updated_at:versions[n],dubai_weight_kg:amounts[n],
    weight_kg:awaiting||n?null:8.5,cbm:null,billing_unit:load.billing_unit,item_type:n?'GENERAL':'SHEIN',
    delivered_at:null,erbil_arrived_at:awaiting||n?null:revision,rate_usd_per_kg:2,amount_usd:awaiting||n||sea?null:17});
  const can=readOnly?{...res.can,origins:[],rates:false}:res.can;
  if(view==='item') return {...res,load,can,item:row(res.item,Number(url.searchParams.get('id').endsWith('1')))};
  const items=res.items.slice(0,2).map(row);
  return {...res,load,can,items,summary:{
    total:{...load,unweighed:awaiting||sea?2:1,unpriced:0,missing_carrier_rates:1},
    types:items.map(i=>({item_type:i.item_type,lines:1,boxes:i.boxes,weight_kg:i.weight_kg??0,cbm:0,unweighed:i.weight_kg==null||sea?1:0}))
  }};
}

const browser=await launchStaffBrowser();
try {
  const {page:p,errors}=await staffPage(browser,{tab:'loads-dubai',width:390,overrides:{'fn:cargo-loads':fixture}});
  p.setDefaultTimeout(9000);
  await p.waitForFunction(()=>window.gcCargoKit?.state.can?.money);
  const open=async()=>{
    await p.evaluate(id=>{void window.gcCargoKit.openLoad(id)},loadId);
    await p.waitForFunction(([status,byCbm,canEdit])=>{
      const s=window.gcCargoKit.state;
      return s.load?.status===status && (s.load.billing_unit==='cbm')===byCbm && s.can.rates===canEdit && !!document.querySelector('[data-work-load]');
    },[phase,sea,!readOnly]);
  };
  const cards=p.locator('.gl-load-kpi .kpi'), weight=cards.nth(4);
  const modal=p.locator('#glModal'),editor=modal.locator('[data-origin-editor]');
  const input=editor.locator('input'), value=editor.locator('[data-origin-value]');
  const add=p.locator('[data-origin-kg="line-0"]');
  const close=()=>modal.locator('.modal-head [data-close]').click();
  const proof=async name=>{
    if(process.env.GC_PROOF)await p.screenshot({path:process.env.GC_PROOF+'-'+name+'.png'});
  };
  const fits=async()=>assert.deepEqual(await p.evaluate(()=>Array.from(document.querySelectorAll(
    'html,#view,.gl-load-kpi .kpi,.gl-modal-body,.gl-origin,.gl-origin form,.gl-origin button,.gl-origin summary'
  )).filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className)),[]);
  await open();
  assert.deepEqual(await cards.locator('strong').allTextContents().then(xs=>xs.slice(0,6)),['2','2','13','9','—','—']);
  assert.doesNotMatch(await p.locator('.gl-types tbody').textContent(),/\b0 kg/);
  assert.equal(await p.locator('[data-gap="gap-measure"]').count(),0);
  await proof('unweighed');
  for(const [lang,width,heading,description] of [
    ['ar',320,'الوزن الأولي','تُحسب الأجرة حسب وزن أربيل.'],
    ['en',1280,'Origin weight','Billing uses the weight recorded in Erbil.'],
    ['ckb',390,'کێشی سەرەتایی','حسابی بار بە کێشی هەولێرە.']
  ]) {
    await p.setViewportSize({width,height:844});
    await setSiteLanguage(p,lang);
    await weight.getByText(heading,{exact:true}).waitFor();
    await fits();
    assert.ok((await add.boundingBox()).height>=44);
    await add.click();
    await input.waitFor();
    await editor.getByText(description,{exact:true}).waitFor();
    await input.fill('1.001');
    await editor.locator('button').click();
    const feedback=editor.locator('#glOriginKgError[role="alert"]');
    await feedback.waitFor();
    assert.match(await feedback.innerText(),{ckb:/کێش/,ar:/وزن/,en:/weight/}[lang]);
    assert.equal(await input.getAttribute('aria-describedby'),'glKgHint glOriginKgError');
    await input.fill('');
    assert.equal(await feedback.textContent(),'');
    assert.equal(await input.getAttribute('aria-invalid'),null);
    await fits();
    await proof('weigh-'+lang);
    if(lang!=='ckb') await close();
  }
  for (const wrong of ['','٠','-1','1.009','1,200','1e3','100000']) {
    await input.fill(wrong);
    await editor.locator('button').click();
    assert.equal(await input.getAttribute('aria-invalid'),'true');
  }
  assert.equal(writes.length,0);
  await input.fill('١٢٫۷۵');
  await editor.locator('form').evaluate(f=>{ f.requestSubmit(); f.requestSubmit(); });
  await value.getByText('12.75 kg',{exact:true}).waitFor();
  await weight.getByText('12.75 kg',{exact:true}).waitFor({state:'attached'});
  assert.deepEqual(writes,[{action:'update_item',data:{id:'line-0',dubai_weight_kg:12.75,expected_updated_at:revision}}]);
  await close();
  assert.equal(await cards.nth(5).locator('strong').textContent(),'—','No new debt');
  assert.equal(await p.locator('[data-origin-kg]').count(),1);
  // A new receipt contains the increment, never the whole corrected total.
  await p.locator('[data-receive]').click();
  // The delayed customer name, WhatsApp group and portal status used to move
  // the button away from a finger between press and release on narrow phones.
  let releaseCustomer;
  const customerGate=new Promise(resolve=>{releaseCustomer=resolve;});
  await p.route('**/*view=customer&code=GC-1005*',async route=>{
    await customerGate;
    await route.fallback();
  },{times:1});
  await modal.locator('#glGc').fill('GC-1005');
  await modal.locator('#glType').fill('SHEIN');
  await modal.locator('#glDkg').fill('1.001');
  const submit=modal.locator('.gl-submit');
  await submit.click({trial:true});
  const before=await submit.boundingBox();
  await p.mouse.move(before.x+before.width/2,before.y+before.height/2);
  await p.mouse.down();
  releaseCustomer();
  await modal.locator('[data-customer] b').waitFor();
  const after=await submit.boundingBox();
  await p.mouse.up();
  assert.ok(Math.abs(after.y-before.y)<1,'GC lookup moved the receipt button during a tap');
  await modal.locator('#glDkg[aria-invalid="true"]').waitFor();
  const warning=modal.locator('#glDkgError[role="alert"]');
  await warning.waitFor();
  assert.match(await warning.innerText(),/کێش/);
  assert.equal(await modal.locator('#glDkg').getAttribute('aria-describedby'),'glDkgError');
  assert.equal(await p.locator('.gl-toast.bad').count(),0,'A floating error would cover the next tap');
  assert.deepEqual(intakes,[]);
  await modal.locator('#glDkg').fill('٠٫٢٥');
  assert.equal(await warning.textContent(),'');
  assert.equal(await modal.locator('#glDkg').getAttribute('aria-invalid'),null);
  await modal.locator('.gl-submit').click();
  await modal.locator('[data-result] .gl-done').waitFor();
  assert.deepEqual(intakes,['0.25']);
  await close();
  await setSiteLanguage(p,'en');
  await weight.getByText('Weight recorded for 1 of 2 lines').waitFor();
  await p.locator('[data-open="line-0"]').click();
  await modal.locator('.gl-paytext').getByText('Awaiting Erbil weight').waitFor();
  await editor.locator('summary').click();
  await input.fill('12,75');
  await editor.locator('button').click();
  assert.equal(writes.length,1,'Changing decimal notation does not change the weight');
  moved=true;
  await input.fill('13.25');
  await editor.locator('button').click();
  await p.getByText('This line changed. Reopen it and check the weight.').waitFor();
  assert.equal(await value.textContent(),'12.75 kg');
  await close();
  readOnly=true; await open();
  assert.equal(await p.locator('[data-origin-kg]').count(),0);
  await p.locator('[data-open="line-0"]').click();
  await modal.waitFor(); assert.equal(await editor.count(),0); await close();
  readOnly=false; phase='arrived'; await open();
  await weight.getByText('Erbil weight',{exact:true}).waitFor();
  assert.equal(await weight.locator('strong').textContent(),'8.5 kg','Never add the origin weight to the confirmed weight');
  await p.locator('[data-open="line-0"]').click();
  await modal.waitFor();
  const gap=modal.locator('[data-weight-gap]');
  assert.match(await gap.innerText(),/−4\.25 kg/);
  const erbil=modal.locator('#glKg');
  await erbil.fill('١٢٫٧٥');
  assert.equal(await gap.textContent(),'');
  await erbil.fill('۱۳٫۰۰');
  assert.match(await gap.innerText(),/\+0\.25 kg/);
  await close();
  assert.equal(await p.locator('[data-gap="gap-measure"]').count(),1);
  assert.equal(await p.locator('[data-origin-kg]').count(),0);
  sea=true; await open();
  assert.equal(await cards.nth(4).locator('strong').textContent(),'—','Absent CBM does not become zero');
  assert.equal(await cards.nth(5).locator('strong').textContent(),'8.5 kg');

  // The printed dispatch sheet, load detail and spreadsheet agree. After a
  // partial arrival the unweighed second line must not inherit its origin kg.
  sea=false;
  await p.evaluate(()=>{window.gcCargoOps={...window.gcCargoOps,printSheet:html=>{window.printProof=html}}});
  const manifest=async status=>{
    phase=status;
    await p.evaluate(()=>{void window.gcStaffLoadTab('manifest')});
    await p.locator('[data-manifest-open="'+loadId+'"]').click();
    await p.locator('.gcs-manifest-table').waitFor();
    await p.locator('[data-print]').click();
    return p.evaluate(()=>new DOMParser().parseFromString(window.printProof,'text/html').body.textContent);
  };
  const outgoing=await manifest('shipped');
  assert.match(outgoing,/12\.75 kg/);
  assert.doesNotMatch(outgoing,/\b0 kg/);
  assert.match(await p.locator('.gcs-manifest-table thead').textContent(),/Origin weight/);
  amounts[1]=30.5;
  const arrived=await manifest('arrived');
  assert.match(arrived,/8\.5 kg/);
  assert.doesNotMatch(arrived,/30\.5|12\.75|39 kg/);
  assert.match(await p.locator('.gcs-manifest-table thead').textContent(),/Erbil weight/);
  const [download]=await Promise.all([p.waitForEvent('download'),p.locator('[data-xlsx]').click()]);
  const wb=xlsx.read(await readFile(await download.path()),{type:'buffer'});
  const rows=xlsx.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''});
  assert.deepEqual(rows.map(r=>[r['کێشی سەرەتایی (kg)'],r['کێش kg']]).sort((a,b)=>a[0]-b[0]),[[12.75,8.5],[30.5,'']]);
  assert.deepEqual(errors,[]);
  console.log('Origin weight UI passed for 3 languages, separate billable quantities and protected edits');
}finally{await browser.close();}
