// Supabase Storage REST client used by the backup and restore commands.
// Same endpoints supabase-js uses: /bucket, /object/list/{bucket},
// /object/{bucket}/{path}.

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504])

export function encodeObjectPath(bucket, path) {
  return [bucket, ...String(path).split('/')].map((part) => encodeURIComponent(part)).join('/')
}

export function createStorageClient({ url, key, fetchImpl = globalThis.fetch, attempts = 4, retryDelayMs = 400 }) {
  if (!url || !key) throw new Error('Supabase URL and service key are required for Storage access')
  const base = `${String(url).replace(/\/+$/, '')}/storage/v1`
  // New-style secret keys (sb_secret_...) are not JWTs and go only in apikey.
  const auth = /^eyJ/.test(key) ? { apikey: key, authorization: `Bearer ${key}` } : { apikey: key }

  async function call(method, path, { body, headers = {}, ok = [200] } = {}) {
    let lastError
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const res = await fetchImpl(`${base}${path}`, { method, redirect: 'error', headers: { ...auth, ...headers }, body })
        if (ok.includes(res.status)) return res
        const text = await res.text().catch(() => '')
        // A Storage error may repeat the complete object path or user metadata.
        // Only a fixed classification may be included in a public job log.
        const duplicate = res.status === 400 && /already exists|duplicate/i.test(text)
        const error = new Error(`Storage ${method} ${path.startsWith('/bucket') ? 'bucket' : 'object'} failed: ${res.status}${duplicate ? ' duplicate' : ''}`)
        error.status = res.status
        if (!RETRYABLE.has(res.status)) throw error
        lastError = error
      } catch (error) {
        if (error.status && !RETRYABLE.has(error.status)) throw error
        lastError = error
      }
      if (attempt < attempts) await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** (attempt - 1)))
    }
    throw lastError
  }

  async function listPage(bucket, prefix, offset, limit) {
    const res = await call('POST', `/object/list/${encodeURIComponent(bucket)}`, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prefix, limit, offset, sortBy: { column: 'name', order: 'asc' } }),
    })
    return res.json()
  }

  return {
    async listBuckets() {
      const res = await call('GET', '/bucket')
      const rows = await res.json()
      if (!Array.isArray(rows) || rows.some(b => typeof b?.public !== 'boolean')) throw new Error('Storage did not confirm bucket visibility')
      return rows.map((b) => ({ id: b.id, name: b.name, public: b.public, file_size_limit: b.file_size_limit ?? null, allowed_mime_types: b.allowed_mime_types ?? null }))
    },

    // Every file in a bucket, walking folders. Folders come back with id null.
    async listAll(bucket, { pageSize = 100 } = {}) {
      const files = []
      const queue = ['']
      while (queue.length) {
        const prefix = queue.shift()
        for (let offset = 0; ; offset += pageSize) {
          const page = await listPage(bucket, prefix, offset, pageSize)
          for (const item of page) {
            const path = prefix ? `${prefix}/${item.name}` : item.name
            if (item.id === null || item.id === undefined) { queue.push(path); continue }
            const meta = item.metadata || {}
            files.push({
              path,
              size: Number.isFinite(Number(meta.size)) ? Number(meta.size) : null,
              etag: meta.eTag || null,
              content_type: meta.mimetype || 'application/octet-stream',
              cache_control: meta.cacheControl || null,
              updated_at: item.updated_at || null,
            })
          }
          if (page.length < pageSize) break
        }
      }
      return files
    },

    async download(bucket, path) {
      const res = await call('GET', `/object/${encodeObjectPath(bucket, path)}`)
      return Buffer.from(await res.arrayBuffer())
    },

    // true when the file is there, false when Storage says it is not.
    // Anything else (an outage, a wrong key, an unexpected answer) throws, so
    // "could not check" is never taken for "missing".
    //
    // serverErrorMeansMissing: right after restore-db the target has a row
    // for every file but none of the bytes, and Supabase's file backend
    // answers 500 for such a row. Only a caller that knows this is the case
    // passes the flag; a 500 is then "missing" and is not retried.
    async exists(bucket, path, { serverErrorMeansMissing = false } = {}) {
      const ok = [200, 206, 400, 404, 416, ...(serverErrorMeansMissing ? [500] : [])]
      const res = await call('GET', `/object/${encodeObjectPath(bucket, path)}`, { headers: { range: 'bytes=0-0' }, ok })
      if (res.status === 200 || res.status === 206) { await res.arrayBuffer().catch(() => {}); return true }
      if (res.status === 500) { await res.arrayBuffer().catch(() => {}); return false }
      const text = await res.text().catch(() => '')
      let info = {}
      try { info = JSON.parse(text) || {} } catch {}
      // Storage often answers 400 and puts the real status in the body.
      const code = String(info.statusCode || res.status)
      if (code === '404') return false
      // An empty file has no first byte to send: 416 means it is there.
      if (code === '416') return true
      const error = new Error(`Storage GET object failed: ${res.status}`)
      error.status = res.status
      throw error
    },

    async upload(bucket, path, body, { contentType, cacheControl, upsert = false } = {}) {
      const headers = { 'content-type': contentType || 'application/octet-stream', 'x-upsert': upsert ? 'true' : 'false' }
      if (cacheControl) headers['cache-control'] = cacheControl
      await call('POST', `/object/${encodeObjectPath(bucket, path)}`, { body, headers })
    },

    // A restored bucket starts private, including backups made while a
    // legacy client still used public photo links.
    async createBucket({ id, file_size_limit, allowed_mime_types }) {
      const res = await call('POST', '/bucket', {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, name: id, public: false, file_size_limit, allowed_mime_types }),
        ok: [200, 400, 409],
      })
      const text = await res.text()
      if (res.status !== 200 && !/already exists|Duplicate/i.test(text)) throw new Error(`could not create restore bucket (HTTP ${res.status})`)
    },

    async makeDrillBucketPrivate({ id, file_size_limit, allowed_mime_types }) {
      if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url)) throw new Error('Bucket changes require a local drill')
      const res = await call('PUT', `/bucket/${encodeURIComponent(id)}`, {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, name: id, public: false, file_size_limit, allowed_mime_types }),
      })
      await res.text()
    },
  }
}
