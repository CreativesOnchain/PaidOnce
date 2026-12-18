/* Only run on the public PaidOnce demo with disposable test funds. A new guest
   loses a checkout response, recovers the order and races two operators.
   Optional --idle waits through Render's idle window and checks saved evidence. */
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { writeFileSync, readFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const base = process.env.PAIDONCE_URL
assert.ok(
  ['https://paidonce-fiber.netlify.app/', 'https://paidonce-fiber.onrender.com/'].includes(base),
)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const result = { host: base, network: 'Fibd', started: new Date().toISOString() }
const save = () => {
  if (process.env.PROOF) writeFileSync(process.env.PROOF, JSON.stringify(result, null, 2))
}
async function workspace(p) {
  return p.evaluate(async () => {
    const c = await (await fetch('/api/config', { cache: 'no-store' })).json()
    if (!c.hosted || !c.cloud || c.network !== 'Fibd' || c.reader || c.lab !== 'ready')
      throw Error('Expected the hosted development channel')
    return (
      await (
        await fetch('/api/workspace', { headers: { 'X-PaidOnce': c.session }, cache: 'no-store' })
      ).json()
    ).batches.filter((b) => b.shop)
  })
}
async function send(p, path, data, n = 1) {
  return p.evaluate(
    async ({ path, data, n }) => {
      const c = await (await fetch('/api/config', { cache: 'no-store' })).json()
      if (!c.hosted || c.network !== 'Fibd' || c.reader || c.lab !== 'ready')
        throw Error('Not on the demo network')
      return Promise.all(
        Array.from({ length: n }, async () => {
          const r = await fetch('/api/' + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PaidOnce': c.session },
            body: JSON.stringify(data),
          })
          return r.status
        }),
      )
    },
    { path, data, n },
  )
}
;(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME,
    args: ['--disable-background-networking'],
  })
  try {
    const p = await browser.newPage({
      viewport: { width: 1366, height: 920 },
      acceptDownloads: true,
    })
    p.setDefaultTimeout(50000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const click = (k) =>
      p
        .locator('[data-do="' + k + '"]')
        .first()
        .click()
    const ready = () => p.locator('[data-do=sale]:enabled').waitFor({ timeout: 245000 })
    const start = async () => {
      await p.goto(base + 'app.html#lab')
      await ready()
      assert.ok(await p.isChecked('#outage'))
      await click('sale')
      await p.locator('.recovery').waitFor()
      const [b] = await workspace(p)
      assert.equal(b.shop.delivery, 'failed')
      assert.equal(b.orders[0].credits, 0)
      assert.equal(b.orders[0].attempts[0].state, 'Paid')
      assert.equal(b.orders[0].attempts[0].sender, 'Success')
      assert.equal(BigInt(b.balances.after) - BigInt(b.balances.before), 12500000000n)
      return b
    }
    let sent = 0
    await p.route(
      '**/api/sale',
      async (r) => {
        sent++
        const paid = await r.fetch({ timeout: 45000 })
        assert.equal(paid.status(), 200)
        await r.abort('connectionreset')
      },
      { times: 1 },
    )
    const b = await start()
    assert.equal(sent, 1)
    const order = b.orders[0],
      batch = b.id
    assert.equal((await workspace(p)).length, 1)
    result.lostResponse = {
      order: order.id,
      hash: order.attempts[0].hash,
      amountCKB: 125,
      posts: sent,
    }
    console.log('PASS lost checkout response repaired by reading the ledger', order.id)
    assert.deepEqual(await send(p, 'sale', { key: batch, interrupt: true }), [200])
    const [same] = await workspace(p)
    assert.equal(same.rev, b.rev)
    assert.equal(same.orders[0].attempts[0].hash, order.attempts[0].hash)
    assert.equal((await workspace(p)).length, 1)
    const print = base + 'api/print/' + batch
    assert.equal((await p.request.get(print)).status(), 403)
    assert.deepEqual(await send(p, 'redeliver', { batch }), [409])
    await click('checksale')
    await p.locator('[data-do=recover]').waitFor()
    const [checked] = await workspace(p)
    const op = { op: 'credit', batch, order: order.id, rev: checked.rev, confirmed: true }
    assert.deepEqual(await send(p, 'action', { ...op, confirmed: false }), [409])
    const race = (await send(p, 'action', op, 2)).sort()
    assert.deepEqual(race, [200, 409])
    assert.deepEqual(await send(p, 'action', op), [409])
    const [fixed] = await workspace(p)
    assert.equal(fixed.orders[0].credits, 1)
    const art = await (await p.request.get(print)).body()
    assert.ok(art.includes(fixed.shop.edition) && art.includes(order.attempts[0].hash))
    for (let i = 0; i < 3; i++) assert.deepEqual(await send(p, 'redeliver', { batch }), [200])
    const [final] = await workspace(p)
    assert.equal(final.shop.edition, fixed.shop.edition)
    assert.equal(final.log.filter((e) => e.type === 'credit').length, 1)
    assert.equal(final.log.filter((e) => e.type === 'duplicate').length, 3)
    assert.deepEqual(await (await p.request.get(print)).body(), art)
    await p.reload()
    await p.getByText('Late notification ignored', { exact: true }).waitFor()
    await click('export')
    const d = p.waitForEvent('download')
    await click('audit')
    const audit = JSON.parse(readFileSync(await (await d).path(), 'utf8'))
    assert.equal(audit.batch.orders[0].credits, 1)
    assert.equal(audit.batch.log.filter((e) => e.type === 'credit').length, 1)
    result.safety = {
      repeatRequest: 'original order',
      lockedDownload: 403,
      earlyReplay: 409,
      withoutConfirmation: 409,
      simultaneousCredits: race,
      staleCredit: 409,
      lateNotifications: 3,
      credits: 1,
      edition: final.shop.edition,
      printSHA256: createHash('sha256').update(art).digest('hex'),
      auditExport: true,
    }
    save()
    console.log(
      'PASS repeated checkout, locked file, no confirmation, concurrent correction, stale revision, three late notices, same file and audit export',
    )
    if (process.argv.includes('--idle')) {
      await p.goto('about:blank')
      const missed = await start()
      result.idle = { order: missed.orders[0].id, hash: missed.orders[0].attempts[0].hash }
      await p.goto('about:blank')
      result.idle.left = new Date().toISOString()
      save()
      console.log('IDLE start', result.idle.left, result.idle.order)
      await sleep(16 * 60 * 1000)
      const timer = Date.now()
      const response = await p.goto(base, { waitUntil: 'domcontentloaded', timeout: 95000 })
      assert.equal(response.status(), 200)
      await p.locator('.start').waitFor()
      result.idle.homeMs = Date.now() - timer
      await p.locator('.start').click()
      await p.locator('#outage').waitFor()
      result.idle.checkoutVisibleMs = Date.now() - timer
      result.idle.initialButton = await p.locator('[data-do=sale]').innerText()
      console.log(
        'VISIT',
        result.idle.homeMs,
        result.idle.checkoutVisibleMs,
        result.idle.initialButton,
      )
      await ready()
      result.idle.fiberReadyMs = Date.now() - timer
      const [old] = await workspace(p)
      assert.equal(old.id, missed.id)
      assert.equal(old.orders[0].attempts[0].hash, result.idle.hash)
      result.idle.archived = !!old.shop.archived
      await p
        .locator('[data-do=batch][data-batch="' + old.id + '"]')
        .first()
        .click()
      if (old.shop.archived) await p.getByText('Check saved payment', { exact: true }).waitFor()
      await click('checksale')
      await click('recover')
      await p.check('#ack')
      await click('commit')
      await p.getByText('Order recovered', { exact: true }).waitFor()
      await click('late')
      await p.getByText('Late notification ignored', { exact: true }).waitFor()
      const [verified] = await workspace(p)
      assert.equal(verified.id, old.id)
      assert.equal(verified.orders[0].credits, 1)
      assert.equal(verified.log.filter((e) => e.type === 'credit').length, 1)
      result.idle.credits = 1
      console.log('PASS restored after idle window', result.idle)
    }
    assert.deepEqual(errors, [])
    result.finished = new Date().toISOString()
    save()
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
