/* Globall Cloud — content fingerprints for long-cached assets.
 *
 * Pages and loaders name local assets as "/path/file.ext?v=<version>". The build
 * rewrites every such reference to ?v=<first 16 hex digits of the SHA-256 of the
 * published file>, so an edited file always gets a new URL and nobody has to
 * remember to change ?v= by hand. The ?v= values written in the source are only
 * placeholders.
 *
 * A file that names other files is fingerprinted after them, from its rewritten
 * content, so a change deep in a loader chain also changes every URL that leads
 * to it. A reference cycle stops the build: no single fingerprint can describe it.
 *
 * Only exact references are rewritten: a quote or "url(" followed by a root path
 * to a published file, ?v= and a plain version, then the closing quote or ")".
 * URLs built at runtime ('/x.js?v=' + VERSION, template literals) stay as
 * written, and third-party files under vendor/ are never rewritten.
 */
import { createHash } from 'node:crypto';

const SOURCE = /\.(?:html|css|js)$/;
const REFERENCE = /(["'`(])(\/[A-Za-z0-9_./-]+\.(?:css|js|png|svg|jpe?g|webp|woff2|ico))\?v=([A-Za-z0-9._-]+)(?=["'`)])/g;

export const fingerprint = (content) => createHash('sha256').update(content).digest('hex').slice(0, 16);

/**
 * @param {Map<string, Buffer>} files published files keyed by path relative to the site root
 * @returns {{ changed: Map<string, Buffer>, versions: Record<string, string> }}
 *   changed: rewritten files; versions: "/path" -> fingerprint for every versioned asset
 */
export function versionAssets(files) {
  const finished = new Map();
  const digests = new Map();
  const changed = new Map();
  const versions = {};
  const visiting = [];

  const digestOf = (name) => {
    if (!digests.has(name)) digests.set(name, fingerprint(finalContent(name)));
    return digests.get(name);
  };

  function finalContent(name) {
    if (finished.has(name)) return finished.get(name);
    const original = files.get(name);
    if (!SOURCE.test(name) || name.startsWith('vendor/')) {
      finished.set(name, original);
      return original;
    }
    if (visiting.includes(name)) {
      const loop = [...visiting.slice(visiting.indexOf(name)), name].map((step) => `/${step}`).join(' -> ');
      throw new Error(`Asset version cycle: ${loop}`);
    }
    visiting.push(name);
    const source = original.toString('utf8');
    const rewritten = source.replace(REFERENCE, (match, opening, asset) => {
      const target = asset.slice(1);
      if (!files.has(target)) return match;
      versions[asset] = digestOf(target);
      return `${opening}${asset}?v=${versions[asset]}`;
    });
    visiting.pop();
    const result = rewritten === source ? original : Buffer.from(rewritten, 'utf8');
    if (result !== original) changed.set(name, result);
    finished.set(name, result);
    return result;
  }

  for (const name of [...files.keys()].sort()) finalContent(name);
  const sorted = Object.fromEntries(Object.keys(versions).sort().map((asset) => [asset, versions[asset]]));
  return { changed, versions: sorted };
}
