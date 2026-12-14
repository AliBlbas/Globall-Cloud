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
        const res = await fetchImpl(`${base}${path}`, { method, headers: { ...auth, ...headers }, body })
        if (ok.includes(res.status)) return res
        const text = await res.text().catch(() => '')
        let reason = `HTTP ${res.status}`
        try { const j = JSON.parse(text); reason = j.error || j.message || reason } catch {}
        const error = new Error(`Storage ${method} ${path.split('/').slice(0, 3).join('/')} failed: ${res.status} ${String(reason).slice(0, 80)}`)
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
      return rows.map((b) => ({ id: b.id, name: b.name, public: Boolean(b.public), file_size_limit: b.file_size_limit ?? null, allowed_mime_types: b.allowed_mime_types ?? null }))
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

    async exists(bucket, path) {
      const res = await call('GET', `/object/${encodeObjectPath(bucket, path)}`, { headers: { range: 'bytes=0-0' }, ok: [200, 206, 400, 404] })
      await res.arrayBuffer().catch(() => {})
      return res.status === 200 || res.status === 206
    },

    async upload(bucket, path, body, { contentType, cacheControl, upsert = false } = {}) {
      const headers = { 'content-type': contentType || 'application/octet-stream', 'x-upsert': upsert ? 'true' : 'false' }
      if (cacheControl) headers['cache-control'] = cacheControl
      await call('POST', `/object/${encodeObjectPath(bucket, path)}`, { body, headers })
    },

    async createBucket({ id, public: isPublic, file_size_limit, allowed_mime_types }) {
      const res = await call('POST', '/bucket', {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, name: id, public: isPublic, file_size_limit, allowed_mime_types }),
        ok: [200, 400, 409],
      })
      const text = await res.text()
      if (res.status !== 200 && !/already exists|Duplicate/i.test(text)) throw new Error(`could not create bucket ${id}: ${res.status}`)
    },
  }
}
