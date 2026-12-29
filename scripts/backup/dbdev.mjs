// Supabase CLI excludes pgtle, including the package from which PostgreSQL
// creates supabase-dbdev. Keep the installed version *inside encrypted
// schema.sql*. No remote installer, no skipped extension and no live access
// from the restore runner. Never put the body or parser errors into a log.
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { sha256Hex } from './lib.mjs'

const declaration = /^CREATE EXTENSION IF NOT EXISTS "supabase-dbdev" WITH SCHEMA "(public|extensions)";[ \t]*\r?$/gm
const anyDeclaration = /^CREATE EXTENSION [^\n]*supabase-dbdev/gim
const header = /^-- Globall Cloud dbdev v(\d+\.\d+\.\d+) sha256 ([a-f0-9]{64})(?: schema (extensions))?\r?$/m
const wrapper = /^SELECT \$_pgtle_i_\$([\s\S]+)\$_pgtle_i_\$$/
const validVersion = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/

export function dbdevMeta(schema) {
  const match = header.exec(schema)
  // Backups written before the move always used public. Keep their exact
  // metadata and SQL, including the old digest, usable without repacking.
  return match ? {version:match[1],sha256:match[2],...(match[3] ? {schema:match[3]} : {})} : null
}

function checkedPackage(value) {
  if (!value || !['public','extensions'].includes(value.schema) ||
      typeof value.version !== 'string' || !validVersion.test(value.version) ||
      typeof value.source !== 'string' || !/^[a-f0-9]+$/.test(value.source) ||
      value.source.length > 1024 * 1024 || value.source.length % 2) {
    throw Error('Missing or invalid supabase-dbdev package metadata')
  }
  const stored = Buffer.from(value.source,'hex')
  const body = wrapper.exec(stored.toString('utf8'))?.[1]
  if (!body?.trim() || !stored.equals(Buffer.from('SELECT $_pgtle_i_$'+body+'$_pgtle_i_$')) ||
      body.includes('$_pgtle_i_$') || body.includes('\0')) {
    throw Error('Unrecognized pg_tle package format')
  }
  return {schema:value.schema,version:value.version,sha256:sha256Hex(stored),hex:Buffer.from(body).toString('hex')}
}

// Only the two literal namespaces are allowed. Other substitutions are
// constrained to digits, dots or lower-case hex.
// Source text is opaque here. pg_tle interprets it only in the restore DB.
function registration({schema,version,sha256,hex}) {
  const marker = schema === 'extensions' ? ' schema extensions' : ''
  return `-- Globall Cloud dbdev v${version} sha256 ${sha256}${marker}
CREATE EXTENSION IF NOT EXISTS "pg_tle";
DO $gc_dbdev$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pgtle.available_extension_versions()
                 WHERE name = 'supabase-dbdev' AND version = '${version}') THEN
    IF EXISTS (SELECT 1 FROM pgtle.available_extensions() WHERE name = 'supabase-dbdev') THEN
      RAISE EXCEPTION 'The target has a different supabase-dbdev package';
    END IF;
    PERFORM pgtle.install_extension('supabase-dbdev','${version}','PostgreSQL package manager',
      pg_catalog.convert_from(pg_catalog.decode('${hex}','hex'),'UTF8'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc AS p
    WHERE p.pronamespace = 'pgtle'::pg_catalog.regnamespace
      AND p.proname = 'supabase-dbdev--${version}.sql' AND p.pronargs = 0
      AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc, 'UTF8')), 'hex') = '${sha256}'
  ) THEN
    RAISE EXCEPTION 'supabase-dbdev package checksum mismatch';
  END IF;
END
$gc_dbdev$;
CREATE EXTENSION IF NOT EXISTS "supabase-dbdev" WITH SCHEMA "${schema}" VERSION '${version}';
DO $gc_verify$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'supabase-dbdev'
                 AND extversion = '${version}' AND extnamespace = '${schema}'::pg_catalog.regnamespace) THEN
    RAISE EXCEPTION 'supabase-dbdev version or schema mismatch';
  END IF;
END
$gc_verify$;
-- End Globall Cloud dbdev`
}

export function bundleDbdev(schema, metadata) {
  const matches = Array.from(schema.matchAll(declaration))
  const count = Array.from(schema.matchAll(anyDeclaration)).length
  if (!metadata.trim() && !count && !dbdevMeta(schema)) return schema
  if (count !== 1 || matches.length !== 1 || !metadata.trim() || dbdevMeta(schema)) throw Error('Expected one matching supabase-dbdev declaration and package')
  let pkg
  try { pkg = JSON.parse(metadata) } catch { throw Error('Invalid supabase-dbdev metadata') }
  const verified = checkedPackage(pkg)
  if (verified.schema !== matches[0][1]) throw Error('The supabase-dbdev schema changed during backup')
  const block = registration(verified)
  return schema.replace(declaration, () => block)
}

// Older verified sets only contain CREATE EXTENSION. Rebuild just the
// registration from a separately verified package of the same known version.
// Never copy the donor's application SQL, modify an archive, or guess a version.
export function supplyLegacyDbdev(schema, donor, version) {
  const meta = dbdevMeta(donor)
  if (!meta || !validVersion.test(version) || meta.version !== version) throw Error('Expected an exact supabase-dbdev version match')
  const start = donor.indexOf('-- Globall Cloud dbdev v')
  const block = donor.slice(start, donor.indexOf('-- End Globall Cloud dbdev',start))
  const hex = /pg_catalog\.decode\('([0-9a-f]+)','hex'\)/.exec(block)?.[1]
  if (!hex || hex.length > 1024*1024 || hex.length % 2) throw Error('Missing supabase-dbdev body')
  const source = Buffer.concat([Buffer.from('SELECT $_pgtle_i_$'),Buffer.from(hex,'hex'),Buffer.from('$_pgtle_i_$')]).toString('hex')
  // A donor supplies package bytes only. The older set chooses its own
  // namespace, even if a newer donor was installed in extensions.
  const pkg = {schema:Array.from(schema.matchAll(declaration))[0]?.[1],version,source}
  if (checkedPackage(pkg).sha256 !== meta.sha256) throw Error('Supplied supabase-dbdev package checksum mismatch')
  return bundleDbdev(schema, JSON.stringify(pkg))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [, , schemaPath, packagePath] = process.argv
    const schema = await readFile(schemaPath,'utf8')
    const packaged = bundleDbdev(schema,await readFile(packagePath,'utf8'))
    if (packaged !== schema) {
      await writeFile(schemaPath, packaged,{mode:0o600})
      console.log('Stored the installed supabase-dbdev package in the schema dump')
    }
  } catch {
    console.error('Unable to capture the exact supabase-dbdev package. Check the extension version, namespace and pg_tle installation.')
    process.exitCode = 1
  }
}
