// Real mobile UI with a synthetic invitation. No activation, password, or
// account request can leave the browser, even against a deployed build.
import assert from 'node:assert/strict';
import {launchStaffBrowser, onlySiteGet, setSiteLanguage} from './harness/staff-page.mjs';
import {installMocks, sessionFor} from './harness/mock-supabase.mjs';
import {unreadableIn} from './harness/readable.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
const token = 'qa_link_'.repeat(5) + 'xyz';
const password = 'Synthetic-only-activation-7';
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
    if (reply==='known') return route.fulfill({headers,status:400,json:{code:'weak_password',reason:'known'}});
    return route.fulfill({headers,status,json:{code:reply}});
  });
  const retry = page.locator('#activateRetry'), msg = page.locator('#activateMsg');
  const form = page.locator('#activateFields');
  const pwd = page.locator('#activatePassword');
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
  assert.ok(await retry.isHidden());
  // One password, and the code beside it as the user name: the phone offers to keep both and fills them in next time.
  assert.deepEqual(await page.locator('#activateForm input').evaluateAll(list=>list.map(e=>[e.id,e.type,e.name,e.autocomplete,e.readOnly,e.value])),
    [['activateCode','text','username','username',true,identity.gc_code],['activatePassword','password','new-password','new-password',false,'']]);
  const eye = page.locator('[data-toggle-password=activatePassword]');
  await pwd.fill(password);
  await eye.click();
  assert.equal(await pwd.getAttribute('type'),'text');
  await eye.click();
  assert.equal(await pwd.getAttribute('type'),'password');
  await pwd.fill('');
  for (const lang of ['ar','en','ckb']) {
    await setSiteLanguage(page,lang);
    for (const width of [320,390]) {
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),lang+' '+width);
      assert.ok(await page.locator('#activateCode').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'the whole code can be read: '+lang+' '+width);
      assert.deepEqual(await page.evaluate(unreadableIn,'#activateForm'),[],lang+' '+width);
      const words = await page.locator('#activateForm').innerText();
      if (lang==='ar') assert.doesNotMatch(words,/[پچڤڕڵۆێەکگژی]/);
      if (lang==='en') assert.doesNotMatch(words,/[\u0600-\u06ff]/);
    }
  }
  await page.setViewportSize({width:375,height:812});
  // The account service takes a password only with an English letter and a digit. The page says so before sending,
  // also to somebody who types with a Kurdish or Arabic keyboard.
  const hint = page.locator('#activateHint');
  const counted = calls.length;
  for (const lang of ['ar','en','ckb']) {
    await setSiteLanguage(page,lang);
    await pwd.fill('hawler7');
    assert.match(await hint.innerText(),/\b8\b.*abc.*123.*\b7\b/s,lang);
    await submit.click();
    assert.match(await msg.innerText(),/\b8\b/,lang);
    await pwd.fill('hawler27');
    assert.ok(await hint.evaluate(e=>e.classList.contains('is-ok')),lang+': 8 characters are enough');
    for (const [typed,has,not] of [['only-english-letters',/123/,/abc/],['123456789012',/abc/,/123/],
      ['وشەیەکی درێژ ١٢٣٤',/abc/,/123/],['longer-words-١٢٣٤',/123/,/abc/]]) {
      await pwd.fill(typed);
      await submit.click();
      for (const words of [await hint.innerText(),await msg.innerText()]) {
        assert.match(words,has,lang+' '+typed);
        assert.doesNotMatch(words,not,lang+' '+typed);
        assert.doesNotMatch(words,lang==='en' ? /[\u0600-\u06ff]/ : lang==='ar' ? /[پچڤڕڵۆێەکگژی]/ : /[A-Z]/,lang);
      }
      assert.ok(await hint.evaluate(e=>!e.classList.contains('is-ok') && document.activeElement.id==='activatePassword'));
    }
    await pwd.fill(password);
    assert.ok(await hint.evaluate(e=>e.classList.contains('is-ok')));
    assert.match(await hint.innerText(),new RegExp(String(password.length)));
  }
  assert.equal(calls.length,counted,'nothing was sent');
  await send('weak_password');
  await page.locator('#activateSubmit:enabled').waitFor();
  assert.ok(await form.isVisible());
  // Long enough, letters and digits, but known to everybody: the customer is told that, not the rules again.
  await send('known');
  for (const [lang,words] of Object.entries({ckb:/زۆر بەکاردێت/,ar:/شائعة/,en:/easy to guess/})) {
    await setSiteLanguage(page,lang);
    await page.waitForFunction(re=>new RegExp(re).test(document.querySelector('#activateMsg').textContent),words.source);
  }
  await page.locator('#activateSubmit:enabled').waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'activatePassword');
  assert.ok(await form.isVisible());
  await send('incomplete');
  await retry.waitFor();
  assert.equal(await pwd.inputValue(),'');
  assert.ok(await form.isHidden());
  assert.ok(await page.locator('#loginPanel').isHidden());
  await noSecrets();
  // A used link means that the account is active: the next step is the password, and it is asked for at once.
  reply = 'link_used';
  await retry.click();
  await page.locator('#loginPanel').waitFor();
  assert.deepEqual(calls.slice(-3),['set','set','peek']);
  assert.ok(await page.locator('#activateForm').isHidden());
  assert.equal(await page.locator('#loginId').inputValue(),identity.gc_code);
  assert.equal(await page.locator('#loginPassword').inputValue(),'');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'loginPassword');
  assert.equal(new URL(page.url()).hash,'');
  await page.goto('about:blank');
  await page.goto('/#activate=' + token);
  await page.locator('#loginPanel').waitFor();
  assert.ok(await page.locator('#activateForm').isHidden());
  assert.equal(await page.locator('#loginId').inputValue(),'','a used link does not tell whose it was');
  assert.match(await page.locator('#loginMsg').getAttribute('class'),/is-success/,'nothing went wrong');
  for (const [lang,words] of Object.entries({ckb:/چالاک کراوە.*GC/,ar:/مفعّل.*GC/,en:/already active.*GC/})) {
    await setSiteLanguage(page,lang);
    await page.waitForFunction(re=>new RegExp(re).test(document.querySelector('#loginMsg').textContent),words.source);
    assert.ok(await page.locator('#loginHelp').isVisible(),'a forgotten password has its button here');
  }
  for (const mode of ['link_expired','link_invalid','link_replaced']) {
    await open(mode);
    assert.ok(await retry.isHidden() && await form.isHidden());
    assert.ok((await msg.innerText()).length>10);
    const support=page.locator('#activateHelp');
    await page.evaluate(()=>addEventListener('click',e=>{if(e.target.closest('#activateHelp'))e.preventDefault();}));
    await support.click();
    const url=new URL(await support.getAttribute('href'));
    assert.equal(url.origin+url.pathname,'https://wa.me/9647507577137');
    const text=url.searchParams.get('text');
    assert.ok(text && [token,password,identity.gc_code,identity.name,'http'].every(v=>!text.includes(v)));
    await noSecrets();
  }
  await open('ok');
  await pwd.fill(password);
  const beforeExit=calls.length;
  await page.locator('#activateExit').click();
  await page.locator('#loginPanel').waitFor();
  for (const field of ['#activatePassword','#activateCode','#loginPassword','#loginId']) assert.equal(await page.locator(field).inputValue(),'');
  assert.equal(await page.locator('#activateName').textContent(),'');
  assert.equal(calls.length,beforeExit,'wrong account exit does not set a password');
  assert.equal(new URL(page.url()).hash,'');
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
  await signedInAlready();
  await signIn();
} finally { await browser.close(); }

// Customers keep the WhatsApp message as their way to the site and open the link again and again.
async function signedInAlready() {
  const context = await browser.newContext({baseURL, viewport:{width:390,height:844}, isMobile:true, hasTouch:true,
    serviceWorkers:'block', reducedMotion:'reduce'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  await context.addInitScript(session=>{
    if (!location.protocol.startsWith('http') || localStorage.getItem('test-signed-in')) return;
    localStorage.setItem('test-signed-in','true');
    localStorage.setItem('sb-ahslifnthiwfkmaswjno-auth-token',JSON.stringify(session));
  },sessionFor('customer'));
  const page = await context.newPage(), errors = [], calls = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', err => errors.push(err.message));
  await installMocks(page,{role:'customer'});
  let reply = 'link_used';
  await page.route('**/functions/v1/customer-activate',route=>{
    if (route.request().method()==='OPTIONS') return route.fallback();
    calls.push(route.request().postDataJSON().action);
    if (reply==='offline') return route.abort('failed');
    if (reply==='ok') return route.fulfill({headers,json:identity});
    return route.fulfill({headers,status:reply==='link_invalid'?404:410,json:{code:reply}});
  });
  const app = page.locator('#appView'), account = async why => {
    await app.waitFor();
    assert.ok(await page.locator('#authView').isHidden(),why);
    assert.equal(new URL(page.url()).hash,'#overview',why);
    assert.equal(await page.evaluate(t=>[document.documentElement.outerHTML,JSON.stringify(history.state),
      JSON.stringify(sessionStorage),JSON.stringify(localStorage)].some(v=>v.includes(t)),token),false,why+': the link is kept nowhere');
  };
  for (const mode of ['link_used','link_expired','link_replaced','link_invalid','short']) {
    reply = mode;
    calls.length = 0;
    await page.goto('about:blank');
    await page.goto('/#activate=' + (mode==='short' ? 'short' : token));
    await account(mode+' opens the account without asking for the password again');
    assert.deepEqual(calls,mode==='short' ? [] : ['peek'],mode);
  }
  // The same link in the tab that shows the account already.
  reply = 'link_used';
  calls.length = 0;
  const checked = page.waitForRequest(request=>request.url().includes('customer-activate') && request.method()==='POST');
  await page.evaluate(t=>{location.hash='#activate='+t;},token);
  await checked;
  await account('the same tab');
  assert.deepEqual(calls,['peek']);
  // A link that still works, or that could not be checked, is not pushed aside by the open account.
  reply = 'ok';
  await page.goto('about:blank');
  await page.goto('/#activate=' + token);
  await page.locator('#activateFields').waitFor();
  assert.equal(await page.locator('#activateCode').inputValue(),identity.gc_code);
  assert.ok(await app.isHidden());
  reply = 'offline';
  await page.goto('about:blank');
  await page.goto('/#activate=' + token);
  await page.locator('#activateRetry').waitFor();
  assert.ok(await app.isHidden());
  reply = 'link_used';
  await page.locator('#activateRetry').click();
  await account('checked at the second try');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('A customer who is signed in goes from the WhatsApp link straight to the account.');
}

async function signIn() {
  const context = await browser.newContext({baseURL, viewport:{width:390,height:844}, isMobile:true, hasTouch:true,
    serviceWorkers:'block', reducedMotion:'reduce'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  const page = await context.newPage(), errors = [], sent = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', err => errors.push(err.message));
  await installMocks(page,{role:'anon'});
  await page.route('**/functions/v1/customer-gc-login',route=>{
    if (route.request().method()==='OPTIONS') return route.fallback();
    sent.push(route.request().postDataJSON().code);
    return route.fulfill({status:401,headers,json:{error:'Invalid GC code or password'}});
  });
  await page.goto('/');
  const id = page.locator('#loginId'), msg = page.locator('#loginMsg'), help = page.locator('#loginHelp');
  // A code is the same code however it is typed.
  await page.locator('#loginPassword').fill('Synthetic-only-login');
  const typed = ['1005',' gc1005 ','GC 1005','gc-1005','GC\u20131005','gc-'+String.fromCharCode(0x661,0x660,0x660,0x665),
    String.fromCharCode(0x6f1,0x6f0,0x6f0,0x6f5)];
  for (const value of typed) {
    const n = sent.length;
    await id.fill(value);
    await page.locator('#loginSubmit').click();
    await page.waitForFunction(()=>document.querySelector('#loginMsg').classList.contains('is-error') && !document.querySelector('#loginSubmit').disabled);
    assert.equal(sent.length,n+1);
    assert.equal(sent.at(-1),'GC-1005',value);
  }
  // No account, or a forgotten password: one line and one button that has the message ready.
  await page.evaluate(()=>addEventListener('click',e=>{if(e.target.closest('#loginHelp'))e.preventDefault();}));
  const message = async value => {
    await id.fill(value);
    await help.tap();
    const url = new URL(await help.getAttribute('href'));
    assert.equal(url.origin+url.pathname,'https://wa.me/9647507577137');
    const text = url.searchParams.get('text');
    assert.doesNotMatch(text,/Synthetic/,'never the password');
    return text;
  };
  for (const lang of ['ckb','ar','en']) {
    await setSiteLanguage(page,lang);
    const known = await message('1005'), unknown = await message('');
    assert.match(known,/GC-1005$/);
    assert.doesNotMatch(unknown,/GC-/);
    assert.match(unknown,/: ?$/,'the name is left to be written');
    assert.doesNotMatch(await message('someone@example.invalid'),/GC-|@/);
    for (const text of [known,unknown]) {
      if (lang==='ar') assert.doesNotMatch(text,/[پچڤڕڵۆێەکگژی]/);
      if (lang==='en') assert.doesNotMatch(text,/[\u0600-\u06ff]/);
      if (lang==='ckb') assert.match(text,/[ڕڵۆێ]/);
    }
    for (const width of [320,390]) {
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),lang+' '+width);
      await page.evaluate(()=>scrollTo(0,0));
      const box = await help.boundingBox();
      assert.ok(box.height>=44 && box.y+box.height<844,'on the first screen: '+JSON.stringify(box));
      assert.deepEqual(await page.evaluate(unreadableIn,'#loginPanel'),[],lang+' '+width);
    }
  }
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Sign-in passed: a code however it is typed, and one button for help with the message ready.');
}
