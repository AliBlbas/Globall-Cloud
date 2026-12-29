// Long caching must never leave a browser running an old file.
// The build names every asset a page loads with ?v=<fingerprint of its content>,
// and the edge middleware allows a one-year cache only when that fingerprint
// matches the file the same deployment is serving.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { versionAssets } from '../scripts/asset-versions.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fingerprint = (content) => createHash('sha256').update(content).digest('hex').slice(0, 16);
const files = (entries) => new Map(Object.entries(entries).map(([name, text]) => [name, Buffer.from(text)]));
const text = (result, name) => result.changed.get(name)?.toString() ?? null;
let passed = 0;
const check = async (label, run) => { await run(); passed += 1; console.log(`✓ ${label}`); };

await check('a page names each asset by a fingerprint of its content', () => {
  const input = files({
    'page.html': '<link rel="stylesheet" href="/a.css?v=20261219-old-1"><script src="/app/b.js?v=2" defer></script>',
    'a.css': 'body{color:red}',
    'app/b.js': 'console.log(1)',
  });
  const result = versionAssets(input);
  assert.equal(text(result, 'page.html'),
    `<link rel="stylesheet" href="/a.css?v=${fingerprint('body{color:red}')}"><script src="/app/b.js?v=${fingerprint('console.log(1)')}" defer></script>`);
  assert.deepEqual(result.versions, { '/a.css': fingerprint('body{color:red}'), '/app/b.js': fingerprint('console.log(1)') });
  assert.equal(result.changed.has('a.css'), false, 'files without references are not rewritten');
});

await check('a loader is fingerprinted after the files it loads, so a changed file changes every URL that leads to it', () => {
  const build = (leaf) => versionAssets(files({
    'page.html': '<script src="/loader.js?v=1"></script><script src="/other.js?v=1"></script>',
    'loader.js': "const list = ['/leaf.js?v=1'];",
    'leaf.js': leaf,
    'other.js': 'other()',
  }));
  const before = build('leaf(1)');
  const after = build('leaf(2)');
  assert.equal(text(before, 'loader.js'), `const list = ['/leaf.js?v=${fingerprint('leaf(1)')}'];`);
  assert.equal(before.versions['/loader.js'], fingerprint(text(before, 'loader.js')), 'the loader fingerprint covers its rewritten content');
  assert.notEqual(after.versions['/leaf.js'], before.versions['/leaf.js']);
  assert.notEqual(after.versions['/loader.js'], before.versions['/loader.js']);
  assert.equal(after.versions['/other.js'], before.versions['/other.js'], 'unrelated files keep their URL and their cache');
  assert.deepEqual(build('leaf(1)').versions, before.versions, 'the same files always give the same fingerprints');
});

await check('references the build cannot resolve are left exactly as written', () => {
  const source = [
    "load('/dynamic.js?v=' + VERSION);",
    'load(`/messages-${lang}.js?v=1`);',
    "load('relative.js?v=1');",
    "load('/missing.js?v=1');",
    "load('/page.html?v=1');",
  ].join('\n');
  const result = versionAssets(files({ 'app.js': source, 'dynamic.js': 'd()', 'relative.js': 'r()', 'page.html': '<p>' }));
  assert.equal(result.changed.has('app.js'), false);
  assert.deepEqual(result.versions, {});
});

await check('vendor libraries are never rewritten, but a page can still version a vendor file', () => {
  const result = versionAssets(files({
    'page.html': '<link rel="stylesheet" href="/vendor/fonts/font.css?v=33.0.3">',
    'vendor/fonts/font.css': '@font-face{}',
    'vendor/lib.js': "fetch('/page-data.js?v=1')",
    'page-data.js': 'x()',
  }));
  assert.equal(text(result, 'page.html'), `<link rel="stylesheet" href="/vendor/fonts/font.css?v=${fingerprint('@font-face{}')}">`);
  assert.equal(result.changed.has('vendor/lib.js'), false);
  assert.deepEqual(Object.keys(result.versions), ['/vendor/fonts/font.css']);
});

await check('a reference cycle stops the build instead of producing a wrong fingerprint', () => {
  assert.throws(() => versionAssets(files({
    'a.js': "load('/b.js?v=1')",
    'b.js': "load('/a.js?v=1')",
  })), /cycle: \/a\.js -> \/b\.js -> \/a\.js/);
});

// The edge middleware, with the deployment's own fingerprint list behind env.ASSETS.
const middlewareSource = fs.readFileSync(path.join(ROOT, 'functions/_middleware.js'), 'utf8');
let instance = 0;
const freshMiddleware = () => import('data:text/javascript;base64,' + Buffer.from(`${middlewareSource}\n// instance ${instance += 1}`).toString('base64'));
const LONG = 'public, max-age=31536000, immutable';
const noStorage = r => {
  assert.match(r.headers.get('cache-control'), /\bno-store\b/);
  assert.equal(r.headers.get('cdn-cache-control'), 'no-store');
  assert.equal(r.headers.get('cloudflare-cdn-cache-control'), 'no-store');
};
const assetsServing = (versions, log = []) => ({
  fetch: async (request) => {
    const url = new URL(request.url ?? request);
    log.push(url.pathname);
    return url.pathname === '/asset-versions.json' ? Response.json(versions) : new Response('missing', { status: 404 });
  },
});
const serve = (edge, address, { env, status = 200, method = 'GET', cache = 'public, max-age=14400' } = {}) => edge.onRequest({
  request: new Request(address, { method }),
  env,
  next: async () => new Response(status === 304 ? null : 'asset', { status, headers: { 'cache-control': cache } }),
});

await check('the barcode worker keeps its isolated policy and only its current URL can be cached for a year', async () => {
  const edge = await freshMiddleware();
  const file = edge.BARCODE_WORKER_PATH;
  const log = [], env = { ASSETS: assetsServing({ [file]: '1111111111111111' }, log) };
  const base = 'https://globallcloud.com' + file;
  const current = base + '?v=1111111111111111';
  const results = await Promise.all([
    serve(edge, current, { env }),
    serve(edge, current, { env, method: 'HEAD' }),
    serve(edge, current, { env, status: 304 }),
    serve(edge, base, { env }),
    serve(edge, base + '?v=0000000000000000', { env }),
    serve(edge, current, { env, method: 'POST' }),
    serve(edge, current, { env, status: 503 }),
  ]);
  results.forEach((r, i) => {
    assert.equal(r.headers.get('content-security-policy'), edge.OCR_WORKER_CSP);
    assert.equal(r.headers.get('cache-control') === LONG, i < 3);
  });
  assert.match(results.at(-1).headers.get('cache-control'), /no-store/);
  assert.deepEqual(log, ['/asset-versions.json']);
  const page = await serve(edge, 'https://globallcloud.com/staff', { env });
  assert.doesNotMatch(page.headers.get('content-security-policy'), /unsafe-eval/);
  assert.match(page.headers.get('cache-control'), /no-store/);
});

await check('the OCR bootstrap overrides the vendor cache while keeping the pinned library immutable', async () => {
  const edge = await freshMiddleware();
  const prefix = 'https://globallcloud.com' + edge.OCR_WORKER_PATH;
  const file = 'gc-ocr-worker-20261220.js';
  const options = { cache: LONG, env: { ASSETS: assetsServing({ [edge.OCR_WORKER_PATH + file]: '2222222222222222' }, []) } };
  for (const [asset, immutable] of [
    [file, false], [file + '?v=1111111111111111', false], [file + '?v=2222222222222222', true],
    ['worker.min.js', true], ['eng.traineddata.gz', true], ['tesseract-core-lstm.wasm.js', true],
  ]) {
    const r = await serve(edge, prefix + asset, options);
    assert.equal(r.headers.get('content-security-policy'), edge.OCR_WORKER_CSP);
    if (!immutable && asset.includes('?v=')) noStorage(r);
    else assert.equal(r.headers.get('cache-control'), immutable ? LONG : 'public, max-age=0, must-revalidate');
  }
  const missing = await serve(edge, prefix + file, { ...options, status: 404 });
  assert.match(missing.headers.get('cache-control'), /no-store/);
});

await check('the edge allows a one-year cache only for the exact fingerprint it is serving', async () => {
  const edge = await freshMiddleware();
  const log = [];
  const env = { ASSETS: assetsServing({ '/gc-care.css': 'aaaaaaaaaaaaaaaa' }, log) };
  const [match, retry, notModified, head] = await Promise.all([
    serve(edge, 'https://globallcloud.com/gc-care.css?v=aaaaaaaaaaaaaaaa', { env }),
    serve(edge, 'https://globallcloud.com/gc-care.css?v=aaaaaaaaaaaaaaaa&gc_asset_retry=1', { env }),
    serve(edge, 'https://globallcloud.com/gc-care.css?v=aaaaaaaaaaaaaaaa', { env, status: 304 }),
    serve(edge, 'https://globallcloud.com/gc-care.css?v=aaaaaaaaaaaaaaaa', { env, method: 'HEAD' }),
  ]);
  for (const response of [match, retry, notModified, head]) assert.equal(response.headers.get('cache-control'), LONG);
  const [stale, unversioned, other, failed, post] = await Promise.all([
    serve(edge, 'https://globallcloud.com/gc-care.css?v=20261218-care-1', { env }),
    serve(edge, 'https://globallcloud.com/gc-care.css', { env }),
    serve(edge, 'https://globallcloud.com/gc-operations.css?v=aaaaaaaaaaaaaaaa', { env }),
    serve(edge, 'https://globallcloud.com/gc-care.css?v=aaaaaaaaaaaaaaaa', { env, status: 503 }),
    serve(edge, 'https://globallcloud.com/gc-care.css?v=aaaaaaaaaaaaaaaa', { env, method: 'POST' }),
  ]);
  noStorage(stale);
  noStorage(other);
  for (const response of [unversioned, post]) assert.equal(response.headers.get('cache-control'), 'public, max-age=14400');
  assert.match(failed.headers.get('cache-control'), /no-store/, 'an error is never cached');
  assert.deepEqual(log, ['/asset-versions.json'], 'the fingerprint list is read once per deployment instance');
});

await check('a request handled by an earlier deployment cannot cache yesterday’s file under today’s URL', async () => {
  const previous = await freshMiddleware(), current = await freshMiddleware();
  const file = '/app/messages-staff-ar.js';
  const old = '1010101010101010', version = '2020202020202020';
  const url = 'https://globallcloud.com' + file + '?v=' + version;
  const env = { ASSETS: assetsServing({ [file]: old }) };
  for (const opts of [{}, { method: 'HEAD' }, { status: 304 }, { status: 206 }]) {
    const stale = await serve(previous, url, { ...opts, env, cache: LONG });
    noStorage(stale);
    assert.equal(stale.status, opts.status || 200);
  }
  const updated = { ASSETS: assetsServing({ [file]: version }) };
  const actual = await serve(current, url, { env: updated });
  assert.equal(actual.headers.get('cache-control'), LONG);
  assert.equal(actual.headers.get('cdn-cache-control'), null);
  assert.equal(actual.headers.get('cloudflare-cdn-cache-control'), null);
  noStorage(await serve(current, url + '&v=' + old, { env: updated }));
  noStorage(await serve(current, 'https://globallcloud.com/asset-versions.json', { env: updated }));
});

await check('a missing fingerprint list disables caching for this response and is retried later', async () => {
  const edge = await freshMiddleware();
  let available = false;
  const env = { ASSETS: { fetch: async () => (available ? Response.json({ '/a.js': 'bbbbbbbbbbbbbbbb' }) : new Response('busy', { status: 503 })) } };
  const first = await serve(edge, 'https://globallcloud.com/a.js?v=bbbbbbbbbbbbbbbb', { env });
  assert.equal(first.status, 200);
  noStorage(first);
  available = true;
  const second = await serve(edge, 'https://globallcloud.com/a.js?v=bbbbbbbbbbbbbbbb', { env });
  assert.equal(second.headers.get('cache-control'), LONG);
  const thrown = await freshMiddleware();
  const broken = await serve(thrown, 'https://globallcloud.com/a.js?v=bbbbbbbbbbbbbbbb', { env: { ASSETS: { fetch: async () => { throw new Error('offline'); } } } });
  assert.equal(broken.status, 200);
  noStorage(broken);
  const local = await serve(await freshMiddleware(), 'https://globallcloud.com/a.js?v=bbbbbbbbbbbbbbbb', {});
  noStorage(local);

  const malformed = await freshMiddleware();
  let reads = 0;
  const replies = [null, [], {}, { '/a.js': 'bbbbbbbbbbbbbbbb' }];
  const badList = { ASSETS: { fetch: async () => Response.json(replies[reads++]) } };
  for (let i = 0; i < 3; i++) noStorage(await serve(malformed, 'https://globallcloud.com/a.js?v=bbbbbbbbbbbbbbbb', { env: badList }));
  const recovered = await serve(malformed, 'https://globallcloud.com/a.js?v=bbbbbbbbbbbbbbbb', { env: badList });
  assert.equal(recovered.headers.get('cache-control'), LONG);
  assert.equal(reads, 4);
});

await check('a temporary script failure can recover only the exact deployed bytes, without retrying business actions', async () => {
  const edge=await freshMiddleware();
  const bytes='window.toolLocal=true;', version=fingerprint(bytes), path='/bundles/staff-tools.js';
  const site='https://globallcloud.com', address=site+path+'?v='+version;
  let state='healthy', reads=0, original=0;
  const env={ASSETS:{fetch:async request=>{
    if(typeof request==='string') {
      assert.equal(request,site+'/asset-versions.json');
      return Response.json({[path]:version});
    }
    reads++;
    assert.equal(request.url,site+path);
    assert.equal(request.redirect,'manual');
    assert.equal(request.method,'GET');
    assert.deepEqual([...request.headers],[['accept-encoding','identity']]);
    if(state==='throw')throw Error('unavailable');
    return new Response(state==='stale'?'old bytes':bytes,{status:state==='gateway'?503:200,
      headers:{'content-type':state==='mime'?'text/html':'text/javascript','set-cookie':'ignored=1'}});
  }}};
  const call=(url,method='GET',status=500,headers={})=>edge.onRequest({env,
    request:new Request(url,{method,headers:{cookie:'ignore=1',authorization:'Bearer mock',...headers}}),
    next:async()=>{original++;return new Response('original',{status})}});
  for(const code of [500,502,503,504]) {
    const r=await call(address+(code===503?'&gc_asset_retry=1':''),'GET',code);
    assert.equal(r.status,200);
    assert.equal(await r.text(),bytes);
    assert.equal(r.headers.get('cache-control'),LONG);
    assert.equal(r.headers.get('x-gc-asset-recovered'),'1');
    assert.equal(r.headers.has('set-cookie'),false);
    assert.equal(r.headers.get('content-security-policy'),edge.CONTENT_SECURITY_POLICY);
  }
  assert.equal(reads,4);
  for(const variant of ['throw','stale','mime','gateway']) {
    state=variant;
    const r=await call(address);
    assert.equal(r.status,500); noStorage(r);
    assert.equal(await r.text(),'original');
  }
  state='healthy';
  for(const [url,method,code,headers] of [
    [address,'POST',500],[address,'HEAD',500],[address,'GET',404],[address,'GET',429],
    [site+'/api/status.js?v='+version,'GET',500],[site+'/api/ready','GET',500],
    [address+'&other=1','GET',500],[address+'&v='+version,'GET',500],
    [address+'&gc_asset_retry=2','GET',503],
    [address,'GET',500,{range:'bytes=5-7'}],[site+path+'?v=0000000000000000','GET',500],
    [site+'/staff','GET',500],[site+path,'GET',500]
  ]) {
    const r=await call(url,method,code,headers);
    assert.equal(r.status,code); noStorage(r);
  }
  assert.equal(reads,8,'no fallback for pages, APIs, wrong versions, ranges or writes');
  assert.equal(original,21,'a single original call per request');
});

await check('only version-matched staff cargo scripts can recover a 404 or a later manual retry', async () => {
  const edge = await freshMiddleware();
  const site = 'https://globallcloud.com';
  const paths = ['/gc-staff-cargo-loads-20261211.js', '/gc-cargo-sections-20261213.js'];
  const bytes = 'window.cargoFixture=true;', version = fingerprint(bytes);
  let stale = false, reads = 0;
  const env = { ASSETS: { fetch: async request => {
    if (typeof request === 'string') {
      assert.equal(request, site + '/asset-versions.json');
      return Response.json(Object.fromEntries(paths.map(p => [p,version])));
    }
    reads++;
    assert.ok(paths.some(p => request.url === site + p));
    assert.deepEqual([...request.headers], [['accept-encoding','identity']]);
    return new Response(stale ? 'wrong file' : bytes, {headers:{'content-type':'text/javascript'}});
  }}};
  const get = (path,status=404) => edge.onRequest({ env, request: new Request(site + path),
    next: async () => new Response('missing', { status }) });
  for (const path of paths) {
    for (const [attempt,code] of [[0,404],[1,404],[2,404],[2,503],[12,502]]) {
      const suffix = attempt ? '&gc_asset_retry='+attempt : '';
      const r = await get(path+'?v='+version+suffix,code);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('x-gc-asset-recovered'), '1');
      assert.equal(await r.text(), bytes);
    }
    for (const query of ['', '?v=0000000000000000', '?v=0000000000000000&gc_asset_retry=2',
      '?v='+version+'&other=1', ...['0','-2','02','1.5','2&gc_asset_retry=2','9007199254740992']
        .map(value=>'?v='+version+'&gc_asset_retry='+value)]) {
      const r = await get(path+query);
      assert.equal(r.status, 404);
      assert.equal(await r.text(), 'missing');
    }
  }
  assert.equal(reads,10);
  stale = true;
  const failure = await get(paths[0]+'?v='+version+'&gc_asset_retry=2');
  assert.equal(failure.status,404);
  noStorage(failure);
  assert.equal(await failure.text(),'missing');
});

// The real build, run in a scratch copy so the repository's public/ is untouched.
await check('the real build fingerprints every versioned asset and writes the list the edge reads', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-build-'));
  try {
    for (const entry of fs.readdirSync(ROOT)) {
      if (['public', 'Build', 'node_modules', '.git'].includes(entry)) continue;
      fs.symlinkSync(path.join(ROOT, entry), path.join(work, entry));
    }
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/cloudflare-build.mjs')], { cwd: work, stdio: 'pipe' });
    const out = path.join(work, 'public');
    const versions = JSON.parse(fs.readFileSync(path.join(out, 'asset-versions.json'), 'utf8'));
    assert.ok(Object.keys(versions).length >= 50, 'every versioned asset is listed');
    for (const [asset, version] of Object.entries(versions)) {
      assert.equal(version, fingerprint(fs.readFileSync(path.join(out, asset))), `${asset} is listed with the fingerprint of the published file`);
    }
    const reference = /(["'`(])(\/[A-Za-z0-9_./-]+\.(?:css|js|png|svg|jpe?g|webp|woff2|ico))\?v=([A-Za-z0-9._-]+)/g;
    const sourceStaff = fs.readFileSync(path.join(ROOT, 'staff-os-v5.html'), 'utf8');
    const builtStaff = fs.readFileSync(path.join(out, 'staff-os-v5.html'), 'utf8');
    const paths = (html) => [...html.matchAll(reference)].map((match) => match[2]);
    // A stylesheet bundle (scripts/css-bundles.mjs) stands for the files it lists.
    const bundled = new Map([...builtStaff.matchAll(/href="(\/bundles\/[^"?]+)\?v=[^"]*" data-gc-css-bundle="([^"]+)"/g)].map(([, file, members]) => [file, members.split(' ')]));
    assert.ok(bundled.size > 0, 'the Staff page loads stylesheet bundles');
    const tools=builtStaff.match(/src="(\/bundles\/staff-tools\.js)\?v=[a-f0-9]{16}" defer data-gc-staff-tools="([^"]+)"/);
    assert.ok(tools,'the registry and its consumers travel together');
    const parts=tools[2].split(' ');
    assert.equal(parts.length,8);
    assert.equal(parts[0],'/app/staff-tools.js');
    assert.equal(fs.readFileSync(path.join(out,tools[1]),'utf8'),parts.map(p=>fs.readFileSync(path.join(out,p),'utf8')).join('\n;\n'),
      'all original code, exactly once, in dependency order and with the same versioned imports');
    bundled.set(tools[1],parts);
    // A bundle sits where its first stylesheet was, so a later member can move
    // ahead of a deferred script; such a script runs after every stylesheet anyway.
    // The messages loader stands for the catalogue it splits (scripts/locale-split.mjs);
    // the page loads one of the language files it names.
    const languageFiles = ['/app/messages-staff-ckb.js', '/app/messages-staff-ar.js', '/app/messages-staff-en.js'];
    const stands = (asset) => (asset === '/app/messages-loader.js' ? ['/app/messages-staff.js'] : languageFiles.includes(asset) ? [] : [asset]);
    assert.deepEqual(paths(builtStaff).filter((asset) => languageFiles.includes(asset)), languageFiles, 'the loader names a file per language');
    const builtPaths = paths(builtStaff).flatMap((asset) => bundled.get(asset) || stands(asset));
    const sourcePaths = paths(sourceStaff);
    const css = (list) => list.filter((asset) => asset.endsWith('.css'));
    const other = (list) => list.filter((asset) => !asset.endsWith('.css'));
    assert.deepEqual(css(builtPaths), css(sourcePaths), 'the Staff page loads the same stylesheets in the same order');
    assert.deepEqual(other(builtPaths), other(sourcePaths), 'the Staff page loads the same scripts and images in the same order');
    for (const name of ['staff-os-v5.html', 'index.html', '404.html', 'staff-os-v5-enhancement-loader-20261017.js', 'staff-os-entry-loader-20261124.js', 'app/portal.js']) {
      for (const [, , asset, version] of fs.readFileSync(path.join(out, name), 'utf8').matchAll(reference)) {
        assert.equal(version, versions[asset], `${name} names ${asset} by its fingerprint`);
      }
    }
    assert.equal(versions['/release.json'], undefined);
    assert.equal(versions['/asset-versions.json'], undefined);
    assert.equal(fs.readFileSync(path.join(work, 'Build', 'staff-os-v5.html'), 'utf8'), builtStaff, 'the legacy Build copy matches public');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

console.log(`✓ ${passed} asset version checks passed: a year of cache, never an old file.`);
