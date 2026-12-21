// Real mobile UI with a synthetic invitation. No activation, password, or
// account request can leave the browser, even against a deployed build.
import assert from 'node:assert/strict';
import {launchStaffBrowser, onlySiteGet, setSiteLanguage} from './harness/staff-page.mjs';
import {installMocks, sessionFor} from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
const token = 'qa_link_'.repeat(5) + 'xyz';
const password = 'Synthetic-only-activation';
const identity = {ok:true, gc_code:'GC-1005', name:'New customer'};
const headers = {'access-control-allow-origin':baseURL};
try {
  const context = await browser.newContext({baseURL, viewport:{width:375,height:812}, isMobile:true, hasTouch:true,
    serviceWorkers:'block', reducedMotion:'reduce'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  const page = await context.newPage(), errors = [], calls = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', err => errors.push(err.message));
  await installMocks(page,{role:'customer'});
  let reply = 'offline';
  await page.route('**/functions/v1/customer-activate',async route=>{
    const request = route.request();
    if (request.method()==='OPTIONS') return route.fallback();
    const body = request.postDataJSON();
    calls.push(body.action);
    if (request.method()!=='POST' || request.headers().referer || body.token!==token ||
      (body.action==='peek' ? 'password' in body : body.action!=='set' || body.password!==password)) {
      errors.push('Unexpected activation request');
      return route.abort();
    }
    if (reply==='offline') return route.abort('failed');
    if (reply==='incomplete') return route.fulfill({status:200,headers,contentType:'application/json',body:'{"ok":true,'});
    if (reply==='ok') return route.fulfill({headers,json:identity});
    if (reply==='success') return route.fulfill({headers,json:{...identity,session:sessionFor('customer')}});
    if (reply==='sign-in') return route.fulfill({headers,json:{...identity,session:null}});
    if (reply==='wrong-gc') return route.fulfill({headers,json:{...identity,gc_code:'GC-900',session:sessionFor('customer')}});
    const status = {link_invalid:404,link_used:410,link_expired:410,link_replaced:410,
      rate_limited:429,weak_password:400,unavailable:503}[reply];
    return route.fulfill({headers,status,json:{code:reply}});
  });
  const retry = page.locator('#activateRetry'), msg = page.locator('#activateMsg');
  const form = page.locator('#activateFields');
  const confirm = page.locator('#activateConfirm'), pwd = page.locator('#activatePassword');
  const submit = page.locator('#activateSubmit');
  const noSecrets = async () => {
    assert.equal(new URL(page.url()).hash,'#activate');
    assert.equal(await page.evaluate(([t,p]) => [document.documentElement.outerHTML, JSON.stringify(history.state),
      JSON.stringify(sessionStorage),JSON.stringify(localStorage)].some(v=>v.includes(t)||v.includes(p)), [token,password]),false);
  };
  const open = async mode => {
    reply = mode;
    // Navigate through a fresh document even though the invite changes only the fragment.
    await page.goto('about:blank');
    await page.goto('/#activate=' + (mode==='short' ? 'short' : token));
    await page.locator('#activateForm').waitFor();
    await (mode==='ok' ? form : page.locator('#activateToLogin')).waitFor();
    await noSecrets();
  };
  const send = async mode => {
    reply = mode;
    await pwd.fill(password);
    await confirm.fill(password);
    await submit.click();
  };
  await open('short');
  assert.equal(calls.length,0);
  assert.ok(await retry.isHidden());
  await open('offline');
  assert.deepEqual(calls,['peek']);
  const labels = {ckb:'دووبارە پشکنینەوەی لینک', ar:'إعادة التحقق من الرابط', en:'Check link again'};
  for (const [lang,label] of Object.entries(labels)) {
    await setSiteLanguage(page,lang);
    await page.getByRole('button',{name:label,exact:true}).waitFor();
    assert.ok(await form.isHidden());
    assert.ok((await retry.boundingBox()).height>=44);
    assert.match(await msg.innerText(),/WhatsApp|واتساب/);
    for (const width of [320,390,768]) {
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    await page.setViewportSize({width:375,height:812});
  }
  assert.deepEqual(calls,['peek']);
  for (const mode of ['unavailable','incomplete','rate_limited','ok']) {
    reply = mode;
    const n = calls.length;
    await retry.click();
    await (mode==='ok' ? form : retry).waitFor();
    assert.equal(calls.length,n+1);
    assert.equal(calls.at(-1),'peek');
    if (mode==='rate_limited') assert.match(await msg.innerText(),/10/);
    await noSecrets();
  }
  assert.equal(await page.locator('#activateCode').textContent(),identity.gc_code);
  assert.ok(await retry.isHidden());
  await send('weak_password');
  await page.locator('#activateSubmit:enabled').waitFor();
  assert.ok(await form.isVisible());
  await send('incomplete');
  await retry.waitFor();
  assert.equal(await pwd.inputValue(),'');
  assert.equal(await confirm.inputValue(),'');
  assert.ok(await form.isHidden());
  assert.ok(await page.locator('#loginPanel').isHidden());
  await noSecrets();
  reply = 'link_used';
  await retry.click();
  await page.locator('#activateToLogin').waitFor();
  assert.deepEqual(calls.slice(-3),['set','set','peek']);
  assert.ok(await retry.isHidden());
  await page.locator('#activateToLogin').click();
  assert.equal(await page.locator('#loginId').inputValue(),identity.gc_code);
  assert.equal(await page.locator('#loginPassword').inputValue(),'');
  assert.equal(new URL(page.url()).hash,'');
  for (const mode of ['link_expired','link_invalid','link_replaced','link_used']) {
    await open(mode);
    assert.ok(await retry.isHidden() && await form.isHidden());
    assert.ok((await msg.innerText()).length>10);
  }
  for (const mode of ['offline','wrong-gc']) {
    await open('ok');
    await send(mode);
    await retry.waitFor();
    assert.ok(await page.locator('#appView').isHidden());
    assert.ok(await form.isHidden());
    assert.equal(await pwd.inputValue(),'');
    await noSecrets();
  }
  await open('ok');
  await send('sign-in');
  await page.locator('#loginPanel').waitFor();
  assert.equal(await page.locator('#loginId').inputValue(),identity.gc_code);
  assert.equal(new URL(page.url()).hash,'');
  await open('ok');
  await send('success');
  await page.locator('#appView').waitFor();
  assert.ok(await page.locator('#activateForm').isHidden());
  assert.deepEqual(calls.slice(-2),['peek','set']);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Portal activation passed: two-step recovery, redaction, link states, three languages and sign-in.');
} finally { await browser.close(); }
