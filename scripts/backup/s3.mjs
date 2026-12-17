// Minimal S3 client for Cloudflare R2 (AWS Signature Version 4, path-style URLs).
//
// Deliberately small and dependency-free so the backup job runs on a bare
// GitHub runner. It has no delete method on purpose: backups are write-once,
// and old copies leave only through the bucket's own lifecycle rules.

import { createHash, createHmac } from 'node:crypto'

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

export function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

function hmac(key, data) {
  return createHmac('sha256', key).update(data).digest()
}

// RFC 3986 encoding as S3 expects: everything except A-Z a-z 0-9 - _ . ~
export function uriEncode(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}

export function encodeKeyPath(key) {
  return String(key).split('/').map(uriEncode).join('/')
}

export function amzDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

// Produce the SigV4 Authorization header for one request.
// `headers` keys are case-insensitive; every header passed here is signed.
export function signRequest({ method, host, path, query = {}, headers = {}, payloadHash, accessKeyId, secretAccessKey, region, service = 's3', date }) {
  const stamp = amzDate(date)
  const day = stamp.slice(0, 8)
  const allHeaders = { ...lowerKeys(headers), host }
  const names = Object.keys(allHeaders).sort()
  const canonicalHeaders = names.map((n) => `${n}:${String(allHeaders[n]).trim().replace(/\s+/g, ' ')}\n`).join('')
  const signedHeaders = names.join(';')
  const canonicalQuery = Object.keys(query).sort().map((k) => `${uriEncode(k)}=${uriEncode(query[k] ?? '')}`).join('&')
  const canonicalRequest = [method, path, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const scope = `${day}/${region}/${service}/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256Hex(canonicalRequest)].join('\n')
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), service), 'aws4_request')
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex')
  return {
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    signature,
    canonicalRequest,
  }
}

function lowerKeys(obj) {
  const out = {}
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null) out[k.toLowerCase()] = v
  return out
}

function xmlValues(xml, tag) {
  const out = []
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g')
  let m
  while ((m = re.exec(xml))) out.push(decodeXml(m[1]))
  return out
}

function decodeXml(text) {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&')
}

// Only known provider codes reach public workflow logs.
function serviceCode(xml,status) {
  const value = xmlValues(xml,'Code')[0]
  return ['AccessDenied','NoSuchBucket','NoSuchKey','InvalidAccessKeyId','MalformedXML','OperationAborted',
    'ObjectLockedByBucketPolicy','RequestTimeTooSkewed','SignatureDoesNotMatch','SlowDown','InternalError',
    'InvalidArgument','InvalidRequest','EntityTooLarge','BadDigest','PreconditionFailed'].includes(value)
    ? value : `HTTP${status}`
}

export class S3Error extends Error {
  constructor(message, status, code) {
    super(message)
    this.status = status
    this.code = code
  }
}

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504])

export function createS3Client({ endpoint, bucket, accessKeyId, secretAccessKey, region = 'auto', fetchImpl = globalThis.fetch, now = () => new Date(), attempts = 4, retryDelayMs = 400 }) {
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) throw new Error('R2 endpoint, bucket and credentials are required')
  const base = new URL(endpoint)
  const host = base.host
  const prefixPath = base.pathname.replace(/\/+$/, '')

  async function send(method, key, { query = {}, headers = {}, body, okStatuses = [200] } = {}) {
    const path = `${prefixPath}/${uriEncode(bucket)}${key ? '/' + encodeKeyPath(key) : ''}`
    const payload = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(body)
    const payloadHash = payload ? sha256Hex(payload) : EMPTY_SHA256
    let lastError
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const date = now()
      const signed = { 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate(date), ...lowerKeys(headers) }
      const { authorization } = signRequest({ method, host, path, query, headers: signed, payloadHash, accessKeyId, secretAccessKey, region, date })
      const qs = Object.keys(query).sort().map((k) => `${uriEncode(k)}=${uriEncode(query[k] ?? '')}`).join('&')
      const url = `${base.protocol}//${host}${path}${qs ? '?' + qs : ''}`
      try {
        const res = await fetchImpl(url, { method, redirect: 'error', headers: { ...signed, authorization }, body: payload })
        if (okStatuses.includes(res.status)) return res
        const text = method === 'HEAD' ? '' : await res.text().catch(() => '')
        const code = serviceCode(text,res.status)
        const err = new S3Error(`R2 ${method} ${key || '/'} failed: ${res.status} ${code}`, res.status, code)
        if (!RETRYABLE.has(res.status)) throw err
        lastError = err
      } catch (error) {
        if (error instanceof S3Error && !RETRYABLE.has(error.status)) throw error
        lastError = error
      }
      if (attempt < attempts) await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** (attempt - 1)))
    }
    throw lastError
  }

  return {
    bucket,
    async put(key, body, { contentType = 'application/octet-stream', ifNoneMatch = false, metadata = {} } = {}) {
      const payload = Buffer.isBuffer(body) ? body : Buffer.from(body)
      const headers = {
        'content-type': contentType,
        // R2 checks this against the bytes it receives and refuses a mismatch.
        'x-amz-checksum-sha256': createHash('sha256').update(payload).digest('base64'),
      }
      for (const [k, v] of Object.entries(metadata)) headers[`x-amz-meta-${k.toLowerCase()}`] = String(v)
      if (ifNoneMatch) headers['if-none-match'] = '*'
      // R2 checks bucket lock rules before If-None-Match, so a key that exists
      // and is locked answers 409 ObjectLockedByBucketPolicy, not 412. A lock
      // never blocks a new key, so both answers mean "already there".
      const res = await send('PUT', key, { headers, body: payload, okStatuses: ifNoneMatch ? [200, 409, 412] : [200] })
      if (res.status === 409) {
        const code = serviceCode(await res.text().catch(() => ''),409)
        if (code !== 'ObjectLockedByBucketPolicy') throw new S3Error(`R2 PUT ${key} failed: 409 ${code}`, 409, code)
        return { created: false, etag: null, locked: true }
      }
      await res.arrayBuffer().catch(() => {})
      return { created: res.status === 200, etag: res.headers.get('etag') }
    },
    async get(key) {
      const res = await send('GET', key, { okStatuses: [200, 404] })
      if (res.status === 404) { await res.arrayBuffer().catch(() => {}); return null }
      return Buffer.from(await res.arrayBuffer())
    },
    async head(key) {
      const res = await send('HEAD', key, { okStatuses: [200, 404] })
      if (res.status === 404) return null
      return { size: Number(res.headers.get('content-length') || 0), etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified') }
    },
    async list(prefix, { startAfter } = {}) {
      const items = []
      let token
      do {
        const query = { 'list-type': '2', prefix, 'max-keys': '1000' }
        if (token) query['continuation-token'] = token
        else if (startAfter) query['start-after'] = startAfter
        const res = await send('GET', '', { query })
        const xml = await res.text()
        const contents = xml.match(/<Contents>[\s\S]*?<\/Contents>/g) || []
        for (const block of contents) {
          items.push({ key: xmlValues(block, 'Key')[0], size: Number(xmlValues(block, 'Size')[0] || 0), lastModified: xmlValues(block, 'LastModified')[0] })
        }
        token = xmlValues(xml, 'IsTruncated')[0] === 'true' ? xmlValues(xml, 'NextContinuationToken')[0] : undefined
      } while (token)
      return items
    },
  }
}
