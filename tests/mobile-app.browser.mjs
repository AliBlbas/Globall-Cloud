// The app must open the original site without a second home screen. Exercise its
// markup, middleware and sign-in code with synthetic credentials only.
import assert from 'node:assert/strict';
import {launchStaffBrowser, onlySiteGet} from './harness/staff-page.mjs';
import {installMocks, sessionFor, customerPayload} from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const keys = {
  customer:'sb-ahslifnthiwfkmaswjno-auth-token',
  staff:'gc-staff-os-auth-v5-ahslifnthiwfkmaswjno',
};
const browser = await launchStaffBrowser();
const appUA = {userAgent:'Mozilla/5.0 AppleWebKit/605.1.15 Mobile/15E148 GloballCloudMobile/1.0'};
const login = {customer:'#loginId',staff:'#loginEmail',track:'#trackId'};
const visible = (p,sel) => p.locator(sel).waitFor({state:'visible'});
async function scenario(role, test, options={}) {
  const ctx = await browser.newContext({
    baseURL, viewport:{width:390,height:844}, hasTouch:true, isMobile:true,
    reducedMotion:'reduce', serviceWorkers:'block', timezoneId:'Asia/Baghdad', ...options,
  });
  try {
    await ctx.route('**/*',onlySiteGet(baseURL));
    await ctx.routeWebSocket('**/*',()=>{});
    const page = await ctx.newPage();
    page.setDefaultTimeout(14000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const seen = await installMocks(page,{role});
    await page.route('**/api/ready*',r=>r.fulfill({json:{status:'ready',ok:true}}));
    await test(page,seen);
    assert.deepEqual(errors,[]);
  } finally { await ctx.close(); }
}
async function fit(p,selector) {
  const issues = await p.evaluate(async selector=>{
    await document.fonts.ready;
    const errors=[];
    if (document.documentElement.scrollWidth > innerWidth+1) errors.push('page overflow');
    for (const node of document.querySelectorAll(selector)) {
      const {x,width,height}=node.getBoundingClientRect();
      if (width<43.5 || height<43.5 || x < -1 || x+width>innerWidth+1 || node.scrollWidth>node.clientWidth+2)
        errors.push(node.id||node.className);
    }
    return errors;
  },selector);
  assert.deepEqual(issues,[],p.url()+' '+JSON.stringify(p.viewportSize())+' '+issues);
}
async function originalPage(p) {
  await p.evaluate(()=>document.fonts.ready);
  assert.equal(await p.locator('#openMobileApp,[data-mobile-return],#installButton,#customerRoute,#staffRoute,#mobilePrivacy').count(),0);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
}
const staffLink='.auth-foot a[href="/staff"]';
try {
  for (const profile of [{},appUA]) {
    await scenario('anon', async p=>{
      await p.goto('/');
      await visible(p,'#loginId');
      await visible(p,staffLink);
      assert.equal(await p.locator('.auth-foot a').count(),1);
      assert.equal(await p.locator('link[rel=manifest]').getAttribute('href'),'/manifest.json');
      const manifest=await p.evaluate(async()=>await (await fetch('/manifest.json')).json());
      assert.deepEqual([manifest.id,manifest.start_url,manifest.scope,manifest.display],['/','/','/','standalone']);
      assert.ok(manifest.icons.some(i=>i.sizes==='512x512' && i.purpose==='any'));
      assert.ok(manifest.icons.some(i=>i.sizes==='192x192' && i.purpose==='any'));
      for(const width of [320,375,390,430,768,1024,1366]) {
        await p.setViewportSize({width,height:844});
        await originalPage(p);
      }
      await p.setViewportSize({width:390,height:844});
      await p.locator('#tabTrack').tap();
      await visible(p,'#trackId');
      await p.locator('#tabLogin').tap();
      await visible(p,'#loginId');
      await p.locator(staffLink).tap();
      await visible(p,'#loginEmail');
      assert.equal(p.url(),baseURL+'/staff');
      await originalPage(p);
      await p.goto('/app/',{waitUntil:'commit'});
      await p.waitForURL(baseURL+'/');
      await visible(p,'#loginId');
      await originalPage(p);
    },profile);
  }

  // Public help is available outside an account. A contact link only opens an
  // editable draft, never a phone call or an automatic send in this test.
  await scenario('anon',async p=>{
    await p.setViewportSize({width:320,height:600});
    for (const lang of ['en','ar','ckb']) {
      await p.goto('/app/privacy/#'+lang);
      await visible(p,'#'+lang);
      assert.equal(await p.locator('article:visible').count(),1);
      assert.equal(await p.locator('html').getAttribute('lang'),lang);
      await fit(p,'header a,article:not([hidden]) a');
      await p.locator('article:visible footer a').first().tap();
      await visible(p,'#'+lang);
      assert.equal(p.url(),baseURL+'/app/delete/#'+lang);
      await fit(p,'header a,article:not([hidden]) a');
      const draft=new URL(await p.locator('article:visible .action').getAttribute('href'));
      assert.equal(draft.origin+draft.pathname,'https://wa.me/9647507577137');
      assert.ok(draft.searchParams.get('text').includes('Globall Cloud'));
      assert.equal(await p.locator('article:visible a[href^="tel:"]').getAttribute('href'),'tel:+9647517271686');
      await p.locator('article:visible footer a').last().tap();
      await visible(p,'#loginId');
    }
  });
  // An async access check must hand a real link to the user. A script-only
  // redirect never reaches either mobile platform's external navigation guard.
  await scenario('customer',async p=>{
    const id='20000000-0000-4000-8000-000000000005';
    const destination='https://files.example.invalid/storage/v1/object/sign/shipment-documents/demo.pdf?token=fixture';
    let target=destination, approvals=0, opens=0;
    await p.context().route('https://files.example.invalid/**',async r=>{
      opens++;
      assert.equal(r.request().url(),destination);
      assert.equal(r.request().headers().referer,undefined);
      await r.fulfill({body:'Synthetic document',contentType:'text/plain'});
    });
    await p.route('**/functions/v1/customer-self*',async r=>{
      if (r.request().method()!=='GET') return r.fallback();
      const json=customerPayload();
      json.documents=[{id,title:'Sample file',document_status:'issued'}];
      await r.fulfill({json});
    });
    await p.route('**/functions/v1/document-access*',async r=>{
      assert.equal(new URL(r.request().url()).searchParams.get('document_id'),id);
      assert.ok(r.request().headers().authorization);
      approvals++;
      await r.fulfill({json:{url:target,expires_in:3600}});
    });
    await p.goto('/app/privacy/#en');
    await p.evaluate(([k,s])=>localStorage.setItem(k,JSON.stringify(s)),[keys.customer,sessionFor('customer')]);
    await p.evaluate(()=>localStorage.setItem('gc-site-language','en'));
    await p.goto('/#finance');
    const button=p.locator('#documentList [data-document]');
    const link=p.locator('#mobileDocument a');
    await button.tap();
    await link.waitFor();
    assert.equal(await link.getAttribute('href'),destination);
    assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
    assert.equal(await p.locator('#mobileDocument bdi').innerText(),'files.example.invalid');
    assert.ok(!(await p.locator('#mobileDocument').innerText()).includes('fixture'));
    await fit(p,'#mobileDocument .btn');
    await link.evaluate(a=>a.click());
    assert.equal(opens,0);
    await p.locator('#mobileDocument button').tap();
    assert.equal(await link.count(),0);
    await button.tap();
    await link.waitFor();
    const opened=p.context().waitForEvent('page',{timeout:9000});
    await link.tap();
    const file=await opened;
    await file.waitForURL(destination,{waitUntil:'domcontentloaded',timeout:9000});
    assert.equal(file.url(),destination);
    await file.close();
    await link.waitFor({state:'detached'});
    assert.equal(opens,1);
    await button.tap();
    await link.waitFor();
    await p.evaluate(()=>{ location.hash='#overview'; });
    await link.waitFor({state:'detached'});
    await visible(p,'#appView [data-view=overview]');
    await p.locator('[data-nav=finance]:visible').last().tap();
    for (target of ['http://files.example.invalid/','https://test@files.example.invalid/']) {
      const response=p.waitForResponse(res=>res.url().includes('/document-access'));
      await button.tap();
      await response;
      await p.waitForFunction(()=>!document.querySelector('#documentList [data-document]').disabled);
      assert.equal(await link.count(),0);
    }
    assert.equal(approvals,5);
    assert.equal(opens,1);
  },{...appUA,viewport:{width:320,height:610}});
  for (const status of ['sent','unknown']) {
    await scenario('customer',async p=>{
      const messages=[];
      await p.route('**/functions/v1/customer-self*',async r=>{
        const req=r.request();
        if(req.method()!=='POST' || req.postDataJSON().action!=='chat_send')return r.fallback();
        messages.push(req.postDataJSON().data);
        await r.fulfill({json:status==='sent'
          ? {ok:true,thread_id:'mock-thread',message:{id:'mock-msg',thread_id:'mock-thread'}}
          : {ok:true}});
      });
      await p.goto('/app/privacy/#en');
      await p.evaluate(([k,s])=>localStorage.setItem(k,JSON.stringify(s)),[keys.customer,sessionFor('customer')]);
      await p.goto('/#settings');
      await visible(p,'#accountCard');
      assert.equal(await p.isVisible('#mobilePrivacy'),false);
      await p.evaluate(()=>localStorage.setItem('gc-site-language','en'));
      await p.goto('/app/delete/#en');
      await p.locator('article:visible a[href="/?gc_action=delete#settings"]').tap();
      await visible(p,'#deletionStart');
      assert.equal(await p.locator('#deletionStart').textContent(),'Request account deletion');
      assert.equal(await p.isVisible('#deletionSend'),false);
      await p.locator('#deletionStart').tap();
      await visible(p,'#deletionSend');
      await p.locator('#deletionCancel').tap();
      assert.equal(await p.isVisible('#deletionSend'),false);
      await p.locator('#deletionStart').tap();
      // Script alone cannot submit a deletion request.
      await p.locator('#deletionSend').evaluate(b=>b.click());
      assert.equal(messages.length,0);
      await p.locator('#deletionSend').tap();
      await p.waitForFunction(status=>document.querySelector('#deletionStatus').textContent.includes(
        status==='sent'?'Request sent':'could not be confirmed'),status);
      assert.equal(messages.length,1);
      assert.equal(messages[0].subject,'Request account deletion');
      assert.deepEqual(Object.keys(messages[0]).sort(),['body','subject']);
      assert.ok(messages[0].body.includes('deletion of my account'));
      assert.equal(await p.isVisible('#deletionStart'),false);
      assert.equal(await p.isVisible('#deletionSend'),false);
      await p.locator('#deletionMessages').tap();
      await visible(p,'#appView [data-view=messages]');
      await p.evaluate(()=>location.hash='settings');
      await visible(p,'#deletionStatus');
      assert.equal(messages.length,1);
      assert.equal(await p.isVisible('#deletionStart'),false);
    });
  }

  // Seed a single role once. The other role must stay signed out, and a role
  // choice alone must never submit a sign-in or invalidate the first session.
  for (const [role,other] of [['customer','staff'],['staff','customer']]) {
    await scenario(role,async (p,seen)=>{
      await p.goto('/app/privacy/#en');
      await p.evaluate(([key,s])=>localStorage.setItem(key,JSON.stringify(s)),[keys[role],sessionFor(role)]);
      await p.goto(other==='staff'?'/staff':'/#auth');
      await visible(p,login[other]);
      await originalPage(p);
      const states=()=>p.evaluate(keys=>keys.map(k=>!!localStorage.getItem(k)),[keys[role],keys[other]]);
      assert.deepEqual(await states(),[true,false]);
      assert.equal(seen.filter(r=>r.startsWith('POST /auth/')).length,0);
      await p.goto(role==='staff'?'/staff':'/');
      if (role==='customer') {
        await visible(p,'#appView [data-view=overview]');
        await p.waitForSelector('#sideCode[data-copy="GC-1005"]',{state:'attached'});
        await p.locator('[data-open-sidebar]:visible').last().tap();
        await p.locator('#sidebar [data-logout]').tap();
      } else {
        await visible(p,'#view[data-gc-view=overview]');
        await p.locator('#gcStaffMobileMenuButton').tap();
        await p.locator('.gc-staff-mobile-user button').tap();
      }
      await visible(p,login[role]);
      assert.equal(seen.filter(r=>r.startsWith('POST /auth/v1/logout')).length,1);
      assert.deepEqual(await states(),[false,false]);
      await originalPage(p);
    });
  }
  console.log('Original portal and staff entry, web manifest, documents, deletion requests and independent sessions passed');
} finally { await browser.close(); }
