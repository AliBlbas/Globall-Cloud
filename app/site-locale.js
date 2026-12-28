/* Shared language for the public pages, customer portal and staff console.
 * Keep the original UI copy so switching in place never rebuilds a form, drops a
 * selection, changes an option value, or requires a new request to the backend.
 */
(() => {
  'use strict';
  if (window.GCLocale) return;

  const storageKey = 'gc-site-language';
  const languages = ['ckb', 'ar', 'en'];
  const valid = code => languages.includes(code);
  const labels = { ckb: 'زمان', ar: 'اللغة', en: 'Language' };
  const names = { ckb: 'کوردی', ar: 'العربية', en: 'English' };
  const selectors = '[data-site-lang],#profLang,#profileForm select[name="locale"]';
  let choice = '';
  try {
    const saved = localStorage.getItem(storageKey);
    if (valid(saved)) choice = saved;
  } catch { /* storage unavailable, keep the choice in memory */ }
  let lang = choice || 'ckb';
  // A language chosen while its messages are still loading (see switchTo).
  let pending = '';
  const direction = () => lang === 'en' ? 'ltr' : 'rtl';
  const setRoot = root => {
    if (root.lang !== lang) root.lang = lang;
    if (root.dir !== direction()) root.dir = direction();
  };
  setRoot(document.documentElement);

  // One catalogue per language: whole messages, and messages with {0} variables.
  const catalogues = {};
  for (const code of languages) catalogues[code] = { messages: new Map(), formats: [] };
  const ready = new Set();
  const normalize = value => value.replace(/[\s\u200b\u200e\u200f]+/g, ' ').trim();
  const placeholder = /\{(\d+)\}/g;
  const badge = /^((?:\p{Extended_Pictographic}\uFE0F?|\p{Regional_Indicator}{2})\s+)(.+)$/u;
  const months = ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'];
  const calendar = {
    ar: ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'],
    en: 'January February March April May June July August September October November December'.split(' '),
  };
  const datePattern = new RegExp('(\\d{1,2}) (' + months.join('|') + ') (\\d{4})', 'g');

  function add(code, original, value, native) {
    const { messages, formats } = catalogues[code];
    const key = normalize(original);
    if (!key.includes('{0}')) {
      messages.set(key, value);
      return;
    }
    const parts = key.split(/\{\d+\}/g);
    // Match only complete messages with at least one literal anchor.
    const anchor = parts.reduce((a, b) => a.length > b.length ? a : b, '');
    if (!anchor.trim() || parts.length > 6) return;
    // A Sorani source already reads correctly in Sorani.
    if (code === 'ckb' && native) return;
    const words = parts.join('');
    const loose = /^· | ·$/.test(words);
    formats.push({ anchor, parts, value, weight: words.length - (loose ? 2 : 0), compound: key.includes(' · '), loose });
  }

  // Rows give a source with its Arabic, English and, when the source is not Sorani,
  // Sorani text. With { lang } they give one language: [source, translation = source].
  function register(rows, { multilingual = false, lang: only } = {}) {
    if (only !== undefined && !valid(only)) return;
    if (only !== undefined) {
      for (const [source, value = source] of rows) add(only, source, value, value === source);
    } else {
      for (const [source, ar, en, ckb = source] of rows) {
        const variants = { ckb, ar, en };
        // The server can store automatic notices in a previous account language.
        const sources = multilingual ? new Set([ckb, ar, en]) : [source];
        for (const original of sources) {
          const native = ckb === original && !multilingual;
          for (const code of languages) add(code, original, variants[code], native);
        }
      }
    }
    const changed = only === undefined ? languages : [only];
    for (const code of changed) {
      catalogues[code].formats.sort((a, b) => b.weight - a.weight || b.loose - a.loose);
      if (rows.length) ready.add(code);
    }
    if (changed.includes(lang)) apply(document);
  }

  // Use literal delimiters between variables. A run of placeholders must not
  // cause a regex to backtrack across an entire tracking list or notification.
  function parameters(key, parts) {
    const tail = parts[parts.length - 1];
    if (!key.startsWith(parts[0]) || !key.endsWith(tail)) return;
    let cursor = parts[0].length;
    const end = key.length - tail.length;
    const values = [];
    for (let i = 1; i < parts.length - 1; i++) {
      const at = key.indexOf(parts[i], cursor);
      if (at < 0 || at > end) return;
      values.push(key.slice(cursor, at));
      cursor = at + parts[i].length;
    }
    if (cursor > end) return;
    values.push(key.slice(cursor, end));
    return values;
  }

  function translate(key, code, depth) {
    const { messages, formats } = catalogues[code];
    const exact = messages.get(key);
    if (exact !== undefined) return exact;
    if (!key || depth > 6 || key.length > 1200) return key;
    // Words beside a value in an element of its own keep a loose separator: "Loading history · ".
    // It is not a part of the sentence, unless the message has one itself.
    const head = key.startsWith('· ') ? '· ' : '';
    const tail = key.slice(head.length).endsWith(' ·') ? ' ·' : '';
    const bare = () => key.slice(head.length, key.length - tail.length);
    if (head || tail) {
      const words = messages.get(bare());
      if (words !== undefined) return head + words + tail;
    }
    const formatPart = part => translate(part.trim(), code, depth + 1);
    for (const suffix of [' — Globall Cloud Staff', ' — Globall Cloud']) {
      if (key.endsWith(suffix)) return formatPart(key.slice(0, -suffix.length)) + ' — ' + formatPart(suffix.slice(3));
    }
    if (key.startsWith('\u2068') && key.endsWith('\u2069') && !key.slice(1).includes('\u2068')) {
      return '\u2068' + formatPart(key.slice(1, -1)) + '\u2069';
    }
    const compound = key.includes(' · ');
    if (code !== 'ckb' && /\d/.test(key)) {
      key = key.replace(datePattern, (_, day, month, year) =>
        day + ' ' + calendar[code][months.indexOf(month)] + ' ' + year);
    }
    // Prefer complete phrases over individual segments, including sentences
    // where the separators are part of the message and the word order differs.
    const words = bare();
    if (key.length > 1) {
      for (const item of formats) {
        if (compound !== item.compound || !key.includes(item.anchor)) continue;
        const values = parameters(item.loose ? key : words, item.parts);
        if (!values) continue;
        const sentence = item.value.replace(placeholder, (_, id) => formatPart(values[id]));
        return item.loose || !(head || tail) ? sentence : head + sentence.trim() + tail;
      }
    }
    if (head || tail) return head + formatPart(words) + tail;
    if (compound) return key.split(' · ').map(formatPart).join(' · ');
    if (key.startsWith('→ ')) return (code === 'en' ? '← ' : '→ ') + formatPart(key.slice(2));
    const icon = key.match(badge);
    if (icon) return icon[1] + formatPart(icon[2]);
    const numbered = key.match(/^(.+?) (\d+|\([\d,]+\))$/);
    if (numbered && messages.has(numbered[1])) return formatPart(numbered[1]) + ' ' + numbered[2];
    if (key.includes(' — ')) return key.split(' — ').map(formatPart).join(' — ');
    return key;
  }

  function text(value, code = lang) {
    if (!value || typeof value !== 'string' || !valid(code)) return value;
    if (value.includes('\n')) return value.split('\n').map(line => text(line, code)).join('\n');
    const key = normalize(value);
    if (!key) return value;
    const result = translate(key, code, 0);
    if (key === result) return value;
    return value.match(/^\s*/)[0] + result + value.match(/\s*$/)[0];
  }

  const excluded = [
    'script', 'style', 'noscript', 'code', 'pre', '[contenteditable]', '[translate="no"]',
    '[data-language-slot]', '#profLang', '#profileForm select[name="locale"]',
    '.gc-staff-mobile-user b', '#activateName', '#activateCode', '#sideName', '#sideAvatar', '#greetName', '#purchaseName', '#setGroup', '#setWhatsapp',
  ].join(',');
  const attributes = ['aria-label', 'aria-description', 'placeholder', 'title', 'alt', 'data-label', 'data-heading'];
  const history = new WeakMap();
  function update(node, attr) {
    const value = attr ? node.getAttribute(attr) : node.nodeValue;
    if (!value?.trim()) return;
    const key = attr || 'text';
    const cache = history.get(node);
    const prior = cache?.[key];
    const source = prior?.output === value ? prior.source : value;
    const output = text(source);
    if (value === output) return;
    const entries = cache || Object.create(null);
    entries[key] = { source, output };
    if (!cache) history.set(node, entries);
    if (attr) node.setAttribute(attr, output);
    else {
      const parent = node.parentElement;
      if (parent?.localName === 'option' && !parent.hasAttribute('value')) parent.setAttribute('value', parent.value);
      node.nodeValue = output;
    }
  }

  function mount(slot) {
    if (slot.firstElementChild) return;
    slot.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75"><circle cx="12" cy="12" r="9.3"/><ellipse cx="12" cy="12" rx="4.1" ry="9.3"/><path d="M3 12h18"/></svg>' +
      '<span aria-hidden="true"></span><select data-site-lang><option lang="ckb" value="ckb">کوردی</option><option lang="ar" value="ar">العربية</option><option lang="en" value="en">English</option></select>';
    sync(slot.querySelector('select'));
  }

  // A picker shows the chosen language, also while its messages load.
  function sync(select) {
    const chosen = pending || lang;
    if (select.value !== chosen) select.value = chosen;
    if (select.hasAttribute('data-site-lang')) {
      const shown = select.previousElementSibling;
      if (shown.textContent !== names[chosen]) shown.textContent = names[chosen];
      if (select.getAttribute('aria-label') !== labels[lang]) select.setAttribute('aria-label', labels[lang]);
      if (select.title !== labels[lang]) select.title = labels[lang];
    }
  }

  function visit(node) {
    if (node.nodeType === 3) { update(node); return; }
    if (node.nodeType !== 1) return;
    if (node.hasAttribute('data-language-slot')) { mount(node); return; }
    if (node.localName === 'select' && node.matches(selectors)) { sync(node); return; }
    if (node.matches(excluded)) return;
    if (node.hasAttributes()) {
      for (const attr of attributes) if (node.hasAttribute(attr)) update(node, attr);
      if (node.matches('meta[name="description"],meta[property="og:title"],meta[property="og:description"]')) update(node, 'content');
    }
    if (node.localName === 'textarea') return;
    for (let child = node.firstChild; child; child = child.nextSibling) visit(child);
  }

  function apply(scope = document) {
    if (scope.nodeType === 9) {
      setRoot(scope.documentElement);
      visit(scope.documentElement);
    } else if (!scope.parentElement?.closest(excluded + ',textarea')) visit(scope);
  }

  // A page can name one messages file per language (scripts/locale-split.mjs) and
  // load only the chosen one. Another language loads when it is chosen.
  const files = document.querySelector('script[data-gc-messages-ckb][data-gc-messages-ar][data-gc-messages-en]');
  const loading = new Map();
  function fetchMessages(code, retry) {
    return new Promise(resolve => {
      const url = new URL(files.getAttribute('data-gc-messages-' + code), location.href);
      if (url.origin !== location.origin) { resolve(false); return; }
      if (retry) url.searchParams.set('gc_asset_retry', '1');
      const script = document.createElement('script');
      script.src = url.href;
      script.setAttribute('data-gc-messages', code);
      script.onload = () => resolve(ready.has(code));
      script.onerror = () => {
        script.remove();
        resolve(false);
      };
      document.head.appendChild(script);
    });
  }

  // Resolves to whether the language's messages are loaded. A file that fails is
  // asked for once more, as other static files are; a later choice tries again.
  function load(code, retry = false) {
    if (!files || ready.has(code)) return Promise.resolve(ready.has(code));
    if (!loading.has(code)) {
      const request = retry ? fetchMessages(code, true)
        : fetchMessages(code, false).then(loaded => loaded || fetchMessages(code, true));
      loading.set(code, request.then(loaded => {
        loading.delete(code);
        return loaded;
      }));
    }
    return loading.get(code);
  }

  function show(next) {
    const changed = lang !== next;
    lang = next;
    setRoot(document.documentElement);
    document.querySelectorAll(selectors).forEach(sync);
    if (!changed) return;
    window.dispatchEvent(new CustomEvent('gc:languagechange', { detail: { lang, dir: direction() } }));
    apply(document);
  }

  // Resolves to the language in effect. A language is shown only with its messages:
  // until its file has loaded, the page keeps the language it has.
  function switchTo(next) {
    if (!valid(next)) return Promise.resolve(lang);
    if (!files || ready.has(next)) {
      pending = '';
      show(next);
      return Promise.resolve(lang);
    }
    pending = next;
    document.querySelectorAll(selectors).forEach(sync);
    return load(next).then(loaded => {
      if (pending !== next) return lang;
      pending = '';
      if (loaded) show(next);
      else document.querySelectorAll(selectors).forEach(sync);
      return lang;
    });
  }

  function set(next) {
    if (!valid(next)) return Promise.resolve(lang);
    choice = next;
    try { localStorage.setItem(storageKey, next); } catch { /* session only */ }
    return switchTo(next);
  }

  // Migrate a previous preference only if the visitor has not made a site-wide
  // choice. A profile read arriving later must never undo a language change.
  function useProfile(...preferences) {
    if (!choice) void switchTo(preferences.find(valid) || 'ckb');
    return lang;
  }

  // For locale-recovery.js: ask once more for the messages of the shown language.
  function restore() {
    return files ? load(lang, true) : Promise.resolve(ready.has(lang));
  }

  window.GCLocale = Object.freeze({
    get lang() { return lang; }, get dir() { return direction(); },
    get hasChoice() { return Boolean(choice); },
    get hasMessages() { return ready.has(lang); },
    text, register, set, useProfile, apply, restore,
  });

  document.addEventListener('change', event => {
    if (event.target.matches?.(selectors)) set(event.target.value);
  }, true);
  window.addEventListener('storage', event => {
    if (event.key !== storageKey || !valid(event.newValue)) return;
    choice = event.newValue;
    void switchTo(choice);
  });

  // Only process new nodes and changed UI attributes. New staff tabs, validation
  // messages, live status updates and async dialogs all use the same catalogue.
  const observer = new MutationObserver(records => {
    for (const record of records) {
      const node = record.target;
      if (!node.isConnected) continue;
      if (record.type === 'childList') {
        if (!record.addedNodes.length || node.closest?.(excluded + ',textarea')) continue;
        for (const child of record.addedNodes) if (child.isConnected) visit(child);
      } else if (record.type === 'characterData') {
        if (!node.parentElement?.closest(excluded + ',textarea')) update(node);
      } else if (!node.closest(excluded)) update(node, record.attributeName);
    }
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: attributes,
  });
  // A messages file that ran before this script left its rows here.
  const queued = window.GCLocaleRows;
  window.GCLocaleRows = undefined;
  if (Array.isArray(queued)) for (const [rows, options] of queued) register(rows, options);
  apply(document);
  window.dispatchEvent(new Event('gc:localeready'));
})();
