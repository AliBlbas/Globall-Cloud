// In-memory stand-in for a Cloudflare R2 bucket, for tests and the backup
// self-test workflow. It checks every request's AWS SigV4 signature and
// payload hash, honours `If-None-Match: *` and `x-amz-checksum-sha256`, pages
// ListObjectsV2 results, and behaves like a bucket with a lock rule: an
// existing object can be neither overwritten nor deleted.
//
// Run standalone: node tests/support/fake-s3.mjs --port 9000 --bucket b \
//   --access-key AK --secret-key SK

import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { signRequest } from '../../scripts/backup/s3.mjs'

function xml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function errorXml(code, message) {
  return `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${xml(message)}</Message></Error>`
}

function parseAmzDate(value) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(String(value || ''))
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null
}

export function startFakeS3({ port = 0, host = '127.0.0.1', bucket, accessKeyId, secretAccessKey, region = 'auto', pageSize = 1000, lock = true } = {}) {
  const objects = new Map()
  const requests = []
  let failures = []
  const damageOnPut = new Set()

  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const url = new URL(req.url, `http://${req.headers.host}`)
    requests.push({ method: req.method, path: url.pathname })
    const send = (status, payload = '', headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/xml', ...headers })
      res.end(req.method === 'HEAD' ? undefined : payload)
    }

    if (failures.length) {
      const status = failures.shift()
      return send(status, errorXml('InternalError', 'injected failure'))
    }

    // ---- authentication: recompute the SigV4 signature from what arrived
    const auth = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(req.headers.authorization || '')
    if (!auth || auth[1] !== accessKeyId) return send(403, errorXml('InvalidAccessKeyId', 'unknown access key'))
    const payloadHash = createHash('sha256').update(body).digest('hex')
    if (req.headers['x-amz-content-sha256'] !== payloadHash) return send(400, errorXml('XAmzContentSHA256Mismatch', 'payload hash mismatch'))
    const date = parseAmzDate(req.headers['x-amz-date'])
    if (!date) return send(403, errorXml('AccessDenied', 'missing x-amz-date'))
    const signedNames = auth[4].split(';')
    if (!signedNames.includes('host') || !signedNames.includes('x-amz-date') || !signedNames.includes('x-amz-content-sha256')) return send(403, errorXml('AccessDenied', 'required headers not signed'))
    const headers = {}
    for (const name of signedNames) if (name !== 'host') headers[name] = req.headers[name] ?? ''
    const query = Object.fromEntries(url.searchParams)
    const expected = signRequest({ method: req.method, host: req.headers.host, path: url.pathname, query, headers, payloadHash, accessKeyId, secretAccessKey, region, date }).signature
    if (expected !== auth[5]) return send(403, errorXml('SignatureDoesNotMatch', 'signature mismatch'))

    // ---- routing: /<bucket>[/<key>]
    const parts = url.pathname.split('/').slice(1)
    if (decodeURIComponent(parts[0] || '') !== bucket) return send(404, errorXml('NoSuchBucket', 'no such bucket'))
    const key = parts.slice(1).map(decodeURIComponent).join('/')

    if (!key && req.method === 'GET' && query['list-type'] === '2') {
      const prefix = query.prefix || ''
      const all = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort()
      let start = 0
      if (query['continuation-token']) start = Number(Buffer.from(query['continuation-token'], 'base64url').toString())
      else if (query['start-after']) start = all.findIndex((k) => k > query['start-after'])
      if (start < 0) start = all.length
      const limit = Math.min(Number(query['max-keys'] || 1000), pageSize)
      const page = all.slice(start, start + limit)
      const truncated = start + limit < all.length
      const contents = page.map((k) => {
        const o = objects.get(k)
        return `<Contents><Key>${xml(k)}</Key><LastModified>${o.lastModified.toISOString()}</LastModified><ETag>"${o.etag}"</ETag><Size>${o.body.length}</Size><StorageClass>STANDARD</StorageClass></Contents>`
      }).join('')
      const next = truncated ? `<NextContinuationToken>${Buffer.from(String(start + limit)).toString('base64url')}</NextContinuationToken>` : ''
      return send(200, `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>${xml(bucket)}</Name><Prefix>${xml(prefix)}</Prefix><KeyCount>${page.length}</KeyCount><MaxKeys>${limit}</MaxKeys><IsTruncated>${truncated}</IsTruncated>${contents}${next}</ListBucketResult>`)
    }
    if (!key) return send(400, errorXml('InvalidRequest', 'unsupported bucket operation'))

    const existing = objects.get(key)
    if (req.method === 'PUT') {
      const checksum = req.headers['x-amz-checksum-sha256']
      if (checksum && checksum !== createHash('sha256').update(body).digest('base64')) return send(400, errorXml('BadDigest', 'checksum mismatch'))
      // Like R2: the lock rule is checked before If-None-Match.
      if (existing && lock) return send(409, errorXml('ObjectLockedByBucketPolicy', 'object is locked'))
      if (existing && req.headers['if-none-match'] === '*') return send(412, errorXml('PreconditionFailed', 'object exists'))
      const meta = {}
      for (const [k, v] of Object.entries(req.headers)) if (k.startsWith('x-amz-meta-')) meta[k.slice(11)] = v
      const etag = createHash('md5').update(body).digest('hex')
      objects.set(key, { body, etag, contentType: req.headers['content-type'] || 'application/octet-stream', lastModified: new Date(), meta })
      if (damageOnPut.delete(key) && body.length) body[body.length-1] ^= 0xff
      return send(200, '', { etag: `"${etag}"` })
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (!existing) return send(404, errorXml('NoSuchKey', 'not found'))
      res.writeHead(200, { 'content-type': existing.contentType, 'content-length': existing.body.length, etag: `"${existing.etag}"`, 'last-modified': existing.lastModified.toUTCString() })
      return res.end(req.method === 'HEAD' ? undefined : existing.body)
    }
    if (req.method === 'DELETE') {
      if (existing && lock) return send(409, errorXml('ObjectLockedByBucketPolicy', 'object is locked'))
      objects.delete(key)
      return send(204)
    }
    return send(405, errorXml('MethodNotAllowed', 'method not allowed'))
  })

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const address = server.address()
      resolve({
        url: `http://${host}:${address.port}`,
        objects,
        requests,
        corruptNextPut: key => damageOnPut.add(key),
        failNext: (count, status = 503) => { failures = failures.concat(Array(count).fill(status)) },
        // Tests use this to simulate silent corruption inside the bucket.
        corrupt: (k) => { const o = objects.get(k); o.body = Buffer.concat([o.body.subarray(0, -1), Buffer.from([o.body.at(-1) ^ 0xff])]) },
        close: () => new Promise((r) => server.close(r)),
      })
    })
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []))
  const fake = await startFakeS3({
    port: Number(args.port || 9000),
    bucket: args.bucket || 'globall-cloud-backups',
    accessKeyId: args['access-key'] || process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: args['secret-key'] || process.env.R2_SECRET_ACCESS_KEY,
    pageSize: Number(args['page-size'] || 1000),
  })
  console.log(`fake R2 listening on ${fake.url} (session ${randomBytes(3).toString('hex')})`)
  process.on('SIGTERM', async () => {
    const methods = fake.requests.reduce((m, r) => ({ ...m, [r.method]: (m[r.method] || 0) + 1 }), {})
    console.log(`fake R2 stopping: ${fake.objects.size} objects; requests ${JSON.stringify(methods)}`)
    await fake.close()
    process.exit(0)
  })
}
