// In-memory stand-in for the Supabase Storage REST API (the endpoints
// scripts/backup/storage.mjs uses), for tests.

import { createHash } from 'node:crypto'
import { createServer } from 'node:http'

export function startFakeStorage({ key, buckets = [], files = [] } = {}) {
  const bucketMap = new Map(buckets.map((b) => [b.id, { public: false, ...b }]))
  const store = new Map()
  // Faults a test can switch on:
  // - failGets: paths whose GET answers 503 (an outage);
  // - rowsOnly: paths with a database row but no file, as right after
  //   restore-db. Hosted Supabase (S3 backend) answers "not found" for them;
  //   the local file backend answers 500 (rowOnlyAnswer = 500).
  const faults = { corruptReadBack: new Set(), failGets: new Set(), rowsOnly: new Set(), rowOnlyAnswer: 'not_found' }
  const gets = new Map()
  const put = (bucket, path, body, contentType = 'application/octet-stream') => {
    const data = Buffer.isBuffer(body) ? body : Buffer.from(body)
    store.set(`${bucket}/${path}`, { bucket, path, body: data, contentType, etag: `"${createHash('md5').update(data).digest('hex')}"`, updated_at: new Date().toISOString() })
  }
  for (const f of files) put(f.bucket, f.path, f.body, f.contentType)

  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const json = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    if (req.headers.apikey !== key) return json(401, { error: 'Unauthorized', message: 'invalid key' })
    const url = new URL(req.url, 'http://x')
    const path = url.pathname.replace(/^\/storage\/v1/, '')

    if (path === '/bucket' && req.method === 'GET') return json(200, [...bucketMap.values()].map((b) => ({ ...b, name: b.id })))
    if (path.startsWith('/bucket/') && req.method === 'PUT') {
      const id = decodeURIComponent(path.slice(8))
      const b = JSON.parse(body.toString())
      if (b.id !== id || !bucketMap.has(id) || b.public !== false) return json(400, {})
      if (!faults.leavePublic) bucketMap.set(id, { ...bucketMap.get(id), ...b })
      return json(200, { name:id })
    }
    if (path === '/bucket' && req.method === 'POST') {
      const b = JSON.parse(body.toString())
      if (bucketMap.has(b.id)) return json(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })
      bucketMap.set(b.id, { id: b.id, public: Boolean(b.public || faults.leavePublic) })
      return json(200, { name: b.id })
    }
    let m = /^\/object\/list\/([^/]+)$/.exec(path)
    if (m && req.method === 'POST') {
      const bucket = decodeURIComponent(m[1])
      const { prefix = '', limit = 100, offset = 0 } = JSON.parse(body.toString())
      const base = prefix ? `${prefix}/` : ''
      const entries = new Map()
      for (const f of store.values()) {
        if (f.bucket !== bucket || !f.path.startsWith(base)) continue
        const rest = f.path.slice(base.length)
        const slash = rest.indexOf('/')
        if (slash >= 0) entries.set(rest.slice(0, slash), { name: rest.slice(0, slash), id: null, metadata: null })
        else entries.set(rest, { name: rest, id: f.etag, updated_at: f.updated_at, metadata: { size: f.body.length, eTag: f.etag, mimetype: f.contentType, cacheControl: 'max-age=3600' } })
      }
      const sorted = [...entries.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
      return json(200, sorted.slice(offset, offset + limit))
    }
    m = /^\/object\/([^/]+)\/(.+)$/.exec(path)
    if (m) {
      const bucket = decodeURIComponent(m[1])
      const objectPath = m[2].split('/').map(decodeURIComponent).join('/')
      const id = `${bucket}/${objectPath}`
      if (req.method === 'GET') {
        gets.set(id, (gets.get(id) || 0) + 1)
        if (faults.failGets.has(id)) return json(503, { statusCode: '503', error: 'Service Unavailable', message: 'try again later' })
        if (faults.rowsOnly.has(id)) {
          return faults.rowOnlyAnswer === 500
            ? json(500, { statusCode: '500', error: 'Internal', message: 'Internal Server Error' })
            : json(400, { statusCode: '404', error: 'Not found', message: 'The resource was not found' })
        }
        const f = store.get(id)
        if (!f) return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
        if (req.headers.range === 'bytes=0-0') { res.writeHead(206, { 'content-type': f.contentType }); return res.end(f.body.subarray(0, 1)) }
        res.writeHead(200, { 'content-type': f.contentType, etag: f.etag })
        return res.end(faults.corruptReadBack.has(id) ? Buffer.from('SIMULATED BAD COPY') : f.body)
      }
      if (req.method === 'POST') {
        if (!bucketMap.has(bucket)) return json(400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' })
        if ((store.has(id) || faults.rowsOnly.has(id)) && req.headers['x-upsert'] !== 'true') return json(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })
        faults.rowsOnly.delete(id)
        put(bucket, objectPath, body, req.headers['content-type'])
        return json(200, { Key: id })
      }
    }
    return json(404, { error: 'not found' })
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        store,
        faults,
        gets,
        buckets: bucketMap,
        put,
        close: () => new Promise((r) => server.close(r)),
      })
    })
  })
}
