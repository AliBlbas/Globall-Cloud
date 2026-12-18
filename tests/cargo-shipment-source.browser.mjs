// Run against the local fixture server with GC_SITE_URL.
import {installMocks,seedSession} from './harness/mock-supabase.mjs';
import {launchStaffBrowser} from './harness/staff-page.mjs';
import assert from 'node:assert/strict';
const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const b=await launchStaffBrowser();
try {
for(const width of [375,1280]){
 const c=await b.newContext({baseURL,serviceWorkers:'block',viewport:{width,height:812}});
 await c.routeWebSocket('**/*',()=>{});
 await c.route('**/*', route=>route.request().method()==='GET' && new URL(route.request().url()).origin===baseURL ? route.continue() : route.abort());
 await seedSession(c,'staff');
 const page=await c.newPage();await installMocks(page,{role:'staff'});await page.goto('/staff-os-v5.html?tab=shipments');
 await page.waitForFunction(()=>typeof window.gcStaffLoadTab==='function' && window.__gcStaffEnhancementsLoaded && document.getElementById('logoutBtn'));
 const labels={dubai:'دوبەی',china:'چین',usa:'ئەمریکا',erbil:'هەولێر'};

 for(const mode of ['shipments','warehouses']){
  for(const place of Object.keys(labels)){
   if(width===375){await page.locator('#gcStaffMobileDock [data-mobile-tab="'+mode+'"]').click();}
   else await page.evaluate(m=>gcStaffLoadTab(m),mode);
   const attr = mode === 'warehouses' ? 'data-warehouse-place' : 'data-place';
   await page.locator('#view [' + attr + ']').first().waitFor();
   assert.equal(await page.locator('#view [' + attr + ']').count(),4);
   await page.locator('#view [' + attr + '="' + place + '"]').click();
   if(mode==='warehouses'&&place==='erbil'){
    for(const origin of ['china','dubai','usa']){
     assert.equal(await page.locator('#view [data-warehouse-origin]').count(),3);
     await page.locator('[data-warehouse-origin="'+origin+'"]').click();await page.locator('[data-erbil-sources-back]').waitFor();
     assert.ok((await page.locator('#view h1').innerText()).includes(labels[origin]));
     assert.equal(await page.locator('#view [data-warehouse-shipments], #view [data-branch-tab]').count(),0);
     await page.locator('[data-erbil-sources-back]').click();
    }
   } else {
    await page.waitForFunction(([m,p])=>window.gcCargoKit.state.ctx===(m==='warehouses'?'wh-':'loads-')+p,[mode,place]);
    await page.locator('#view h1').first().waitFor();
    assert.equal(await page.locator('#view [data-branch-tab]').count(),0);
   }
  }
 }
 console.log(width,'cargo and warehouse pickers, three Erbil origins passed');await c.close();
}
}finally{await b.close()}
