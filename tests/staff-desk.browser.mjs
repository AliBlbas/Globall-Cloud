// Staff daily workflow on the built site. Identity, data and writes are local fixtures.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage, setSiteLanguage } from './harness/staff-page.mjs';
import { staffProfile } from './harness/mock-supabase.mjs';
import { unreadableIn } from './harness/readable.mjs';

const browser=await launchStaffBrowser();
const groups={daily:'.ws-board',follow:'.gc-dashboard-quick',reports:'.tower-grid',tools:'[data-biz-tools]'};
async function show(page,name) {
  await page.locator(`[data-ws-space="${name}"]`).click();
  await page.locator(groups[name]).waitFor();
  const pressed=page.locator('.ws-spaces [aria-pressed=true]');
  assert.equal(await pressed.getAttribute('data-ws-space'),name);
  for (const [key,selector] of Object.entries(groups)) {
    assert.equal(await page.locator(selector).isVisible(),key===name,key+' while viewing '+name);
  }
}
async function fits(page,selector) {
  const problems=await page.evaluate(query=>{
    const list=[...document.querySelectorAll(query)];
    return list.filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+2)
      .map(el=>[el.id||el.className,el.clientWidth,el.scrollWidth]);
  },'html, .topbar, .ws-spaces, .ws-spaces button, '+selector);
  assert.deepEqual(problems,[],'Clipping at '+page.viewportSize().width);
  assert.deepEqual(await page.evaluate(unreadableIn,'.topbar, .ws-spaces, '+selector),[]);
}
const finance={kind:'finance',summary:{},customers:[],transactions:[],company_costs:[],cash_entries:[],cash_balances:[]};
try {
  const {page,context,errors,seen}=await staffPage(browser,{tab:'overview',overrides:{
    'fn:finance-control':finance,'fn:finance-control/':finance,
    'fn:account-admin/':{items:[
      {action:'cargo.erbil_scanned',created_at:'2026-12-23T09:00:00Z',staff_name:'Customer',target_id:'GC-100',details:'Sample'},
      {action:'cargo.load_updated',created_at:'2026-12-18T05:00:00Z',details:{note:'<box> checked '+ 'x'.repeat(130)}},
    ]},
  }});
  const listReads=()=>seen.filter(s=>s.includes('/cargo-loads?view=loads')).length;
  await page.locator('.ws-row').first().waitFor();
  await page.locator('[data-ws-space=tools]').waitFor();
  const initial=listReads();
  assert.ok(initial);
  assert.equal(await page.locator('#view').getAttribute('data-ws-home'),'daily');
  assert.ok((await page.locator('.topbar').boundingBox()).height<=72);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=2*innerHeight));
  assert.ok(await page.locator('.ws-row').nth(1).evaluate(el=>
    el.getBoundingClientRect().bottom<=document.getElementById('gcStaffMobileDock').getBoundingClientRect().top));
  const more=page.locator('#wsOptionsButton'), options=page.locator('#wsOptions');
  await more.click();
  assert.equal(await more.getAttribute('aria-expanded'),'true');
  assert.ok(await options.evaluate(el=>el.contains(document.activeElement)));
  await fits(page,'#wsOptions, #wsOptions button');
  await page.keyboard.press('Escape');
  assert.ok(await more.evaluate(el=>document.activeElement===el));
  assert.ok(await options.isHidden());
  await more.click();
  await page.locator('#pageTitle').click();
  assert.ok(await options.isHidden());
  await more.click();
  const theme=await page.locator('html').getAttribute('data-gc-theme');
  await options.locator('[data-staff-theme]').click();
  await page.waitForFunction(old=>document.documentElement.dataset.gcTheme!==old,theme);
  assert.ok(await options.isHidden());

  await page.locator('[data-ws-mode=sea]').click();
  await show(page,'follow');
  await show(page,'reports');
  await show(page,'tools');
  const toolsets=page.locator('.ws-tool-set:visible');
  await page.locator('[data-tool=assurance]').first().waitFor();
  assert.equal(await toolsets.count(),3);
  assert.equal(await page.locator('[data-biz-tools] > button').count(),0);
  for (const [lang,width,heading] of [['en',320,'Warehouse & tasks'],['ar',1280,'المستودع والمهام'],['ckb',390,'کۆگا و کارەکان']]) {
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    await page.locator('#ws-operations').filter({hasText:heading}).waitFor();
    assert.equal(await page.locator('#view').getAttribute('data-ws-home'),'tools');
    await fits(page,'.ws-tool-set,.ws-tool-set button');
  }
  await show(page,'daily');
  assert.equal(await page.locator('[data-ws-mode=sea]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('.ws-row .ws-code').innerText(),'CN-SEA-1');
  assert.equal(listReads(),initial,'Switching dashboards must reuse the load list');
  await fits(page,'.ws-board, .ws-row');
  await show(page,'reports');
  await page.locator('[data-flow-mode=air]').click();
  const rows=page.locator('.gcs-load-row'), filter=page.locator('.gcs-filter .ws-fold');
  await rows.first().waitFor();
  assert.equal(await rows.count(),2);
  assert.equal(await filter.getAttribute('aria-expanded'),'true');
  const mode=page.locator('[data-directory-mode]');
  assert.ok(await mode.isVisible());
  assert.equal(await mode.inputValue(),'air');
  await filter.click();
  assert.equal(await filter.locator('bdi').innerText(),'1');
  assert.ok(await mode.isHidden());
  await page.locator('[data-directory-reset]').click();
  assert.equal(await rows.count(),6);
  assert.ok(await filter.locator('bdi').isHidden());
  assert.ok(await page.locator('[data-directory-q]').isVisible());
  await filter.click();
  await mode.selectOption('sea');
  assert.equal(await rows.count(),1);
  await page.setViewportSize({width:1280,height:844});
  assert.ok(await filter.isHidden());
  assert.equal(await mode.inputValue(),'sea');
  assert.ok(await mode.isVisible());
  await page.locator('.gc-side [data-tab=customers]').click();
  await page.locator('#customerScanner').waitFor();
  const invite=page.locator('#exportUnlinkedCustomers');
  await invite.waitFor({state:'attached'});
  assert.ok(await invite.isHidden());
  await page.locator('.customer-control-hero .ws-fold').click();
  assert.ok(await invite.isVisible());
  // Some account actions are inserted after #customerScanner. They must not
  // compress the line about the customers into a vertical strip beside the expanded controls.
  const customerBar=page.locator('.customer-control-hero');
  await customerBar.locator('[data-gco-open=phones]').waitFor();
  for (const [width,lang] of [[375,'ckb'],[1024,'ar'],[901,'en'],[1280,'en']]) {
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    await fits(page,'.customer-control-hero, .customer-control-hero .btn');
    // Written on one line as long as the bar has room for it, on two at most.
    const [height,line]=await customerBar.locator('[data-directory-count]').evaluate(el=>[el.getBoundingClientRect().height,parseFloat(getComputedStyle(el).lineHeight)]);
    assert.ok(height>0 && height<=line*2+2, 'The line about the customers must stay legible at '+width+': '+height);
  }
  const logReads=()=>seen.filter(s=>s.includes('account-admin/?kind=log')).length;
  const beforeLog=logReads(); // Overview already read the recent actions card.
  await page.locator('.gc-side [data-tab=activity]').click();
  const search=page.locator('#auditSearch');
  const log=page.locator('#auditRows');
  const moreDetails=log.locator('details');
  await moreDetails.waitFor();
  await fits(page,'.ws-history, #auditRows td');
  assert.equal(await moreDetails.evaluate(el=>el.open),false);
  for (const [width,lang,label,month] of [
    [320,'en','Scanned in Erbil','December'],
    [375,'ar','مسح في أربيل','كانون الأول'],
    [390,'ckb','لە هەولێر سکان کرا','کانوونی یەکەم'],
  ]) {
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    await log.locator('.pill').filter({hasText:label}).waitFor();
    await log.locator('tr').first().getByText(month,{exact:false}).waitFor();
    await search.fill(label);
    await log.locator('.pill').filter({hasText:label}).waitFor();
    assert.equal(await log.locator('tr').count(),1);
    assert.equal(await log.locator('td:nth-child(2) bdi').innerText(),'Customer');
    await fits(page,'.ws-history, #auditRows td');
    await search.fill('CHECKED');
    await moreDetails.locator('bdi').waitFor();
    assert.ok(await moreDetails.evaluate(el=>el.open));
    assert.match(await moreDetails.innerText(),/<box>/);
    assert.equal(await log.locator('box').count(),0);
    await fits(page,'.ws-history, #auditRows details');
    await search.fill('missing-example');
    await log.locator('.empty').waitFor();
    await fits(page,'.ws-history, #auditRows .empty');
    await search.fill('');
    await moreDetails.waitFor();
  }
  assert.equal(logReads(),beforeLog+1,'History should filter in memory');
  await page.setViewportSize({width:1280,height:844});
  await page.locator('.gc-side [data-tab=finance]').click();
  await page.locator('#newFinance').waitFor();
  const backup=page.locator('#finBackupBtn');
  await backup.waitFor({state:'attached'});
  assert.ok(await backup.isHidden());
  await page.locator('#financeTop .ws-fold').click();
  await backup.waitFor();
  await setSiteLanguage(page,'en');
  await page.locator('#financeTop .ws-fold').filter({hasText:'Reports & tools'}).waitFor();
  assert.ok(await backup.isVisible());
  // In-place sign-in renders a new direct child of #app. Isolate the dock's
  // lifecycle from Auth and make sure links and logout use the current shell.
  const rebound=await page.evaluate(async()=>{
    const app=document.getElementById('app'), next=app.querySelector('.gc-shell').cloneNode(true);
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    next.querySelector('[data-tab=finance]').remove();
    next.querySelector('#gcStaffMobileMenuButton').remove();
    next.querySelector('#sideName').textContent='Example B';
    let signOut=0;
    next.querySelector('#logoutBtn').onclick=()=>signOut++;
    app.replaceChildren();
    await frame();
    app.append(next);
    await frame();
    document.querySelector('#gcStaffMobileMenuButton').click();
    document.querySelector('.gc-staff-mobile-user button').click();
    return [document.querySelector('.gc-staff-mobile-user b').textContent,signOut,
      !!document.querySelector('#gcStaffMobileDock [data-mobile-tab=finance]'),
      !!document.querySelector('#gcStaffMobileDock [data-mobile-tab=customers]')];
  });
  assert.deepEqual(rebound,['Example B',1,false,true]);
  assert.deepEqual(errors,[]);
  await context.close();

  const worker=await staffPage(browser,{tab:'overview',width:320,overrides:{
    'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'warehouse_erbil',branch:'erbil'}},
  }});
  await show(worker.page,'tools');
  await worker.page.locator('[data-biz=warehouse]').first().waitFor();
  assert.equal(await worker.page.locator('[data-biz=owner],[data-tool=management],[data-mobile-tab=finance]').count(),0);
  assert.ok(await worker.page.locator('#ws-management').isHidden());
  await worker.page.locator('#gcStaffMobileMenuButton').click();
  const drawer=worker.page.locator('#gcStaffMobileDrawer');
  await drawer.waitFor();
  assert.equal(await drawer.locator('[data-mobile-tab=finance]').count(),0);
  await drawer.locator('summary').click();
  await drawer.locator('[data-mobile-tab=loads-erbil]').waitFor();
  await fits(worker.page,'#gcStaffMobileDrawer, #gcStaffMobileDrawer button');
  assert.deepEqual(worker.errors,[]);
  await worker.context.close();
  console.log('Staff overview density, tools by role, language, keyboard, filters, customer and finance controls passed');
} finally { await browser.close(); }
