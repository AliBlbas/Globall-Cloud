// Playwright against the published staff application. The harness blocks all
// external requests, including auth, realtime, database and cargo services.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock, staffProfile } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const stats = '.ws-stat .ws-value bdi';
const codes = '.ws-list .ws-code';
const overflow = async (page,more='') => page.evaluate(extra=>{
  const selectors = 'html, #view, .topbar, .ws-search > span, #pageTitle, .ws-board, .ws-row, .ws-focus, .ws-panel, .ws-stat, .ws-legend button, .ws-hub, .ws-hub .gcs-places button, .ws-hub .ws-routes, .ws-finder, .ws-results button, #gcStaffMobileDock, .ws-welcome h1, .gc-load-flow, .gcs-directory, .gcs-load-row, .tower-mode-strip';
  return [...document.querySelectorAll(selectors+extra)].filter(el=>el.clientWidth>0 && el.scrollWidth>el.clientWidth+1)
    .map(x=>[x.id||x.className,x.scrollWidth,x.clientWidth]);
},more);
const checkPhoto=async (locator,name,pseudo=null)=>{
  const result=await locator.evaluate(async(el,pseudo)=>{
    const style=getComputedStyle(el,pseudo);
    const raw=style.backgroundImage.match(/url\(["']?([^"')]+)/)?.[1];
    if (!raw || new URL(raw).origin!==location.origin) return null;
    const img=new Image();
    img.src=raw;
    await img.decode();
    return [new URL(img.src).pathname,img.naturalWidth,style.transform];
  },pseudo);
  const hero=name.startsWith('logistics-banner');
  const width=name==='logistics-banner-small'?640:hero?1280:500;
  assert.deepEqual(result,['/app/staff-photos/'+name+'.webp',width,'none']);
};
// A language may load its messages first (scripts/locale-split.mjs).
const choose = async (page,code) => {
  await page.locator('.top-actions [data-site-lang]').selectOption(code);
  await page.waitForFunction(value => window.GCLocale.lang === value, code);
};
const card = (page,key) => page.locator('[data-ws-filter="'+key+'"]');
const tab = (page,key) => page.evaluate(t=>window.gcStaffLoadTab(t),key);
const checkControls = async page=>{
  const controls=await page.evaluate(()=>[...document.querySelectorAll('.topbar :is(button,a,[data-site-lang]),.ws-board button, .ws-start button,#gcStaffMobileDock button')]
    .filter(x=>x.getClientRects().length).filter(x=>{
      const r=x.getBoundingClientRect();
      return r.width<43.9 || r.height<43.9 || r.left<-.5 || r.right>innerWidth+.5;
    }).map(x=>[x.id||x.className,x.offsetWidth,x.offsetHeight]));
  assert.deepEqual(controls,[], 'Small or off-screen action at '+page.viewportSize().width);
};
try {
  let mode='ok', follow=false;
  const {page,context,errors,seen} = await staffPage(browser,{tab:'overview',width:390,overrides:{
    'fn:operations-v4/':url=>{
      const kind=url.searchParams.get('kind');
      if (kind==='pricing') return {rates:[],exchange_rates:[],rules:[]};
      if (follow && kind==='alerts') return {items:[{title:'Read',read_at:'2026-01-01'},{title:'New'}]};
      if (follow && kind==='shipments') return {items:[{
        id:'sample',tracking_id:'REF-407',status:'in_transit',transport_mode:'land',eta:'2020-01-01',created_at:'2019-12-15'
      }]};
      return {items:[]};
    },
    'fn:cargo-loads':(url,request)=>{
      if(url.searchParams.get('view')==='debts') return {ok:true,total_due_usd:80,debtors:[
        {key:'one',gc_code:'GC-1005',name:'Test A',lines:1,billed_usd:60,paid_usd:5,due_usd:55},
        {key:'two',gc_code:'GC-1012',name:'Test B',lines:2,billed_usd:25,paid_usd:0,due_usd:25}
      ]};
      const response=cargoLoadsMock(url,request);
      if (url.searchParams.get('view')!=='loads') return response;
      if (mode==='missing') return {ok:false};
      if (mode==='empty') return {ok:true,loads:[]};
      if (mode==='partial') response.loads.find(x=>x.status==='arrived').delivered_lines=null;
      if (mode==='paged' || mode==='broken') {
        const start = Number(url.searchParams.get('offset')||0);
        response.total_loads=mode==='broken' && start ? 203 : 204;
        response.loads=Array.from({length:start?4:200},(_,i)=>({...response.loads[0],id:'unit-'+(i+start),load_code:'P-'+(i+start),status:start?'closed':'receiving'}));
      }
      if (mode==='long') {
        const first=response.loads[0];
        response.loads=Array.from({length:200},(_,index)=>({...first,id:String(index),load_code:'<b>UNTRUSTED</b>-'+'1234567890'.repeat(6)+index}));
      }
      return response;
    },
  }});
  page.setDefaultTimeout(13500);
  await page.locator('#wsList').waitFor();
  assert.deepEqual(await page.locator(stats).allTextContents(),['2','1','2','4']);
  assert.deepEqual(await page.locator('.ws-legend bdi').allTextContents(),['2','2','1']);
  assert.equal(await page.locator('.ws-donut bdi').textContent(),'5');
  await checkPhoto(page.locator('.tower-hero'),'logistics-banner-small','::before');
  const initialReads=()=>seen.filter(s=>s.startsWith('GET ') && s.includes('cargo-loads?view=loads')).length;
  assert.equal(initialReads(),1);
  await card(page,'shipped').click();
  assert.deepEqual(await page.locator(codes).allTextContents(),['DXB-AIR-1']);
  await card(page,'ready').click();
  assert.deepEqual(await page.locator(codes).allTextContents(),['53','CN-SEA-1']);
  await page.locator('[data-ws-mode=sea]').click();
  assert.deepEqual(await page.locator(codes).allTextContents(),['CN-SEA-1']);
  const sizes=[320,360,375,390,430,520,540,600,650,651,720,760,761,768,820,900,901,940,990,991,1024,1100,1121,1280,1440];
  for (const lang of ['ar','en','ckb']) {
    await choose(page,lang);
    assert.equal(await page.locator('[data-ws-mode=sea]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#view .ws-code').innerText(),'CN-SEA-1');
    assert.equal(await page.locator('.tower-meta-date bdi').getAttribute('dir'),lang==='en'?'ltr':'rtl');
    assert.equal(await page.locator('.ws-photo-source,.ws-individual,.gc-dashboard-quick [data-individual],a[href*="/staff-photos/credits"]').count(),0);
    if (lang==='ckb') assert.doesNotMatch(await page.locator('.ws-stamp').innerText(),/[a-z]/i);
    for (const width of sizes) {
      await page.setViewportSize({width,height:844});
      assert.deepEqual(await overflow(page),[],lang+' overflow at '+width);
      await checkControls(page);
    }
  }
  await checkPhoto(page.locator('.tower-hero'),'logistics-banner','::before');
  assert.equal(initialReads(),1,'Changing language or filter fetched cargo again');
  console.log('75 language and width combinations passed');
  await page.setViewportSize({width:390,height:844});
  await page.locator('[data-ws-clear]').click();
  await page.locator('[data-ws-more]').click();
  assert.equal(await page.locator(codes).count(),5);
  await page.locator('[data-ws-more]').click();
  assert.equal(await page.locator(codes).count(),4);
  await page.locator('[data-ws-more]').click();
  await page.locator('.ws-row').filter({hasText:'CN-SEA-1'}).click();
  await page.locator('#view .gl [data-back]').waitFor();
  assert.match(await page.locator('#view').innerText(),/CN-SEA-1/);
  assert.equal(initialReads(),1,'Direct links should not reload the branch totals');
  await page.locator('#view [data-back]').first().click();
  await page.locator('[data-place=dubai]').waitFor();
  assert.deepEqual(await overflow(page),[]);
  await page.locator('[data-place=dubai] .ws-branch-tally bdi').waitFor();
  assert.equal(initialReads(),2,'Visible branches refresh their totals once');
  assert.equal(await page.locator('.ws-branch-graphic').count(),4);
  assert.ok(await page.locator('[data-load-directory]').evaluate(el=>el===el.parentElement.firstElementChild));
  await page.locator('[data-directory-branches]').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'gcBranchOperations');
  for(const [key,name] of Object.entries({dubai:'dubai',china:'shanghai',usa:'manhattan',erbil:'erbil'})){
    await checkPhoto(page.locator('.ws-city-'+key),name);
  }
  const originalSize=page.viewportSize();
  for (const width of [320,390,600,760,900,1130,1131,1320,1366,1440,390]) {
    await page.setViewportSize({width,height:originalSize.height});
    const clipped=await page.locator('.ws-hub [data-place]').evaluateAll(cards=>cards.filter(el=>{
      const image=el.querySelector('.ws-branch-graphic').getBoundingClientRect();
      const modes=Array.from(el.querySelectorAll('.ws-routes > span'),mode=>mode.offsetTop);
      return !image.width || Math.abs(image.width*5/8-image.height)>1
        || el.scrollHeight>el.clientHeight+2 || new Set(modes).size>1;
    }).map(el=>el.dataset.place));
    assert.deepEqual(clipped,[],'Check 8:5 photo and single row of transport modes after resizing to '+width);
    assert.deepEqual(await overflow(page),[]);
  }
  await page.setViewportSize(originalSize);
  assert.equal(await page.locator('.ws-photo-source,[data-old-shipments],a[href*="/staff-photos/credits"]').count(),0);
  // The previous artwork and its attribution archive stay intact outside the workspace.
  const sources=await context.newPage();
  await sources.goto('/app/staff-photos/credits.html');
  assert.equal(await sources.locator('li a[href^="https://commons.wikimedia.org/"]').count(),5);
  assert.equal(await sources.locator('li a[href^="https://creativecommons.org/licenses/"]').count(),5);
  assert.ok(await sources.evaluate(()=>[...document.images].every(img=>img.naturalWidth>0)));
  await sources.setViewportSize({width:320,height:640});
  assert.deepEqual(await overflow(sources),[]);
  await sources.close();
  console.log('Both dashboard banner sizes, four branch photos and separate attribution archive passed');
  assert.equal(await page.locator('[data-place=dubai] .ws-icon-sea').count(),1);
  assert.equal(await page.locator('[data-place=usa] .ws-icon-sea').count(),0);
  await page.locator('[data-place=china]').click();
  await page.locator('#view .gl-region-card').waitFor();
  await page.keyboard.press('Control+k');
  const search=page.locator('dialog.ws-finder input');
  await search.waitFor();
  await search.fill('٥٣');
  await page.locator('[data-ws-result] bdi').filter({hasText:/^53$/}).waitFor();
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(()=>document.activeElement.querySelector('bdi')?.textContent),'53');
  await page.keyboard.press('Enter');
  await page.locator('#view .gl [data-back]').waitFor();
  assert.ok(seen.some(s=>s.includes('cargo-loads?view=load&id=') && s.endsWith('0053')));
  assert.equal(await page.locator('.ws-finder').count(),0);
  await page.locator('.ws-search').click();
  await search.fill('گۆڕەپانی نادیار');
  await page.locator('.ws-results p').filter({hasText:'هیچ'}).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.ws-finder').waitFor({state:'detached'});
  assert.ok(await page.locator('.ws-search').evaluate(el=>document.activeElement===el));
  await choose(page,'en');
  await page.locator('.ws-search').click();
  await search.fill('warehouse');
  await page.locator('.ws-results').getByRole('button',{name:'Warehouse',exact:true}).click();
  await page.locator('[data-warehouse-place=erbil]').waitFor();
  assert.equal(await page.locator('.ws-photo-source,[data-old-shipments],a[href*="/staff-photos/credits"]').count(),0);
  await page.locator('[data-warehouse-place=erbil]').click();
  await page.waitForFunction(()=>document.getElementById('view').dataset.gcView==='wh-erbil');
  await page.locator('.ws-alert').click();
  await page.locator('#gcDubaiAlertFilter').waitFor();
  console.log('Filters, shipment details, keyboard, section and load-code search, alerts and branches passed');
  follow=true;
  await tab(page,'overview');
  await page.locator('.ws-notice').waitFor();
  assert.equal(await page.locator('.ws-alert bdi').innerText(),'1');
  await page.locator('.ws-notice').click();
  assert.ok(await page.locator('.gc-dashboard-priority').evaluate(el=>el.contains(document.activeElement)));
  assert.equal(await page.locator('[data-individual], #shipmentCards').count(),0);
  await page.locator('[data-ws-space=reports]').click();
  assert.equal(await page.locator('.tower-kpi-accent strong').innerText(),'6');
  assert.deepEqual(await page.locator('.gc-load-flow b').allTextContents(),['2','1','2','1']);
  assert.ok(!seen.some(s=>s.includes('kind=shipments')), 'Legacy list read from the dashboard');
  const directory = page.locator('[data-directory-index]');
  for (const [stage,count] of [['shipped',1],['receiving',2],['closed',1],['arrived',2]]) {
    await page.locator('.gc-load-flow [data-flow-status='+stage+']').click();
    await directory.first().waitFor();
    assert.equal(await page.locator('[data-directory-status]').inputValue(),stage);
    assert.equal(await directory.count(),count);
    assert.deepEqual(await directory.locator('.gcs-state').evaluateAll(rows=>rows.map(r=>r.dataset.stage)),Array(count).fill(stage));
    if(stage==='arrived') {
      await page.locator('[data-directory-q]').fill('٥٣');
      assert.deepEqual(await directory.locator('.gcs-quantities bdi').allTextContents(),['5','18']);
      assert.equal(await directory.locator('time').getAttribute('datetime'),'2026-12-05T06:00:00.000Z');
      assert.equal(await directory.count(),1);
      await directory.first().click();
      await page.locator('#view .gl [data-back]').first().click();
      await directory.first().waitFor();
      assert.equal(await page.locator('[data-directory-status]').inputValue(),'arrived');
      assert.equal(await page.locator('[data-directory-q]').inputValue(),'٥٣');
      assert.equal(await directory.count(),1);
      await page.locator('[data-directory-reset]').click();
      assert.equal(await directory.count(),6);
      for(const lang of ['ckb','ar','en']) {
        await choose(page,lang);
        for (const width of [320,390,900]) {
          await page.setViewportSize({width,height:844});
          assert.deepEqual(await overflow(page),[],lang+' load directory '+width);
        }
      }
    }
    await tab(page,'overview');
    await page.locator('#wsList').waitFor();
    await page.locator('[data-ws-space=reports]').click();
  }
  await page.locator('[data-load-accounts]').click();
  const debts = page.locator('[data-history=debts] tr[data-acc]');
  await debts.first().waitFor();
  assert.equal(await debts.count(),2);
  assert.match(await debts.first().innerText(),/GC-1005/);
  await page.locator('#view [data-back]').first().click();
  await directory.first().waitFor();
  assert.equal(await directory.count(),6);
  assert.equal(seen.filter(x=>x.includes('view=debts')).length,1);
  await tab(page,'overview');
  await page.locator('[data-ws-space=reports]').click();
  await page.locator('[data-flow-mode=sea]').click();
  await directory.first().waitFor();
  assert.equal(await directory.count(),1);
  assert.match(await directory.innerText(),/CN-SEA-1/);
  await tab(page,'overview');
  await page.locator('[data-ws-space=reports]').click();
  await page.locator('[data-flow-origin=china]').click();
  await directory.first().waitFor();
  assert.equal(await directory.count(),2);
  await tab(page,'overview');
  await page.locator('[data-ws-space=reports]').click();
  await page.locator('.tower-flow-card .card-head [data-jump=shipments]').click();
  await directory.first().waitFor();
  assert.equal(await directory.count(),6);
  await tab(page,'overview');
  await page.locator('[data-ws-space=follow]').click();
  await page.locator('[data-customer-status-filter="unlinked"]').click();
  await page.locator('#customerStatusFilter').waitFor();
  assert.equal(await page.locator('#customerStatusFilter').inputValue(),'unlinked');
  follow=false;
  mode='missing';
  await tab(page,'overview');
  await page.locator('[data-ws-retry]').waitFor();
  assert.deepEqual(await page.locator(stats).allTextContents(),['—','—','—','—']);
  mode='empty';
  await page.locator('[data-ws-retry]').click();
  await page.locator('.ws-empty').waitFor();
  assert.deepEqual(await page.locator(stats).allTextContents(),['0','0','0','0']);
  assert.equal(await page.locator('.ws-donut circle').count(),1);
  assert.equal(await page.locator('.ws-notice').count(),0);
  await page.waitForFunction(()=>document.querySelector('.tower-kpi-accent strong')?.textContent==='0');
  assert.deepEqual(await page.locator('.gc-load-flow b').allTextContents(),['0','0','0','0']);
  mode='paged';
  await tab(page,'overview');
  await page.locator('#wsList').waitFor();
  await page.waitForFunction(()=>document.querySelector('.tower-kpi-accent strong')?.textContent==='204');
  assert.deepEqual(await page.locator('.gc-load-flow b').allTextContents(),['200','0','0','4']);
  assert.equal(await page.locator('.ws-limit').count(),0);
  await page.locator('[data-ws-space=reports]').click();
  await page.locator('[data-flow-status=closed]').click();
  await directory.first().waitFor();
  assert.equal(await directory.count(),4);
  assert.match(await directory.last().innerText(),/P-203/);
  mode='broken';
  await tab(page,'overview');
  await page.locator('[data-ws-retry]').waitFor();
  assert.equal(await page.locator('.tower-kpi-accent strong').innerText(),'—');
  assert.deepEqual(await page.locator('.gc-load-flow b').allTextContents(),['—','—','—','—']);
  mode='partial';
  await tab(page,'overview');
  await page.locator('#wsList').waitFor();
  assert.deepEqual(await page.locator(stats).allTextContents(),['2','1','2','—']);
  assert.ok(await card(page,'ready').isDisabled());
  mode='long';
  await tab(page,'overview');
  await page.locator('.ws-limit').waitFor();
  assert.equal(await page.locator('.ws-code b').count(),0);
  assert.equal(await page.locator('.ws-donut bdi').innerText(),'200');
  assert.deepEqual(await overflow(page),[]);
  await page.locator('.ws-search').click();
  await search.fill('missing_913');
  await page.locator('.ws-results .ws-limit').waitFor();
  assert.match(await page.locator('.ws-results [role="status"]').innerText(),/No results/);
  await search.fill('UNTRUSTED');
  assert.equal(await page.locator('.ws-results button').count(),200);
  assert.equal(await page.locator('.ws-results button b').count(),0);
  assert.deepEqual(await overflow(page),[]);
  await page.keyboard.press('Escape');
  assert.equal(seen.filter(req=>/^(POST|PUT|DELETE|PATCH) .*\/cargo-loads/.test(req)).length,0);
  assert.deepEqual(errors,[]);
  await context.close();

  const user={...staffProfile(),full_name:'<b>تاقیکردنەوە</b>'.repeat(8),role:'warehouse_uae',branch:'dubai'};
  const second=await staffPage(browser,{tab:'overview',width:320,overrides:{'fn:staff-auth-verify':{authorized:true,staff:user}}});
  await second.page.locator('#wsList').waitFor();
  assert.equal(await second.page.locator('.ws-welcome h1 b').count(),0);
  assert.ok(await second.page.locator('.ws-welcome h1').evaluate(el=>el.offsetHeight<=2*parseFloat(getComputedStyle(el).lineHeight)+1));
  await choose(second.page,'en');
  await second.page.locator('.ws-search').click();
  await second.page.locator('.ws-results button').first().waitFor();
  assert.doesNotMatch(await second.page.locator('.ws-results').innerText(),/Finance|Owner report|Owner dashboard/);
  assert.deepEqual(await overflow(second.page),[]);
  assert.deepEqual(second.errors,[]);
  await second.context.close();
  console.log('Failure, retry, empty, partial, untrusted content, 200-row limit and scoped navigation passed.');
} finally { await browser.close(); }
