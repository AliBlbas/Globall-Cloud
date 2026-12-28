import {launchStaffBrowser,staffPage,setSiteLanguage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await launchStaffBrowser();
const now=new Date().toISOString(),requests=[];
let blocked=false,stale=false,inconsistent=false,older=false;
const overrides=role=>({
  'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role}},
  'fn:finance-control/':()=>({kind:'backup_status',enabled:true,state:'verified',backup:'success',restore:'success',
    report:'success',run_id:123,started_at:stale?'2020-01-01T00:00:00Z':now}),
  'fn:business-controls':(url,req)=>{
    if(req.method()==='GET')return {ok:true,count:0};
    const {action,data}=req.postDataJSON();
    if(action!=='management_report')return {ok:true};
    requests.push(data);
    const {day,period}=data;
    if(blocked)return {ok:false};
    return {ok:true,report:{period,day,checked_at:now,totals:{
      start:period==='day'?day:day.slice(0,period==='year'?4:7)+(period==='year'?'-01-01':'-01'),
      through:day,loads:{closed:2,incomplete:1,net:null,revenue:1000,linked_expenses:40},
      book:[{currency:'USD',revenue:1500.15,costs:1501,net:-0.85},{currency:'IQD',revenue:153015789.25,costs:19,net:153015770.25}]},
      inventory:[{depot:'china',kind:'carrier',incoming:19,outgoing:11,units:8,held:2,damaged:0},
        {depot:'china',kind:'sticker',incoming:10,outgoing:7,units:3,held:0,damaged:0}],
      trips:{planned:1,delivered:4,delayed:1,returned:0,cancelled:0},ratings:{count:3,average:4.67},
      attention:{flags:{late_load:1,extra:1,waiting:3,missing:2},branch_checks:older?undefined:[
        {branch:'dubai',missing_rows:2,missing_units:17,extra_units:2,ownership:3,requests:0},
        {branch:'hawler',missing_rows:0,missing_units:0,extra_units:0,ownership:0,requests:inconsistent?2:1}
      ],refunds:3,low:2,unassigned:9,decisions:1,cases:3,failed:1,gaps:4},
      dues:[{branch:'china',currency:'USD',total:9830.7,source:'cargo',older:34,undated:80}],
      cash:[{branch:'hawler',currency:'IQD',opening:1200000000,receipts:1500,disbursements:200,adjustment:10,expected:1200001310,
        counted:null,difference:null},{branch:'dubai',currency:'AED',opening:400,adjustment:0,receipts:50,disbursements:5,
        expected:445,counted:445,difference:0,stale:true}],
      loans:[{side:'hawler',n:29,usd:200,iqd:100000,aed:0,undated:1}],
      staff:[{name:' =1+1, "<img src=x>"',actions:10,scanned:3,reviews:1,counts:1,differences:2,deliveries:1,returns:1,delays:0}],
    }};
  },
});
const profile=process.env.GC_PROOF;
try{
  const {context,page:p,errors}=await staffPage(browser,{tab:'overview',overrides:overrides('super_admin'),
    beforeNavigate:p=>p.addInitScript(()=>{window.print=()=>{window.fixturePrint=true}})});
  await p.locator('[data-ws-space=tools]').click();
  const open=p.locator('[data-tool=management]');
  await open.click({timeout:17000});
  const dialog=p.locator('[data-work=management]'),form=dialog.locator('[data-rp-filter]');
  const csv=dialog.locator('[data-rp-csv]'),print=dialog.locator('[data-rp-print]');
  await form.waitFor({timeout:12000});
  assert.equal(requests.length,1);
  assert.deepEqual(Object.keys(requests[0]).sort(),['day','period']);
  await p.evaluate(()=>{const mark=document.createElement('p');mark.id='private-in-background';mark.textContent='PRIVATE-BACKGROUND';document.body.appendChild(mark)});
  for(const [language,width,labels] of [
    ['ckb',320,['ڕاپۆرتی خاوەن‌کار','هەولێر','دووبارە','قەرزی کڕیاران','گەڕاندنەوە پشتڕاست کرایەوە']],
    ['ar',390,['تقرير المالك','أربيل','تحتاج إعادة عدّ','ذمم العملاء','تم التحقق من الاستعادة']],
    ['en',1280,['Owner report','Erbil','Recount needed','Receivables by branch','Restore verified']],
  ]){
    await p.setViewportSize({width,height:850});
    // Observe the visible report after the language bundle lands. Returning
    // the bundle-loading promise over CDP can lose the context mid-switch.
    await setSiteLanguage(p,language);
    await dialog.getByText(labels[0],{exact:true}).first().waitFor({state:'visible'});
    await dialog.evaluate(node=>node.querySelectorAll('details').forEach(d=>d.open=true));
    const body=await dialog.innerText();
    for(const label of labels)assert.ok(body.includes(label),label+' / '+body.slice(0,400));
    assert.equal(await dialog.locator('img').count(),0);
    assert.equal(await dialog.getAttribute('dir'),language==='en'?'ltr':'rtl');
    assert.equal(await dialog.locator('.gb-cell').nth(1).locator('strong').innerText(),'8');
    assert.equal(await dialog.locator('.gb-cell').nth(2).locator('strong').innerText(),'3');
    const nums=key=>dialog.locator('[data-summary='+key+'] tbody tr').evaluateAll(rows=>
      rows.map(row=>Array.from(row.cells).slice(1).map(cell=>Number(cell.textContent.trim()))));
    assert.deepEqual(await nums('flowBranch'),[[19,11,10,7]]);
    assert.deepEqual(await nums('checkBranch'),[[17,2,3,0],[0,0,0,1]]);
    assert.deepEqual(await dialog.locator('.gb-grid,.gb-cell,.gb-tools,.gb-form,.gb-body,button,details,summary').evaluateAll(nodes=>
      nodes.filter(el=>el.scrollWidth>el.clientWidth+3).map(el=>[el.tagName,el.className,el.scrollWidth,el.clientWidth])),[]);
    const pending=p.waitForEvent('download',{timeout:12000});
    await csv.click();const download=await pending;
    assert.match(download.suggestedFilename(),new RegExp('-'+language+'\\.csv$'));
    const bytes=await readFile(await download.path(),'utf8');
    assert.ok(bytes.startsWith('\ufeff')&&bytes.includes(labels[0])&&bytes.includes(labels[3]),JSON.stringify([bytes.charCodeAt(0),bytes.slice(0,146),bytes.includes(labels[3])]));
    assert.ok(bytes.includes('"\u0027 =1+1, ""<img src=x>"""')&&bytes.includes(',-0.85'));
    assert.ok(bytes.includes(',19,11,10,7')&&bytes.includes(',17,2,3,0'));
    assert.ok(!bytes.includes('PRIVATE-BACKGROUND')&&!bytes.includes('undefined'));
    await print.click();
    await p.waitForFunction(()=>window.fixturePrint===true);
    await p.emulateMedia({media:'print'});
    const paper=p.locator('#gc-management-print');
    assert.ok(await paper.isVisible());
    assert.ok(!await p.locator('#private-in-background').isVisible());
    assert.deepEqual(await p.evaluate(()=>Array.from(document.body.children).filter(e=>e.getClientRects().length&&e.id!=='gc-management-print')
      .map(e=>[e.tagName,e.id,e.className,getComputedStyle(e).display])),[]);
    assert.equal(await p.locator('body').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
    assert.equal(await paper.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
    assert.equal(await paper.locator('table').count(),13);
    assert.equal(await paper.locator('img,button,a').count(),0);
    if(process.env.GC_BROWSER_ENGINE!=='webkit'){
      const file=await p.pdf({format:'A4',preferCSSPageSize:true,printBackground:true,
        ...(profile?{path:profile+'-'+language+'.pdf'}:{})});
      assert.ok(file.byteLength>10000);
    }
    await p.emulateMedia({media:'screen'});
    // An iPhone says that printing has ended while its print window is still open: the report stays, unseen, until the next touch.
    await p.evaluate(()=>{window.fixturePrint=false;window.dispatchEvent(new Event('afterprint'))});
    assert.deepEqual([await paper.count(),await paper.isVisible()],[1,false]);
    await p.waitForTimeout(700);
    await dialog.locator('.gb-body').click({position:{x:2,y:2}});
    assert.deepEqual([await paper.count(),await p.locator('.gc-report-printing').count()],[0,0]);
    if(profile)await dialog.screenshot({path:profile+'-'+language+'.png'});
  }
  assert.equal(requests.length,1);
  await form.locator('select').selectOption('month');
  await form.locator('input').fill('2020-02-29');
  assert.ok(await print.isDisabled());assert.ok(await csv.isDisabled());
  stale=true;
  await form.locator('button').click();
  await dialog.getByText('Older than 36 hours',{exact:true}).first().waitFor({state:'attached',timeout:10000});
  assert.deepEqual(requests.at(-1),{day:'2020-02-29',period:'month'});
  assert.ok((await dialog.innerText()).includes('2020-02-01'));
  inconsistent=true;
  await dialog.locator('[data-work-refresh]').click();
  await print.waitFor({state:'detached'});
  await dialog.locator('.gb-warn').first().waitFor();
  assert.equal(await csv.count(),0);
  inconsistent=false;older=true;
  await dialog.locator('[data-work-refresh]').click();
  await print.waitFor();
  assert.equal(await dialog.locator('[data-summary=checkBranch]').count(),0);
  older=false;
  blocked=true;await dialog.locator('[data-work-refresh]').click();
  await dialog.locator('.gb-warn').first().waitFor();
  assert.equal(await print.count(),0);
  blocked=false;await dialog.locator('[data-work-refresh]').click();
  await print.waitFor();
  await dialog.locator('[data-gb-close]').click();
  assert.deepEqual(errors,[]);
  await context.close();
  const count=requests.length;
  for(const role of ['admin','accountant','warehouse']){
    const view=await staffPage(browser,{tab:'overview',overrides:overrides(role)});
    await view.page.locator('.tower-hero').waitFor();
    await view.page.evaluate(()=>window.GCTools.open('management'));
    assert.equal(await view.page.locator('[data-work=management],[data-tool=management]').count(),0);
    await view.context.close();
  }
  assert.equal(requests.length,count);
  console.log('✓ Owner-only management report, period filters, split inventory, three locales, mobile layout, spreadsheet safety and print isolation');
} finally{await browser.close()}
