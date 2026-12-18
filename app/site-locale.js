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
  const direction = () => lang === 'en' ? 'ltr' : 'rtl';
  const setRoot = root => {
    if (root.lang !== lang) root.lang = lang;
    if (root.dir !== direction()) root.dir = direction();
  };
  setRoot(document.documentElement);

  const messages = new Map();
  const formats = [];
  const normalize = value => value.replace(/[\s\u200b\u200e\u200f]+/g, ' ').trim();
  const placeholder = /\{(\d+)\}/g;
  const badge = /^((?:\p{Extended_Pictographic}\uFE0F?|\p{Regional_Indicator}{2})\s+)(.+)$/u;
  const months = ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'];
  const calendar = {
    ar: ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'],
    en: 'January February March April May June July August September October November December'.split(' '),
  };
  const datePattern = new RegExp('(\\d{1,2}) (' + months.join('|') + ') (\\d{4})', 'g');

  function register(rows, { multilingual = false } = {}) {
    for (const [source, ar, en, ckb = source] of rows) {
      const variants = { ckb, ar, en };
      // The server can store automatic notices in a previous account language.
      const sources = multilingual ? new Set([ckb, ar, en]) : [source];
      for (const original of sources) {
        const key = normalize(original);
        if (!key.includes('{0}')) {
          messages.set(key, variants);
          continue;
        }
        const parts = key.split(/\{\d+\}/g);
        // Match only complete messages with at least one literal anchor.
        const anchor = parts.reduce((a, b) => a.length > b.length ? a : b, '');
        if (!anchor.trim() || parts.length > 6) continue;
        formats.push({ anchor, parts, variants, native: ckb === original && !multilingual,
          weight: parts.join('').length, compound: key.includes(' · ') });
      }
    }
    formats.sort((a, b) => b.weight - a.weight);
    apply(document);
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
    const exact = messages.get(key);
    if (exact) return exact[code];
    if (!key || depth > 6 || key.length > 1200) return key;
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
    if (key.length > 1) {
      for (const item of formats) {
        if (compound !== item.compound || !key.includes(item.anchor)) continue;
        if (code === 'ckb' && item.native) continue;
        const values = parameters(key, item.parts);
        if (values) return item.variants[code].replace(placeholder, (_, id) => formatPart(values[id]));
      }
    }
    if (compound) return key.split(' · ').map(formatPart).join(' · ');
    if (key.startsWith('· ')) return '· ' + formatPart(key.slice(2));
    if (key.endsWith(' ·')) return formatPart(key.slice(0, -2)) + ' ·';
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
    '[data-fin-lang]', '[data-language-slot]', '#profLang', '#profileForm select[name="locale"]',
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

  function sync(select) {
    if (select.value !== lang) select.value = lang;
    if (select.hasAttribute('data-site-lang')) {
      const shown = select.previousElementSibling;
      if (shown.textContent !== names[lang]) shown.textContent = names[lang];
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

  function switchTo(next) {
    if (!valid(next)) return;
    const changed = lang !== next;
    lang = next;
    setRoot(document.documentElement);
    document.querySelectorAll(selectors).forEach(sync);
    if (!changed) return;
    window.dispatchEvent(new CustomEvent('gc:languagechange', { detail: { lang, dir: direction() } }));
    apply(document);
  }

  function set(next) {
    if (!valid(next)) return;
    choice = next;
    try { localStorage.setItem(storageKey, next); } catch { /* session only */ }
    switchTo(next);
  }

  // Migrate a previous preference only if the visitor has not made a site-wide
  // choice. A profile read arriving later must never undo a language change.
  function useProfile(...preferences) {
    if (!choice) switchTo(preferences.find(valid) || 'ckb');
    return lang;
  }

  window.GCLocale = Object.freeze({
    get lang() { return lang; }, get dir() { return direction(); },
    get hasChoice() { return Boolean(choice); },
    get hasMessages() { return messages.size > 0; },
    text, register, set, useProfile, apply,
  });

  document.addEventListener('change', event => {
    if (event.target.matches?.(selectors)) set(event.target.value);
  }, true);
  window.addEventListener('storage', event => {
    if (event.key !== storageKey || !valid(event.newValue)) return;
    choice = event.newValue;
    switchTo(choice);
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
  apply(document);
  window.dispatchEvent(new Event('gc:localeready'));
})();
