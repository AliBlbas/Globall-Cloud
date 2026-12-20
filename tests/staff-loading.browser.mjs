// Local test. Apply the same artificial download latency to each staff
// enhancement, recording real loader order, browser requests and failures.
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { readFileSync } from 'node:fs';
import { installMocks } from './harness/mock-supabase.mjs';
import assert from 'node:assert/strict';
const browser=await launchStaffBrowser();
// The preview server serves the build, where every ?v= is the file's content
// fingerprint. Read the loader that is served; it must list the same files, in
// the same order, as the source.
const scriptsOf=text=>[...text.split('const enhancementScripts = [')[1].split('];')[0].matchAll(/'(\/[^']+\.js\?v=[^']+)'/g)].map(m=>m[1]);
const src=readFileSync('public/staff-os-v5-enhancement-loader-20261017.js','utf8');
const assets=scriptsOf(src);
assert.ok(assets.length>20);
assert.deepEqual(assets.map(a=>a.split('?')[0]),scriptsOf(readFileSync('staff-os-v5-enhancement-loader-20261017.js','utf8')).map(a=>a.split('?')[0]));
const origin=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8788').origin;
assert.ok(['http://127.0.0.1:8788','http://127.0.0.1:8798','https://globall-local.test'].includes(origin));
const delay=Number(process.env.GC_STAFF_LATENCY||100);
const pause=ms=>new Promise(done=>setTimeout(done,ms));
try{
  const guest=await browser.newContext({baseURL:origin,serviceWorkers:'block'});
  await guest.routeWebSocket('**/*',()=>{});
  await guest.route('**/*', route=>route.request().method()==='GET'&&new URL(route.request().url()).origin===origin
    ?route.continue():route.abort());
  const login=await guest.newPage();
  const requested=[];
  login.on('request',req=>{
    const url=new URL(req.url());
    if(assets.includes(url.pathname+url.search)||url.pathname.startsWith('/app/staff-photos/'))requested.push(url.pathname);
  });
  await installMocks(login);
  await login.goto('/staff-os-v5.html?tab=overview');
  await login.locator('#loginEmail').waitFor();
  await login.waitForLoadState('networkidle');
  assert.deepEqual(requested,[]);
  assert.equal(await login.locator('[data-gc-warm],[data-gc-enhancement-script]').count(),0);
  await guest.close();
  console.log('Signed-out screen did not request optional tools or staff photographs');
  const durations=[];
  for(let pass=0;pass<3;pass++){
    let start=0,active=0,peak=0;
    const files=[];
    const {page,context,errors}=await staffPage(browser,{
      tab:'pricing',beforeNavigate:async p=>{
        await p.route(url=>url.origin===origin&&assets.includes(url.pathname+url.search),async route=>{
          const url=new URL(route.request().url());
          if(!start)start=performance.now();
          active++;peak=Math.max(peak,active);
          files.push(url.pathname+url.search);
          await pause(delay);
          active--;
          await route.fallback();
        });
      },
    });
    durations.push(Math.round(performance.now()-start));
    const info=await page.evaluate(()=>({
      executed:[...document.querySelectorAll('[data-gc-enhancement-script][data-gc-load-state="loaded"]')].map(s=>s.dataset.gcEnhancementScript),
      failures:window.__gcStaffEnhancementFailures,
      leftovers:document.querySelectorAll('link[data-gc-warm]').length,
    }));
    console.log(JSON.stringify({pass:pass+1,delay,peak,downloads:files.length,loaded:info.executed.length,elapsed:durations.at(-1)}));
    assert.deepEqual(info.executed,assets);
    assert.deepEqual(files.toSorted(),assets.toSorted());
    assert.deepEqual(info.failures,[]);assert.deepEqual(errors,[]);
    assert.equal(info.leftovers,0);
    if(src.includes('data-gc-warm')&&delay>=80)assert.ok(peak>1&&peak<=6);
    await context.close();
  }
  console.log('Median from first request to staff tools ready',durations.sort((a,b)=>a-b)[1],'ms');
}finally{await browser.close()}
