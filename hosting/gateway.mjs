// A native devnet runs separately. Only the configured shop can store guest
// snapshots. The public site never forwards ambient account cookies to it.
const noCache = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const json = (data, status = 200) => Response.json(data, { status, headers: noCache })
const missing = () => json({ error: 'Unavailable.' }, 404)
const tag = async (value) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
async function authorized(req, env) {
  if (!env.STORE_KEY || env.STORE_KEY.length < 40) return false
  const a = await tag(req.headers.get('Authorization') || ''),
    b = await tag('Bearer ' + env.STORE_KEY)
  return a.reduce((v, x, i) => v | (x ^ b[i]), 0) === 0
}
async function snapshot(req, env, path) {
  if (!env.BUCKET || !(await authorized(req, env))) return missing()
  if (path === '/vault/ready') {
    await env.BUCKET.head('ledger/readiness')
    return json({ ready: true })
  }
  if (!/^\/vault\/[0-9a-f]{64}$/.test(path)) return missing()
  const key = 'ledger/' + path.slice(7)
  if (req.method === 'GET') {
    const item = await env.BUCKET.get(key)
    if (!item) return json({ empty: true }, 404)
    return new Response(item.body, {
      headers: { ...noCache, 'Content-Type': 'application/octet-stream', 'ETag': item.httpEtag },
    })
  }
  if (req.method !== 'PUT') return missing()
  const expected = req.headers.get('If-Match')
  if (!expected && req.headers.get('If-None-Match') !== '*')
    return json({ error: 'Version required' }, 428)
  const n = Number(req.headers.get('Content-Length') || 0)
  if (!Number.isInteger(n) || n < 1 || n > 1572864) return json({ error: 'Size' }, 413)
  const body = await req.arrayBuffer()
  if (body.byteLength !== n) return json({ error: 'Size' }, 400)
  const result = await env.BUCKET.put(key, body, {
    onlyIf: expected ? { etagMatches: expected.replace(/^"|"$/g, '') } : { etagDoesNotMatch: '*' },
  })
  if (!result) return json({ error: 'Version changed' }, 412)
  return new Response(null, { status: 204, headers: { ...noCache, ETag: result.httpEtag } })
}
function staticFile(req, path) {
  const f = files[path === '/' ? '/index.html' : path]
  if (!Array.isArray(f) || !['GET', 'HEAD'].includes(req.method)) return missing()
  const [kind, value, hash] = f
  const headers = {
    'Content-Type': kind,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=1800' : 'no-cache',
    ETag: '"' + hash + '"',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  }
  if (req.headers.get('If-None-Match') === headers.ETag)
    return new Response(null, { status: 304, headers })
  const buffer = Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
  let status = 200,
    body = buffer
  if (kind === 'video/mp4') {
    headers['Accept-Ranges'] = 'bytes'
    const range = /^bytes=(\d{1,10})-(\d{0,10})$/.exec(req.headers.get('Range') || '')
    if (range) {
      const a = Number(range[1]),
        b = range[2] ? Math.min(buffer.length - 1, Number(range[2])) : buffer.length - 1
      if (a > b)
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': 'bytes */' + buffer.length },
        })
      status = 206
      body = buffer.subarray(a, b + 1)
      headers['Content-Range'] = `bytes ${a}-${b}/${buffer.length}`
    }
  }
  headers['Content-Length'] = String(body.length)
  return new Response(req.method === 'HEAD' ? null : body, { status, headers })
}
async function shop(req, env, u) {
  const path = u.pathname
  const read = req.method === 'GET',
    config = read && path === '/api/config'
  if (
    read
      ? !/^\/api\/(?:config|workspace|print\/[0-9a-f]{32})$/.test(path)
      : req.method !== 'POST' || !/^\/api\/(?:action|sale|redeliver)$/.test(path)
  )
    return missing()
  if (
    !read &&
    (req.headers.get('Origin') !== u.origin ||
      !req.headers.get('Content-Type')?.startsWith('application/json'))
  )
    return json({ error: 'Open checkout directly.' }, 403)
  const backend = env.SHOP_ORIGIN || ''
  if (!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(backend) || !env.SHOP_KEY) {
    if (config)
      return json({ ledger: false, lab: 'offline', network: 'Fibd', reader: false, cloud: true })
    return json({ error: 'Live checkout is offline. Please try later.' }, 503)
  }
  const headers = new Headers({ 'X-Shop-Key': env.SHOP_KEY, 'X-Shop-Site': u.host })
  const cookie = req.headers
    .get('Cookie')
    ?.match(/(?:^|;\s*)(__Host-paidonce=[0-9a-f]{32}\.[0-9a-f]{64})(?:;|$)/)
  if (cookie) headers.set('Cookie', cookie[1])
  const token = req.headers.get('X-PaidOnce')
  if (token && /^[a-f0-9]{64}$/.test(token)) headers.set('X-PaidOnce', token)
  let body
  if (!read) {
    const length = Number(req.headers.get('Content-Length') || 0)
    if (length > 8192) return json({ error: 'Invalid request.' }, 413)
    body = await req.arrayBuffer()
    if (!body.byteLength || body.byteLength > 8192) return json({ error: 'Invalid request.' }, 413)
    headers.set('Origin', u.origin)
    headers.set('Content-Type', 'application/json')
  }
  try {
    const result = await fetch(backend + path, {
      method: req.method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(config ? 10000 : 55000),
    })
    if ((result.status >= 300 && result.status < 400) || result.status >= 500) throw Error()
    const out = new Headers(noCache)
    for (const h of ['Content-Type', 'Content-Disposition', 'Content-Security-Policy']) {
      if (result.headers.has(h)) out.set(h, result.headers.get(h))
    }
    if (config) {
      if (!result.ok) throw Error()
      const data = await result.json()
      if (data.network !== 'Fibd' || data.hosted !== true || data.reader !== false) throw Error()
      const guest = result.headers.get('Set-Cookie') || ''
      if (guest.startsWith('__Host-paidonce=')) out.set('Set-Cookie', guest)
      return Response.json({ ...data, cloud: true }, { headers: out })
    }
    return new Response(result.body, { status: result.status, headers: out })
  } catch {
    if (config)
      return json({ lab: 'starting', cloud: true, ledger: false, network: 'Fibd', reader: false })
    return json(
      { error: 'Shop is waking up. Reload to check recent orders before paying again.' },
      503,
    )
  }
}
export default {
  async fetch(request, env) {
    const u = new URL(request.url)
    try {
      if (u.pathname === '/healthz' && request.method === 'GET') {
        const origin = env.SHOP_ORIGIN || ''
        if (!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin))
          return json({ status: 'offline' })
        const r = await fetch(origin + '/healthz', {
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
        })
        const result = r.ok ? await r.json() : {}
        return json({
          status: ['starting', 'ready', 'offline'].includes(result.status)
            ? result.status
            : 'starting',
        })
      }
      if (u.pathname.startsWith('/vault/')) return await snapshot(request, env, u.pathname)
      if (u.pathname.startsWith('/api/')) return await shop(request, env, u)
      return staticFile(request, u.pathname)
    } catch {
      return json({ error: 'Service temporarily unavailable.' }, 503)
    }
  },
}
