// Writes the public pages as plain HTML: six topics in three languages, complete without JavaScript.
// The numbers and addresses come from facts.mjs and the words from text.mjs. The build publishes publicFiles().
import { DUBAI, ERBIL, ROUTES, SITE, WHATSAPP } from './facts.mjs';
import { ACCOUNT, BEFORE, CLOSED, CODE, COLLECT, FROM, GOODS, PAGE, PLACES, PRICE, RECEIVE, SEND, TO, TRACK, WAREHOUSE, WAYS, WORDS } from './text.mjs';

export const LANGS = ['ckb', 'ar', 'en'];
const ADDRESS = { services: 'services', dubai: 'dubai-to-iraq', china: 'china-to-erbil', usa: 'usa-to-erbil', tracking: 'tracking', pricing: 'pricing' };
export const PAGES = Object.keys(ADDRESS);
// Sorani keeps the addresses the pages always had.
export const pageUrl = (lang, page) => `${lang === 'ckb' ? '' : `/${lang}`}/${ADDRESS[page]}/`;

const DIRECTION = { ckb: 'rtl', ar: 'rtl', en: 'ltr' };
const LOCALE = { ckb: 'ckb_IQ', ar: 'ar_IQ', en: 'en_US' };
const LANGUAGE = { ckb: 'کوردی', ar: 'العربية', en: 'English' };
// Search engines know Sorani only by the code for Kurdish.
const HREFLANG = { ckb: 'ku', ar: 'ar', en: 'en' };

const ICON = {
  land: '<path d="M2 6h11v10H2ZM13 9h4l4 4v3h-8"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  air: '<path d="M10.5 13.5 3 11l1.5-1.5 8 1L17 6a2 2 0 0 1 3 3l-4.5 4.5 1 8L15 23l-2.5-7.5L9 19v3l-1.5 1-1-4-4-1L4 16.5h3Z"/>',
  sea: '<path d="M3 17c2 2 4 2 6 0 2 2 4 2 6 0 2 2 4 2 6 0"/><path d="M5 14 4 10h16l-1 4M8 10V6h8v4M12 3v3"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  whatsapp: '<path d="M4 20l1.3-3.9A8 8 0 1 1 8 19Z"/><path d="M9 8.5c0 3 2.5 6 6 6.5l1-1.6-2-1-1 .8c-1-.5-2-1.5-2.5-2.5l.8-1-1-2Z"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
};
const icon = name => `<svg class="i-${name}" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
const esc = value => String(value).replace(/[&<>"']/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[sign]);
const ltr = value => `<bdi dir="ltr">${esc(value)}</bdi>`;

export function renderPage(lang, name) {
  const url = pageUrl(lang, name);
  const word = row => row[LANGS.indexOf(lang)];
  const unit = to => ({ ckb: 'ڕۆژ', ar: to > 10 ? 'يومًا' : 'أيام', en: 'days' })[lang];
  // Inside a sentence the two numbers are joined by a word, because a dash between them would turn around from right to left.
  const spoken = ([from, to]) => `${from === to ? to : from + { ckb: ' بۆ ', ar: ' إلى ', en: '–' }[lang] + to} ${unit(to)}`;
  const say = row => esc(word(row).replace(/\{(\w+)\/(\w+)\}/g, (_, route, way) => spoken(ROUTES[route].days[way])));
  const days = (route, way) => {
    const [from, to] = ROUTES[route].days[way];
    return `<b class="days" data-days="${route}/${way}">${ltr(from === to ? to : `${from}–${to}`)} <small>${unit(to)}</small></b>`;
  };

  const portal = (hash, text, kind = 'button', sign = '') => `<a class="${kind}" href="/${hash}" data-portal>${sign && icon(sign)}<span>${say(text)}</span></a>`;
  const outside = (href, text, kind, sign) => `<a class="${kind}" href="${esc(href)}" target="_blank" rel="noopener">${icon(sign)}<span>${say(text)}</span></a>`;
  const whatsapp = (text, message, kind) => outside(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(word(message))}`, text, kind, 'whatsapp');
  const link = (page, text, current = page === name) => `<a href="${pageUrl(lang, page)}"${current ? ' aria-current="page"' : ''}>${text}</a>`;
  // At the top of a computer screen there is room for the name of the place only.
  const pages = (kind, short) => `<nav class="${kind}" aria-label="${say(WORDS.pages)}">${PAGES.map(page => link(page, say(short && PLACES[page] || PAGE[page].name))).join('')}</nav>`;

  const section = (title, content, attributes = '') => `<section${attributes}><h2>${say(title)}</h2>${content}</section>`;
  const pair = ([title, text], more = '') => `<h3>${say(title)}</h3><p>${say(text)}</p>${more}`;
  const steps = (title, rows) => section(title, `<ol class="steps">${rows.map(row => `<li>${row}</li>`).join('')}</ol>`, ' class="wide"');
  const points = (title, rows) => section(title, `<ul class="card points">${rows.map(row => `<li>${say(row)}</li>`).join('')}</ul>`);
  const reach = ({ map, phones, hours, closed }) => `<div class="reach"><p>${icon('clock')}<span><span class="hear">${say(WORDS.hours)}: </span>${ltr(hours)} · ${say(CLOSED[closed])}</span></p>`
    + `${outside(map, WORDS.map, 'map', 'pin')}${phones.map(phone => `<a href="tel:${phone.replaceAll(' ', '')}">${icon('phone')}${ltr(phone)}</a>`).join('')}</div>`;
  const place = (key, content) => section(WAREHOUSE[key].title, `<div class="card">${(WAREHOUSE[key].text || []).map(row => `<p>${say(row)}</p>`).join('')}${content}</div>`, ` data-place="${key}"`);
  const erbil = () => place('erbil', `<p class="label">${say(LANGS.map(code => ERBIL.address[code]))}</p>${reach(ERBIL)}`);

  const route = () => {
    const warehouse = {
      dubai: () => `<p class="label" lang="en" dir="ltr">${DUBAI.address.map(esc).join('<br>')}</p>${reach(DUBAI)}`,
      china: () => portal('#address/china-air', WORDS.myAddress),
      usa: () => whatsapp(WORDS.askAddress, WORDS.askMessage, 'button'),
    }[name];
    return {
      above: `<nav class="tabs" aria-label="${say(WORDS.routes)}">${Object.keys(ROUTES).map(page => link(page, say(PLACES[page]))).join('')}</nav>`,
      heading: `<h1 class="line"><span class="hear">${say(FROM[name])} </span><span>${say(PLACES[name])}</span><i></i><span class="hear"> ${say(TO)} </span><span>${say(PLACES.erbil)}</span></h1>`,
      board: `<div class="card board">${Object.keys(ROUTES[name].days).map(way => `<div class="way">${icon(way)}<p><strong>${say(WAYS[way])}</strong><span>${say(GOODS[`${name}/${way}`])}</span></p>${days(name, way)}</div>`).join('')}<p class="note">${say(WORDS.about)}</p></div>`,
      body: steps(WORDS.how, [pair(CODE), pair(SEND[name], name === 'dubai' ? portal('#address/dubai', WORDS.myAddress, 'more') : ''), pair(RECEIVE), pair(COLLECT)])
        + place(name, warehouse()) + points(WORDS.before, BEFORE) + erbil(),
    };
  };
  const views = {
    services: () => ({
      board: `<div class="card board">${Object.entries(ROUTES).map(([page, { days: ways }]) => `<a class="way trip" href="${pageUrl(lang, page)}"><strong>${say(PLACES[page])}</strong><span class="ways">${Object.keys(ways).map(way => `<span>${icon(way)}${say(WAYS[way])} ${days(page, way)}</span>`).join('')}</span>${icon('next')}</a>`).join('')}<p class="note">${say(WORDS.about)}</p></div>`,
      body: steps(WORDS.how, [pair(CODE), pair(RECEIVE), pair(COLLECT)]) + points(ACCOUNT.title, ACCOUNT.items) + erbil(),
    }),
    tracking: () => ({
      board: `<div class="card board"><a class="way" href="/" data-portal>${icon('account')}<p><strong>${say(TRACK.account[0])}</strong><span>${say(TRACK.account[1])}</span></p>${icon('next')}</a>`
        + `<a class="way" href="/#track" data-portal>${icon('search')}<p><strong>${say(TRACK.number[0])}</strong><span>${say(TRACK.number[1])} ${ltr('GC-2026-ab12cd34')}</span></p>${icon('next')}</a></div>`,
      body: steps(TRACK.title, TRACK.stages.map(row => pair(row))) + section(TRACK.help[0], `<p class="card">${say(TRACK.help[1])}</p>`),
    }),
    pricing: () => ({
      board: `<dl class="card board">${PRICE.parts.map(([what, how]) => `<div class="part"><dt>${say(what)}</dt><dd>${say(how)}</dd></div>`).join('')}</dl>`,
      body: section(PRICE.when[0], `<p class="card">${say(PRICE.when[1])}</p>`)
        + section(PRICE.know[0], `<div class="card"><p>${say(PRICE.know[1])}</p>${portal('#requests/quote', PRICE.calculator, 'button quiet')}</div>`)
        + section(PRICE.pay[0], `<p class="card">${say(PRICE.pay[1])}</p>`),
    }),
  };
  const { above = '', heading = `<h1>${say(PAGE[name].heading)}</h1>`, board, body } = (views[name] || route)();

  const title = `${say(PAGE[name].title)} | Globall Cloud`, about = say(PAGE[name].about);
  return `<!doctype html>
<html lang="${lang}" dir="${DIRECTION[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${about}">
<meta name="theme-color" content="#061428">
<meta name="color-scheme" content="light dark">
<link rel="canonical" href="${SITE}${url}">
${[...LANGS.map(code => [HREFLANG[code], code]), ['x-default', 'en']].map(([code, other]) => `<link rel="alternate" hreflang="${code}" href="${SITE}${pageUrl(other, name)}">`).join('\n')}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Globall Cloud">
<meta property="og:locale" content="${LOCALE[lang]}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${about}">
<meta property="og:url" content="${SITE}${url}">
<meta property="og:image" content="${SITE}/og-image.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/favicon-48.png" type="image/png" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/vendor/fonts/vazirmatn-variable-33.0.3.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/app/public-pages.css?v=1">
<script src="/app/public-pages.js?v=1" defer></script>
</head>
<body>
<a class="skip" href="#content">${say(WORDS.skip)}</a>
<header class="top"><div class="wrap">
<a class="brand" href="/" data-portal><img src="/brand-logo-192.png" alt="" width="36" height="36"><span>Globall Cloud</span></a>
${pages('pages', true)}
<nav class="languages" aria-label="${say(WORDS.language)}">${LANGS.map(code => `<a href="${pageUrl(code, name)}" lang="${code}" data-lang${code === lang ? ' aria-current="true"' : ''}>${LANGUAGE[code]}</a>`).join('')}</nav>
${portal('', WORDS.signIn, 'enter')}
</div></header>
<main id="content" tabindex="-1">
<div class="hero"><div class="wrap">
<div class="intro">${above}${heading}<p class="lead">${say(PAGE[name].lead)}</p>
<div class="actions">${whatsapp(WORDS.write, PAGE[name].message, 'button')}${portal('', WORDS.signIn, 'button quiet', 'account')}</div></div>
${board}
</div></div>
<div class="wrap body">${body}</div>
</main>
<footer><div class="wrap">
${pages('all')}
<p><span>© 2026 Globall Cloud</span><a href="/staff">${say(WORDS.staff)}</a></p>
</div></footer>
</body>
</html>
`;
}

// Every file the build publishes for these pages, by its path in the site.
export function publicFiles() {
  const addresses = LANGS.flatMap(lang => PAGES.map(name => [lang, name]));
  const files = new Map(addresses.map(([lang, name]) => [`${pageUrl(lang, name).slice(1)}index.html`, renderPage(lang, name)]));
  const locations = ['/', ...addresses.map(([lang, name]) => pageUrl(lang, name))];
  files.set('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${locations.map(url => `  <url><loc>${SITE}${url}</loc></url>`).join('\n')}
</urlset>
`);
  return files;
}
