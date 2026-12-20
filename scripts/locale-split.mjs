/* Globall Cloud — one messages file per language for the Staff page.
 *
 * app/messages-staff.js keeps every UI message with its Arabic and English text,
 * and its Sorani text when the source is not Sorani: one catalogue that people
 * edit. A page shows one language at a time, so the build writes a file per
 * language and the page loads the chosen one through app/messages-loader.js;
 * app/site-locale.js loads another language when it is chosen.
 *
 * The Arabic and English files hold every row as [source, translation]. The
 * Sorani file holds the rows whose Sorani text differs from the source, and the
 * Sorani rows that keep the matcher's results the same. A whole message stops
 * app/site-locale.js from taking a text apart, so a Sorani message stays when it
 * contains text that changes in Sorani: a translated message, the fixed text of
 * a translated message with {0}, or " — ", after which a trailing number is
 * matched with the message. Every other Sorani message reads the same with or
 * without its row. tests/locale-split.behavior.mjs compares every text of the
 * catalogue, in every language, with the whole file.
 */
import vm from 'node:vm';

export const LANGUAGES = ['ckb', 'ar', 'en'];
const NAMES = { ckb: 'Sorani (ckb)', ar: 'Arabic (ar)', en: 'English (en)' };
// As app/site-locale.js compares texts.
const normalize = (value) => value.replace(/[\s\u200b\u200e\u200f]+/g, ' ').trim();
const isText = (value) => typeof value === 'string' && value.trim() !== '';

/** The rows a catalogue registers, read by running it as the browser does. */
export function readCatalogue(source, name) {
  const calls = [];
  const register = (rows, options) => { calls.push([rows, options]); };
  try {
    vm.runInNewContext(source, { window: { GCLocale: { register } } }, { filename: name });
  } catch (error) {
    throw new Error(`${name} could not be read: ${error.message}`);
  }
  const rows = [];
  for (const [list, options] of calls) {
    if (options !== undefined) throw new Error(`${name}: only rows without options can be split`);
    if (!Array.isArray(list)) throw new Error(`${name}: register() expects a list of rows`);
    for (const row of list) {
      if (!Array.isArray(row) || row.length < 3 || row.length > 4 || !row.every(isText)) {
        throw new Error(`${name} row ${rows.length + 1}: expected 3 or 4 texts`);
      }
      rows.push([...row]);
    }
  }
  if (!rows.length) throw new Error(`${name} registers no messages`);
  return rows;
}

/** The rows of each language: { ckb, ar, en }, in catalogue order. */
export function splitCatalogue(rows) {
  // What changes a text in Sorani: a translated message, or the longest fixed
  // part of a translated message with variables, which the matcher looks for.
  const changes = [];
  for (const [source, , , ckb = source] of rows) {
    if (ckb === source) continue;
    const key = normalize(source);
    if (!key.includes('{0}')) {
      changes.push(key);
      continue;
    }
    const parts = key.split(/\{\d+\}/g);
    const anchor = parts.reduce((a, b) => (a.length > b.length ? a : b), '');
    if (anchor.trim() && parts.length <= 6) changes.push(anchor);
  }
  const ckb = [];
  for (const [source, , , translation = source] of rows) {
    if (translation !== source) {
      ckb.push([source, translation]);
      continue;
    }
    const key = normalize(source);
    // A Sorani message with variables is never matched in Sorani.
    if (key.includes('{0}')) continue;
    if (key.includes(' — ') || changes.some((part) => key.includes(part))) ckb.push([source]);
  }
  return {
    ckb,
    ar: rows.map(([source, ar]) => [source, ar]),
    en: rows.map(([source, , en]) => [source, en]),
  };
}

/** A language file: it registers its rows, or leaves them for the runtime if it runs first. */
export function messagesScript(rows, lang, from) {
  if (!LANGUAGES.includes(lang)) throw new Error(`unknown language ${lang}`);
  return `// Generated from ${from} by scripts/locale-split.mjs: the ${NAMES[lang]} messages. Edit ${from}.\n` +
    '(function (rows, options) {\n' +
    '  if (window.GCLocale) window.GCLocale.register(rows, options);\n' +
    '  else (window.GCLocaleRows = window.GCLocaleRows || []).push([rows, options]);\n' +
    `})([\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n], ${JSON.stringify({ lang })});\n`;
}

/** The page with its catalogue script replaced by the loader, which names a file per language. */
export function useLanguageFiles(html, { catalogue, files, loader = '/app/messages-loader.js' }) {
  const escaped = catalogue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tag = new RegExp(`<script src="${escaped}\\?v=[A-Za-z0-9._-]+" defer></script>`, 'g');
  const found = html.match(tag) || [];
  if (found.length !== 1) throw new Error(`the page loads ${catalogue} ${found.length} times; expected once`);
  const names = LANGUAGES.map((code) => ` data-gc-messages-${code}="${files[code]}?v=locale"`).join('');
  return html.replace(tag, () => `<script src="${loader}?v=locale"${names}></script>`);
}
