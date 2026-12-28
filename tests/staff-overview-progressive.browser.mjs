import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { PROJECT_URL, staffProfile } from './harness/mock-supabase.mjs';

const gate = () => {
  let release;
  const wait = new Promise(resolve=>{ release=resolve; });
  return { wait, release };
};
const shipment = { id:'sample-load', load_code:'SEA-405', origin:'china', mode:'sea', status:'shipped' };
const cargo = name=>url=>url.origin===PROJECT_URL && url.pathname==='/functions/v1/cargo-loads' && url.searchParams.get('view')===name;
const get = (kind,path) => url=>url.origin===PROJECT_URL && url.pathname===path && url.searchParams.get('kind')===kind;
const browser = await launchStaffBrowser();
try {
  const shipments=gate(), alerts=gate(), finance=gate(), logs=gate(), outbox=gate();
  const calls=[];
  const {page,context,errors,seen}=await staffPage(browser, {
    tab:'overview', width:390,
    beforeNavigate: async page=>{
      const hold = (match,name,hold,body,status=200)=>page.route(match,async route=>{
        if(route.request().method()==='OPTIONS')
          return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
        if(route.request().method()!=='GET') return route.fallback();
        calls.push(name);
        await hold.wait;
        return route.fulfill({status,json:body,headers:{'access-control-allow-origin':'*'}});
      });
      const ops='/functions/v1/operations-v4/', account='/functions/v1/account-admin/';
      await hold(cargo('loads'),'shipments',shipments,{loads:[shipment],total_loads:1});
      await hold(get('alerts',ops),'alerts',alerts,{items:[{title:'OVERVIEW ALERT'}]});
      await hold(cargo('account_summary'),'finance',finance,{summary:{billed_usd:25,paid_usd:2,credit_usd:0,due_usd:23,debtors:1,unpriced_lines:0}});
      await hold(get('log',account),'logs',logs,{error:'Synthetic audit read unavailable'},503);
      await hold(get('outbox','/functions/v1/logistics-control-plane/'),'outbox',outbox,{items:[]});
    }
  });
  page.setDefaultTimeout(6000);
  await page.locator('[data-ws-space=follow]').click();
  await page.locator('.gc-dashboard-quick').waitFor();
  await page.locator('[data-ws-space=reports]').click();
  const kpi = label=>page.locator('.tower-kpis .kpi').filter({hasText:label}).locator('strong');
  assert.equal(await kpi('کۆی بارەکان').innerText(),'—','Pending shipments must not display zero');
  assert.equal(await kpi('ئاگاداریی نەخوێندراوەی ستاف').innerText(),'—','Pending alerts must not display zero');
  assert.ok(await page.locator('[data-process-in-app-outbox]').isDisabled());
  assert.equal(await page.locator('.gc-dashboard-health').count(),0,'Pending does not mean failed');
  await page.locator('[data-ws-space=daily]').click();
  await page.locator('.ws-board [aria-pressed]').first().waitFor();
  await page.locator('.ws-board').evaluate(el=>el.dataset.testRetained='yes');
  shipments.release();
  await page.waitForFunction(()=>document.querySelector('.tower-kpi-accent strong')?.textContent==='1');
  assert.equal(await kpi('ئاگاداریی نەخوێندراوەی ستاف').innerText(),'—');
  await page.locator('#wsList').waitFor();
  assert.equal(calls.filter(x=>x==='shipments').length,1,'One read supplies both the board and stages');
  assert.equal(await page.locator('.ws-board').getAttribute('data-test-retained'),'yes','Progressive data must not rebuild the cargo board');
  alerts.release();
  await page.locator('[data-ws-space=follow]').click();
  await page.locator('.gc-followup-action').filter({hasText:'OVERVIEW ALERT'}).waitFor();
  await page.locator('[data-ws-space=daily]').click();
  await page.locator('.ws-notice').waitFor();
  await page.locator('[data-ws-space=reports]').click();
  assert.equal(await kpi('ئاگاداریی نەخوێندراوەی ستاف').innerText(),'1');
  assert.equal(await kpi('کۆی نرخی بارەکان').innerText(),'—');
  logs.release();
  await page.locator('.gc-dashboard-health').waitFor();
  assert.equal(await kpi('کۆی بارەکان').innerText(),'1','Optional failure preserves good data');
  finance.release();
  await page.waitForFunction(()=>[...document.querySelectorAll('.tower-kpis strong')].some(el=>el.textContent.includes('25')));
  await page.evaluate(()=>window.gcStaffLoadTab('settings'));
  outbox.release();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.locator('#view').getAttribute('data-gc-view'),'settings');
  assert.equal(await page.locator('.tower-kpis').count(),0,'A late overview read must not replace the new tab');
  assert.ok(calls.includes('outbox'));
  assert.ok(!seen.some(x=>x.includes('?kind=pricing') || x.includes('?kind=notification')));
  assert.deepEqual(errors,[]);
  await context.close();

  const signedIn = await staffPage(browser,{
    tab:'overview',width:390,
    overrides:{'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'warehouse',branch:'dubai'}}}
  });
  await signedIn.page.locator('[data-ws-space=reports]').click();
  await signedIn.page.locator('.tower-kpis').waitFor();
  assert.equal(await signedIn.page.locator('[data-process-in-app-outbox]').count(),0);
  assert.ok(!signedIn.seen.some(x=>x.includes('view=account_summary') || x.includes('?kind=finance') || x.includes('?kind=outbox') || x.includes('?kind=log')));
  assert.equal(await signedIn.page.locator('.nav [data-tab="activity"], [data-jump="activity"]').count(),0,'Warehouse staff cannot open the audit log, so nothing may lead to it');
  await signedIn.page.setViewportSize({width:1280,height:900});
  const [routesCard,grid] = await signedIn.page.evaluate(()=>['.tower-grid>.card:last-child','.tower-grid'].map(s=>Math.round(document.querySelector(s).getBoundingClientRect().width)));
  assert.equal(routesCard,grid,'Without the recent actions card the routes card fills its row');
  assert.deepEqual(signedIn.errors,[]);
  await signedIn.context.close();
  console.log('PASS independent shipments/alerts, pending vs failure, cargo board, late response, and finance/outbox/audit permissions at 390px');
} finally {
  await browser.close();
}
