import { test } from 'node:test'
import assert from 'node:assert/strict'
import checkFiber, { config } from '../netlify/functions/check-fiber.mjs'

const production = { site: { name: 'paidonce-fiber' } }

test('one read-only check every ten minutes without visitor credentials', async (t) => {
  assert.deepEqual(config, { schedule: '*/10 * * * *' })
  const request = new Request('https://example.com/', { headers: { Cookie: 'private' } })
  const outbound = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://paidonce-fiber.onrender.com/healthz')
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.body, undefined)
    assert.equal(options.cache, 'no-store')
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(options.redirect, 'error')
    assert.deepEqual([...new Headers(options.headers).keys()], ['accept', 'user-agent'])
    return Response.json({ status: 'ready' })
  })
  await checkFiber(request, production)
  assert.equal(outbound.mock.callCount(), 1)
})

test('other sites do not poll this service', async (t) => {
  const outbound = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'))
  await checkFiber(null, { site: { name: 'another-site' } })
  assert.equal(outbound.mock.callCount(), 0)
})

test('startup, offline channels and invalid replies have distinct outcomes', async (t) => {
  const responses = [
    Response.json({ status: 'starting' }),
    Response.json({ status: 'offline' }),
    new Response('Unavailable', { status: 503 }),
    new Response('<html></html>'),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  await checkFiber(null, production)
  await assert.rejects(checkFiber(null, production), /active Fiber channel/)
  await assert.rejects(checkFiber(null, production), /HTTP 503/)
  await assert.rejects(checkFiber(null, production), SyntaxError)
})
