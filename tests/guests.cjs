/* Run only against your own hosted guest server. Makes two fixed devnet purchases. */
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const url = process.env.PAIDONCE_URL
assert.match(url, /^https:\/\/[a-z0-9.-]+\/$/)
async function workspace(page) {
  return page.evaluate(async () => {
    const config = await (await fetch('/api/config')).json()
    if (!config.hosted || config.network !== 'Fibd' || config.reader || config.lab !== 'ready')
      throw Error('Expected hosted devnet')
    const r = await fetch('/api/workspace', { headers: { 'X-PaidOnce': config.session } })
    if (!r.ok) throw Error('Guest session unavailable')
    return (await r.json()).batches
  })
}
;(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME || undefined,
    args: ['--disable-background-networking'],
  })
  const errors = []
  const visit = async (width) => {
    const p = await browser.newPage({ viewport: { width, height: 920 }, acceptDownloads: true })
    await p.route('**/*', (route) => {
      if (route.request().url().startsWith(url)) return route.continue()
      errors.push('Unexpected external request to ' + new URL(route.request().url()).hostname)
      return route.abort()
    })
    p.setDefaultTimeout(40000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (!r.ok() && r.status() >= 400)
        console.log(r.status(), new URL(r.url()).pathname.slice(0, 18))
    })
    return p
  }
  const page = await visit(1366)
  const click = (a) =>
    page
      .locator('[data-do="' + a + '"]')
      .first()
      .click()
  const see = (p, s) => p.getByText(s, { exact: true }).first().waitFor()
  try {
    await page.goto(url)
    await see(page, 'Try live checkout')
    assert.equal(await page.getByRole('link', { name: 'Open app' }).count(), 2)
    await page.locator('.start').click()
    await page.locator('#outage').waitFor({ timeout: 220000 })
    await page.waitForFunction(
      () => document.querySelector('[data-do=sale]')?.disabled === false,
      undefined,
      { timeout: 250000 },
    )
    assert.equal(await page.isChecked('#outage'), true)
    assert.deepEqual(
      (await workspace(page)).map((x) => x.id),
      ['sample'],
    )
    console.log('PASS  HTTPS home, Open app, Try live checkout and empty guest ledger')
    await click('sale')
    await page.locator('.recovery').waitFor()
    const [sale] = await workspace(page)
    const order = sale.orders[0],
      invoice = order.attempts[0]
    assert.equal(sale.kind, 'lab')
    assert.equal(sale.shop.delivery, 'failed')
    assert.equal(order.credits, 0)
    assert.equal(invoice.state, 'Paid')
    assert.equal(invoice.sender, 'Success')
    assert.equal(BigInt(sale.balances.after) - BigInt(sale.balances.before), 12500000000n)
    const print = url + 'api/print/' + sale.id
    assert.equal((await page.request.get(print)).status(), 403)
    console.log(
      'PASS  buyer success, paid invoice, channel +125 test CKB, HTTP 503, zero credits, locked print',
      order.id,
      invoice.hash,
    )
    await page.reload()
    await click('checksale')
    await click('recover')
    assert.equal(await page.locator('[data-do=commit]').isDisabled(), true)
    await page.check('#ack')
    await click('commit')
    await see(page, 'Order recovered')
    const [fixed] = await workspace(page)
    assert.ok(fixed.shop.edition)
    assert.equal(fixed.orders[0].credits, 1)
    assert.equal(fixed.log.filter((e) => e.type === 'credit').length, 1)
    assert.ok(fixed.log.some((e) => e.type === 'lookup'))
    const done = page.waitForEvent('download')
    await page.locator('[data-print]').click()
    const original = readFileSync(await (await done).path(), 'utf-8')
    assert.ok(original.includes(fixed.shop.edition) && original.includes(invoice.hash))
    await click('late')
    await see(page, 'Late notification ignored')
    await page.reload()
    await see(page, 'Late notification ignored')
    const [final] = await workspace(page)
    assert.equal(final.orders[0].credits, 1)
    assert.equal(final.log.filter((e) => e.type === 'credit').length, 1)
    assert.equal(final.shop.edition, fixed.shop.edition)
    assert.equal(await (await page.request.get(print)).text(), original)
    console.log(
      'PASS  fresh node check, correction, print ' +
        fixed.shop.edition +
        ', duplicate ignored and one credit after reload',
    )
    const other = await visit(390)
    await other.goto(url + 'app.html#lab')
    await other.locator('[data-do=sale]:enabled').waitFor({ timeout: 220000 })
    assert.deepEqual(
      (await workspace(other)).map((x) => x.id),
      ['sample'],
    )
    assert.equal((await other.request.get(print)).status(), 403)
    const check = await other.evaluate(async (batch) => {
      const c = await (await fetch('/api/config')).json()
      const post = async (path, body) =>
        (
          await fetch('/api/' + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PaidOnce': c.session },
            body: JSON.stringify(body),
          })
        ).status
      return [
        await post('redeliver', { batch }),
        await post('action', { op: 'import', batch: 'sample' }),
        await post('evidence', {}),
      ]
    }, sale.id)
    assert.deepEqual(check, [409, 409, 404])
    console.log(
      'PASS  mobile guest starts fresh, cannot download or replay another order, CSV uploads and arbitrary invoice reads disabled',
    )
    await other.uncheck('#outage')
    await other.locator('[data-do=sale]').click()
    await see(other, 'Order complete')
    const [normal] = await workspace(other)
    assert.equal(normal.shop.delivery, 'delivered')
    assert.equal(normal.orders[0].credits, 1)
    assert.notEqual(normal.orders[0].attempts[0].hash, invoice.hash)
    assert.equal((await page.request.get(url + 'api/print/' + normal.id)).status(), 403)
    assert.deepEqual(
      (await workspace(page)).map((x) => x.id),
      [sale.id, 'sample'],
    )
    assert.ok(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
    console.log('PASS  separate mobile checkout, automatic credit, unique hash, no browser errors')
  } catch (e) {
    console.error(
      await page
        .locator('body')
        .innerText()
        .then((s) => s.slice(0, 800))
        .catch(() => ''),
    )
    console.error(errors)
    throw e
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
