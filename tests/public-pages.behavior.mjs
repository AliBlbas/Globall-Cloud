// The public pages as the build writes them, without a browser. Days, addresses, phones and hours stand once, in
// scripts/public-pages/facts.mjs; here every page in every language has to show them and nothing that is not confirmed.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DUBAI, ERBIL, ROUTES, WHATSAPP } from '../scripts/public-pages/facts.mjs';
import { LANGS, PAGES, pageUrl, publicFiles } from '../scripts/public-pages/render.mjs';
import { PAGE, PLACES, WAYS } from '../scripts/public-pages/text.mjs';

const SITE = 'https://globallcloud.com';
const files = publicFiles();
const page = (lang, name) => files.get(pageUrl(lang, name).slice(1) + 'index.html');
const every = LANGS.flatMap(lang => PAGES.map(name => ({ lang, name, url: pageUrl(lang, name), html: page(lang, name) })));
const decode = value => value.replace(/&(amp|lt|gt|quot|#39);/g, (_, key) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[key]);
const one = (html, pattern, what) => { const found = [...html.matchAll(pattern)]; assert.equal(found.length, 1, `${what}: ${found.length}`); return decode(found[0][1]); };
const plain = html => decode(html.replace(/<[^>]+>/g, ' ')).replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

// Every text a person can read or hear, with the language it is marked with.
const VOID = new Set(['meta', 'link', 'img', 'br', 'hr', 'input']);
function texts(html) {
  const out = [], stack = [{ tag: '', lang: '' }];
  for (const [, close, tag, attributes, , text] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|(<!doctype html>)|([^<]+)/gi)) {
    if (text !== undefined) { if (text.trim()) out.push({ lang: stack.at(-1).lang, text: decode(text).trim() }); continue; }
    if (!tag) continue;
    if (close) { while (stack.length > 1 && stack.pop().tag !== tag); continue; }
    const lang = attributes.match(/\slang="([^"]+)"/)?.[1] || stack.at(-1).lang;
    for (const [, value] of attributes.matchAll(/\s(?:aria-label|alt|title)="([^"]*)"/g)) out.push({ lang, text: decode(value) });
    if (tag === 'meta' && /name="description"|property="og:(?:title|description)"/.test(attributes)) out.push({ lang, text: decode(attributes.match(/content="([^"]*)"/)[1]) });
    if (!VOID.has(tag)) stack.push({ tag, lang });
  }
  return out;
}
const own = ({ lang, html }) => texts(html).filter(row => row.lang === lang).map(row => row.text);
const days = (lang, [from, to]) => `${from === to ? to : `${from}–${to}`} ${{ ckb: 'ڕۆژ', ar: to > 10 ? 'يومًا' : 'أيام', en: 'days' }[lang]}`;

// --- Addresses ---------------------------------------------------------------------------------------------------
assert.deepEqual(LANGS, ['ckb', 'ar', 'en']);
const six = ['/services/', '/dubai-to-iraq/', '/china-to-erbil/', '/usa-to-erbil/', '/tracking/', '/pricing/'];
assert.deepEqual(every.map(row => row.url).sort(), ['', '/ar', '/en'].flatMap(start => six.map(url => start + url)).sort());
assert.deepEqual([...files.keys()].sort(), [...every.map(row => row.url.slice(1) + 'index.html'), 'sitemap.xml'].sort());
assert.deepEqual([...files.get('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]).sort(), [SITE + '/', ...every.map(row => SITE + row.url)].sort());
console.log('✓ six addresses stay as they are, and Arabic and English get their own');

// --- What search engines and shared links read --------------------------------------------------------------------
const titles = new Set(), descriptions = new Set();
for (const { lang, name, url, html } of every) {
  const at = `${url}`;
  assert.ok(html.startsWith(`<!doctype html>\n<html lang="${lang}" dir="${lang === 'en' ? 'ltr' : 'rtl'}">`), at);
  one(html, /<h1[^>]*>([\s\S]*?)<\/h1>/g, at + ' h1');
  const title = one(html, /<title>([^<]+)<\/title>/g, at + ' title'), about = one(html, /<meta name="description" content="([^"]+)">/g, at + ' description');
  assert.ok(title.length <= 72 && title.endsWith(' | Globall Cloud'), `${at} title ${title.length}`);
  assert.ok(about.length >= 60 && about.length <= 170, `${at} description ${about.length}`);
  titles.add(title); descriptions.add(about);
  assert.equal(one(html, /<link rel="canonical" href="([^"]+)">/g, at + ' canonical'), SITE + url);
  assert.equal(one(html, /<meta property="og:url" content="([^"]+)">/g, at + ' og:url'), SITE + url);
  assert.deepEqual([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(match => match.slice(1)),
    [['ku', 'ckb'], ['ar', 'ar'], ['en', 'en'], ['x-default', 'en']].map(([code, other]) => [code, SITE + pageUrl(other, name)]), at);
  // The same page in the other languages, one tap away.
  const switches = [...html.matchAll(/<a [^>]*data-lang[^>]*>/g)].map(match => match[0]);
  assert.deepEqual(switches.map(tag => tag.match(/href="([^"]+)"/)[1]), LANGS.map(other => pageUrl(other, name)), at);
  assert.deepEqual(switches.map(tag => tag.match(/ lang="([^"]+)"/)[1]), LANGS, at);
  assert.deepEqual(switches.map(tag => /aria-current="true"/.test(tag)), LANGS.map(other => other === lang), at);
}
assert.equal(titles.size, 18); assert.equal(descriptions.size, 18);
console.log('✓ every page has its own title, description and address, and names itself in the other languages');

// --- The answers ----------------------------------------------------------------------------------------------------
assert.deepEqual(Object.fromEntries(Object.entries(ROUTES).map(([name, route]) => [name, route.days])),
  { dubai: { land: [6, 10], air: [3, 5] }, china: { air: [7, 10], sea: [60, 60] }, usa: { air: [10, 15] } });
const shownDays = html => Object.fromEntries([...html.matchAll(/<b [^>]*data-days="([^"]+)"[^>]*>([\s\S]*?)<\/b>/g)].map(match => [match[1], plain(match[2])]));
for (const lang of LANGS) {
  const all = {};
  for (const [route, { days: ways }] of Object.entries(ROUTES)) {
    const expected = Object.fromEntries(Object.entries(ways).map(([way, count]) => [`${route}/${way}`, days(lang, count)]));
    assert.deepEqual(shownDays(page(lang, route)), expected, `${lang} ${route}`);
    assert.match(plain(page(lang, route)), { ckb: /نزیکەیی/, ar: /تقريبية/, en: /approximate/ }[lang], 'the days are not a promise');
    Object.assign(all, expected);
  }
  assert.deepEqual(shownDays(page(lang, 'services')), all, lang + ' services');
}
const section = (html, place) => html.match(new RegExp(`<section [^>]*data-place="${place}"[\\s\\S]*?</section>`))?.[0] || '';
const links = html => [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>/g)].map(match => ({ tag: match[0], href: decode(match[1]) }));
const phone = value => 'tel:' + value.replaceAll(' ', '');
const closed = { 0: { ckb: 'یەکشەممە داخراوە', ar: 'مغلق: الأحد', en: 'Closed: Sunday' }, 5: { ckb: 'هەینی داخراوە', ar: 'مغلق: الجمعة', en: 'Closed: Friday' } };
for (const lang of LANGS) {
  const dubai = section(page(lang, 'dubai'), 'dubai');
  for (const line of DUBAI.address) assert.ok(plain(dubai).includes(line), `${lang}: ${line}`);
  assert.deepEqual(links(dubai).map(link => link.href), [DUBAI.map, ...DUBAI.phones.map(phone)], lang);
  assert.ok(plain(dubai).includes('10:30–19:30') && plain(dubai).includes(closed[0][lang]), lang);
  for (const name of ['services', 'dubai', 'china', 'usa']) {
    const office = section(page(lang, name), 'erbil');
    assert.ok(plain(office).includes(ERBIL.address[lang]), `${lang} ${name}`);
    assert.deepEqual(links(office).map(link => link.href), [ERBIL.map, ...ERBIL.phones.map(phone)], `${lang} ${name}`);
    assert.ok(plain(office).includes('09:00–17:00') && plain(office).includes(closed[5][lang]), `${lang} ${name}`);
  }
}
// A customer who is signed in reads the same map links from the database.
const folder = new URL('../supabase/migrations/', import.meta.url);
const changes = readdirSync(folder).sort().flatMap(file => readFileSync(new URL(file, folder), 'utf8').split('update public.gc_warehouse_addresses').slice(1));
for (const [id, place] of [['dubai', DUBAI], ['erbil', ERBIL]]) {
  const maps = changes.filter(text => text.includes(`where id = '${id}'`)).map(text => text.split(';\n')[0].match(/map_url = '([^']+)'/)?.[1]).filter(Boolean);
  assert.equal(place.map, maps.at(-1), id + ': one map for everybody');
}
console.log('✓ days, warehouse, office, phones and hours stand in every language');

// --- Nothing that is not confirmed, nothing that was not asked for ----------------------------------------------------
for (const { lang, name, url, html } of every) {
  const words = plain(html.replace(/<title>[\s\S]*?<\/title>/, ''));
  assert.doesNotMatch(html, /\p{Script=Han}|18128741185|15818124096|18664200644|Hacos/u, url + ': the address in China carries the code of a customer');
  assert.doesNotMatch(words, /[$€]|\bUSD\b|\bIQD\b|دۆلار|دينار|دینار|دولار|dollar/i, url + ': no price');
  assert.doesNotMatch(words, /تڕێلە|تریلە|گومرگ|سنوور|کارگۆ|جمارك|الحدود|customs|border|\btruck\b|trailer/i, url);
  assert.doesNotMatch(html.replaceAll('©', ''), /\p{Extended_Pictographic}|[\u0660-\u0669\u06f0-\u06f9]|undefined|null|NaN|\[object|\{[\w/]+\}/u, url);
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)|\sstyle=|\son[a-z]+=|javascript:/i, url + ': nothing the security policy refuses');
  // Each link leads to one of our pages, to the portal, to WhatsApp or to one of the two maps.
  for (const { tag, href } of links(html)) {
    const outside = href.startsWith('https://');
    assert.ok(outside ? href === DUBAI.map || href === ERBIL.map || href.startsWith(`https://wa.me/${WHATSAPP}?text=`)
      : every.some(row => row.url === href) || /^(?:\/|\/#(?:track|requests(?:\/quote)?|address\/(?:dubai|china-air))|\/staff|#content|tel:\+\d{11,13})$/.test(href), `${url} leads to ${href}`);
    if (outside) assert.match(tag, /target="_blank" rel="noopener"/, href);
    if (/^\/(?:#|$)/.test(href)) assert.match(tag, /\sdata-portal/, `${url}: ${href} goes to the portal in the language of the page`);
  }
  const written = links(html).filter(link => link.href.startsWith('https://wa.me/')).map(link => new URL(link.href).searchParams.get('text'));
  assert.ok(written.length && written.every(text => text.length > 12), url + ': the WhatsApp message is already begun');
  // One language on a page: the others stand only where they are marked, as a name or an address.
  const read = own({ lang, html }).join('\n').replaceAll('گەشە', '' /* the institute next door, by its own name */).replace(/Globall Cloud|WhatsApp|QiCard|FIB|MSDS|CBM|SHEIN|iHerb|PlayStation|\bGC(?:-2026-[A-Za-z0-9]+)?\b/g, '');
  if (lang === 'en') assert.doesNotMatch(read, /\p{Script=Arabic}/u, url);
  else assert.doesNotMatch(read, /[a-z]{2,}/i, url);
  if (lang === 'ar') assert.doesNotMatch(read, /[ێۆەڕڵیکۊڤپچژگ]/, url);
  if (lang === 'ckb') assert.doesNotMatch(read, /[يكةىثذضطظصإأ]/, url);
}
for (const lang of LANGS) {
  assert.ok(links(section(page(lang, 'china'), 'china')).some(link => link.href === '/#address/china-air'), lang);
  assert.ok(links(section(page(lang, 'usa'), 'usa')).every(link => link.href.startsWith('https://wa.me/')), lang + ': the address in the USA comes from the staff');
}
console.log('✓ no price, no unconfirmed address, one language on each page');

// --- The front page says the same --------------------------------------------------------------------------------------
{
  const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const rows = new Map();
  new Function('window', readFileSync(new URL('../app/messages-portal.js', import.meta.url), 'utf8'))({ GCLocale: { register: list => { for (const [key, ...row] of list) rows.set(key, row); } } });
  const about = home.match(/<details class="public-about"[\s\S]*?<\/details>/)[0];
  for (const lang of LANGS) {
    const at = 'front page in ' + lang, word = row => row[LANGS.indexOf(lang)];
    // app/site-locale.js translates each text on its own, and leaves alone what is marked translate="no".
    const html = about.replace(/(<address [^>]*translate="no"[\s\S]*?<\/address>)|>([^<]*\p{Script=Arabic}[^<]*)</gu, (all, kept, text) => {
      if (kept || lang === 'ckb') return all;
      const key = decode(text).trim();
      assert.ok(rows.has(key), `${at}: «${key}» has no translation`);
      return `>${word(['', ...rows.get(key)])}<`;
    });
    const count = ([from, to]) => `${from === to ? to : from + { ckb: ' بۆ ', ar: ' إلى ', en: '–' }[lang] + to} ${{ ckb: 'ڕۆژ', ar: to > 10 ? 'يومًا' : 'أيام', en: 'days' }[lang]}`;
    assert.deepEqual([...html.matchAll(/<dt>([^<]+)<\/dt><dd data-days="([^"]+)">([^<]+)<\/dd>/g)].map(match => match.slice(1)),
      Object.entries(ROUTES).flatMap(([route, { days: ways }]) => Object.entries(ways).map(([way, range]) => [
        lang === 'en' ? `${word(PLACES[route])}, ${word(WAYS[way]).toLowerCase()}` : `${word(PLACES[route])}، ${word(WAYS[way])}`, `${route}/${way}`, count(range)])), at);
    assert.match(plain(html), { ckb: /نزیکەیی/, ar: /تقريبية/, en: /approximate/ }[lang], at + ': the days are not a promise');
    const card = place => html.match(new RegExp(`<article data-place="${place}">[\\s\\S]*?</article>`))?.[0] || '';
    for (const [name, facts, address] of [['dubai', DUBAI, DUBAI.address], ['erbil', ERBIL, [ERBIL.address[lang]]]]) {
      for (const line of [...address, facts.hours, closed[facts.closed][lang]]) assert.ok(plain(card(name)).includes(line), `${at}, ${name}: ${line}`);
      assert.deepEqual(links(card(name)).map(link => link.href), [facts.map, ...facts.phones.map(phone)], `${at}, ${name}`);
      for (const number of facts.phones) assert.ok(plain(card(name)).includes(number), `${at}, ${name}: ${number}`);
    }
    assert.deepEqual(links(html).map(link => link.href).filter(href => href.startsWith('https://')), [DUBAI.map, ERBIL.map, `https://wa.me/${WHATSAPP}`], at);
    const words = plain(html.replace(/<address [^>]*translate="no"[\s\S]*?<\/address>/g, '')).replaceAll('گەشە', '');
    assert.doesNotMatch(words, /[$€]|دۆلار|دولار|dollar|تڕێلە|گومرگ|سنوور|کارگۆ|\{\d\}/i, at);
    if (lang === 'en') assert.doesNotMatch(words, /\p{Script=Arabic}/u, at);
    if (lang === 'ar') assert.doesNotMatch(words, /[ێۆەڕڵیکۊڤپچژگ]/, at);
    // The six pages, by their own names, in the language of the visitor.
    const menu = home.match(new RegExp(`<nav class="public-links" lang="${lang}"[^>]* translate="no">([\\s\\S]*?)</nav>`))?.[1] || '';
    assert.deepEqual([...menu.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(match => match.slice(1)).sort(), PAGES.map(name => [pageUrl(lang, name), word(PAGE[name].name)]).sort(), at);
  }
}
console.log('✓ the front page names the same days, places and phones, and leads to the pages in three languages');

// --- The way to them ----------------------------------------------------------------------------------------------------
const edge = await import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL('../functions/_middleware.js', import.meta.url))).toString('base64'));
const visit = address => edge.onRequest({ request: new Request(SITE + address), next: async () => new Response('page') });
for (const { url } of every) assert.equal((await visit(url)).status, 200, url);
for (const [from, to] of [['/ar', '/ar/services/'], ['/ar/', '/ar/services/'], ['/en', '/en/services/'], ['/en/?ref=ad', '/en/services/?ref=ad'], ['/services', '/services/']]) {
  const answer = await visit(from);
  assert.deepEqual([answer.status, answer.headers.get('location')], [301, to], from);
}
for (const other of ['/arbil', '/entry', '/ar/unknown/']) assert.equal((await visit(other)).status, 200, other + ' is left to the site itself');
console.log('✓ every page is served, and /ar and /en lead to the overview');
