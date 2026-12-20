/* Globall Cloud — stylesheet bundles.
 *
 * A page that links many stylesheets in a row makes the browser fetch each one
 * before it can draw. The build joins every run of adjacent stylesheets into one
 * file, placed where the first link was, with the files in the same order. The
 * cascade is therefore exactly the same; only the number of downloads drops.
 *
 * A run ends at anything that could change what the page does:
 *   - an inline <style> (it sits between two stylesheets in the cascade),
 *   - an inline or a classic (blocking) <script>,
 *   - text, or any element other than <meta>, a comment or a deferred/async <script src>,
 *   - a stylesheet that keeps its own link: one under /vendor/, one without ?v=,
 *     one with attributes other than data-*, or one that a script names, by path
 *     or by file name alone, in the given script text or in an inline <script>
 *     of the page (the script may look for its link).
 * A run of a single stylesheet is left as it is.
 *
 * Every file is checked before it is joined (checkStylesheet): it must end
 * cleanly, so that nothing it leaves open can swallow the next file, and it may
 * not use @import, @charset, @namespace or a relative url(), which mean something else
 * inside a bundle. Minifying only removes whitespace and comments.
 */
import { transformSync } from 'esbuild';

const STYLESHEET = /^<link rel="stylesheet" href="(\/(?!\/)[A-Za-z0-9_./-]+\.css)\?v=[A-Za-z0-9._-]+"((?: data-[a-z0-9-]+="[^"]*")*)>$/;
const TOKEN = /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<[^>]+>/g;

// A deferred or async external script runs after parsing, whatever stylesheets
// come before it, so moving a stylesheet past it changes nothing.
const isTransparent = (tag) => {
  if (tag.startsWith('<!--') || /^<meta\b/i.test(tag)) return true;
  const script = tag.match(/^<script\b([^>]*)>\s*<\/script\s*>$/i);
  if (!script) return false;
  const attributes = script[1].replace(/"[^"]*"|'[^']*'/g, '""');
  return /\ssrc=/i.test(attributes) && /\s(?:defer|async)(?=[\s=>]|$)/i.test(attributes);
};

const readString = (css, start, fail) => {
  const quote = css[start];
  for (let i = start + 1; i < css.length; i += 1) {
    if (css[i] === '\\') { i += 1; continue; }
    if (css[i] === quote) return i + 1;
    if (css[i] === '\n' || css[i] === '\r' || css[i] === '\f') fail('a string is not closed before the end of its line');
  }
  return fail('a string is not closed');
};

export function checkStylesheet(name, css) {
  const fail = (reason) => { throw new Error(`Stylesheet ${name} cannot be bundled: ${reason}`); };
  const checkUrl = (value) => {
    const target = value.trim();
    if (!/^(?:\/|data:|#|https?:)/i.test(target)) fail(`relative url(${target}) would point somewhere else from a bundle`);
  };
  let depth = 0;
  let open = false; // something began at the top level and has not ended yet
  let atRule = false;
  for (let i = 0; i < css.length;) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) fail('a comment is not closed');
      i = end + 2;
      continue;
    }
    if (/\s/.test(c)) { i += 1; continue; }
    if (depth === 0 && !open) { open = true; atRule = c === '@'; }
    if (c === '\\') { i += 2; continue; } // an escaped character is never syntax
    if (c === '"' || c === "'") { i = readString(css, i, fail); continue; }
    if (c === '@' && depth === 0) {
      const word = css.slice(i + 1).match(/^[A-Za-z-]+/)?.[0].toLowerCase();
      if (word === 'import' || word === 'charset' || word === 'namespace') fail(`@${word} only works at the start of a stylesheet`);
    }
    if ((c === 'u' || c === 'U') && /^url\(/i.test(css.slice(i, i + 4)) && !/[A-Za-z0-9_-]/.test(css[i - 1] || '')) {
      let j = i + 4;
      while (/\s/.test(css[j] || '')) j += 1;
      if (css[j] === '"' || css[j] === "'") {
        const end = readString(css, j, fail);
        checkUrl(css.slice(j + 1, end - 1));
        i = end; // the closing ) is an ordinary character
        continue;
      }
      const close = css.indexOf(')', j);
      if (close < 0) fail('a url( is not closed');
      checkUrl(css.slice(j, close));
      i = close + 1;
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth < 0) fail('an unmatched } closes nothing');
      if (depth === 0) open = false;
    } else if (c === ';' && depth === 0) {
      if (!atRule) fail('a stray ; at the top level');
      open = false;
    }
    i += 1;
  }
  if (depth > 0) fail('a block is not closed');
  if (open) fail('text is left after the last rule');
}

export function minifyStylesheet(text, name) {
  let result;
  try {
    result = transformSync(text, { loader: 'css', minifyWhitespace: true, charset: 'utf8', logLevel: 'silent', sourcefile: name });
  } catch (error) {
    throw new Error(`Stylesheet ${name} cannot be minified: ${error.message}`);
  }
  if (result.warnings.length) throw new Error(`Stylesheet ${name} cannot be minified safely: ${result.warnings.map((warning) => warning.text).join('; ')}`);
  return result.code.replace(/\n$/, '');
}

// Whether the text names the stylesheet's file, with or without its folder.
const namedIn = (text) => (file) => {
  const name = file.slice(file.lastIndexOf('/') + 1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^A-Za-z0-9_.-])${name}`).test(text);
};

export function bundleStylesheets(html, { page, read, scripts = '', minify }) {
  const inline = [...html.matchAll(/<script\b(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script\s*>/gi)].map((match) => match[1]);
  const isSeparate = namedIn([scripts, ...inline].join('\n'));
  const runs = [];
  let run = [];
  const end = () => {
    if (run.length > 1) runs.push(run);
    run = [];
  };
  let last = 0;
  for (const match of html.matchAll(TOKEN)) {
    if (html.slice(last, match.index).trim()) end();
    last = match.index + match[0].length;
    const sheet = match[0].match(STYLESHEET);
    if (sheet && !sheet[1].startsWith('/vendor/') && !isSeparate(sheet[1])) {
      run.push({ start: match.index, stop: last, file: sheet[1] });
    } else if (!isTransparent(match[0])) end();
  }
  if (html.slice(last).trim()) end();
  end();

  const bundles = [];
  let output = '';
  let cursor = 0;
  runs.forEach((links, index) => {
    const files = links.map((entry) => entry.file);
    const bundlePath = `/bundles/${page}-${index + 1}.css`;
    const content = files.map((file) => {
      const text = read(file);
      if (typeof text !== 'string') throw new Error(`Stylesheet bundle ${bundlePath}: ${file} is missing`);
      checkStylesheet(file, text);
      return minify(text, file);
    }).join('\n') + '\n';
    bundles.push({ path: bundlePath, files, content });
    const [first, ...rest] = links;
    output += html.slice(cursor, first.start) + `<link rel="stylesheet" href="${bundlePath}?v=bundle" data-gc-css-bundle="${files.join(' ')}">`;
    cursor = first.stop;
    for (const entry of rest) {
      output += html.slice(cursor, entry.start).replace(/\s*$/, ''); // the link goes with the space before it
      cursor = entry.stop;
    }
  });
  return { html: output + html.slice(cursor), bundles };
}
