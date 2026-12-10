/* Globall Cloud — Cloudflare Pages production build
 * Builds the deployable Pages root into ./public.
 * Keeps Pages Functions at ./public/functions so Cloudflare can execute them.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const out = path.join(root, 'public');

const skippedDirectories = new Set([
  '.git','.github','.devcontainer','.vscode','node_modules','dist','public','scripts','supabase','tests','docs'
]);
const skippedSuffixes = ['.md','.MD','.txt','.patch','.zip','.sql','.dump','.bak','.log','.pem','.key','.crt','.tf','.tfvars'];
const keepFiles = new Set(['package.json']);

function shouldSkipFile(name){
  if (name === 'package-lock.json' || name === 'pnpm-lock.yaml' || name === 'yarn.lock' || name === 'bun.lockb') return true;
  if (name === '.env' || name.startsWith('.env.')) return true;
  // Local secret-scan output (scripts/secret-scan.sh) can quote real findings.
  if (name === 'trufflehog-results.json') return true;
  if (name === 'robots.txt') return false;
  return !keepFiles.has(name) && skippedSuffixes.some(s => name.endsWith(s));
}

function copyEntry(relativePath){
  const source=path.join(root,relativePath);
  const target=path.join(out,relativePath);
  const stat=fs.lstatSync(source);
  const name=path.basename(relativePath);
  // Dotfiles and dot-directories (.gitignore, .secrets.baseline, local virtualenvs
  // such as .venv-secret-scan) are repository tooling, never public site content.
  if(name.startsWith('.') && name !== '.well-known') return;
  if(stat.isDirectory()){
    if(skippedDirectories.has(name)) return;
    fs.mkdirSync(target,{recursive:true});
    for(const child of fs.readdirSync(source)) copyEntry(path.join(relativePath,child));
    return;
  }
  if(shouldSkipFile(name)) return;
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(source,target);
}

fs.rmSync(out,{recursive:true,force:true});
fs.mkdirSync(out,{recursive:true});
for(const entry of fs.readdirSync(root)){
  // functions/ is copied separately below. Build/ is this script's own legacy
  // output (written at the end); copying it back in would nest every previous
  // bundle inside the next one and publish it.
  if(entry==='functions' || entry==='Build') continue;
  if(!skippedDirectories.has(entry)) copyEntry(entry);
}

// Publish the professional tracking experience at the pretty /track route.
// The source track.html is retained for compatibility, but the tracking page
// remains authored once in tracking-integration.html.
fs.copyFileSync(path.join(root,'tracking-integration.html'),path.join(out,'track.html'));

// Cloudflare Pages Functions must remain at the deploy root.
const functionsDir=path.join(root,'functions');
if(fs.existsSync(functionsDir)){
  fs.cpSync(functionsDir,path.join(out,'functions'),{recursive:true});
}

const commit=process.env.CF_PAGES_COMMIT_SHA||process.env.CF_PAGES_GIT_COMMIT_SHA||'unknown';
const branch=process.env.CF_PAGES_BRANCH||'main';
fs.writeFileSync(path.join(out,'release.json'),JSON.stringify({service:'globall-cloud',commit,ref:branch})+'\n','utf8');

// Some legacy Pages preview settings still point at `Build`, while production
// correctly deploys `public`. Keep both output names during the transition so
// a preview cannot fail after a successful bundle build.
const legacyOut = path.join(root,'Build');
fs.rmSync(legacyOut,{recursive:true,force:true});
fs.cpSync(out,legacyOut,{recursive:true});

for(const required of ['index.html','_headers','_redirects','functions/_middleware.js','functions/api/health.js','functions/api/ready.js']){
  if(!fs.existsSync(path.join(out,required))) throw new Error(`Cloudflare build error: missing ${required}`);
}

console.log('Cloudflare Pages: public bundle created with Pages Functions');
