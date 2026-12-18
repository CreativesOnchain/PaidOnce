/* Cloud restart integration test. Hold one missed order in memory while the
   host deploys the next version. Never save a guest cookie to disk. */
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.PAIDONCE_URL
assert.ok(/^https:\/\/[a-z0-9.-]+\/$/.test(url))
async function state(page) {
  return page.evaluate(async () => {
    const config = await (await fetch('/api/config', { cache: 'no-store' })).json()
    if (!config.hosted || !config.ledger || !config.cloud || config.network !== 'Fibd') return {}
    const res = await fetch('/api/workspace', {
      cache: 'no-store',
      headers: { 'X-PaidOnce': config.session },
    })
    if (!res.ok) return {}
    return { lab: config.lab, sale: (await res.json()).batches.find((x) => x.shop) }
  })
}
;(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME || undefined,
    args: ['--disable-background-networking'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 870 } })
    page.setDefaultTimeout(45000)
    const action = (a) =>
      page
        .locator('[data-do="' + a + '"]')
        .first()
        .click()
    await page.goto(url + 'app.html#lab')
    await page.locator('#outage').waitFor()
    await page.locator('[data-do=sale]:enabled').waitFor({ timeout: 245000 })
    assert.equal(await page.isChecked('#outage'), true)
    assert.equal((await state(page)).lab, 'ready')
    await action('sale')
    await page.locator('.recovery').waitFor()
    const { sale } = await state(page)
    const order = sale.orders[0]
    assert.equal(sale.shop.delivery, 'failed')
    assert.equal(order.credits, 0)
    assert.equal(order.attempts[0].state, 'Paid')
    assert.equal(order.attempts[0].sender, 'Success')
    assert.equal((await page.request.get(url + 'api/print/' + sale.id)).status(), 403)
    console.log('PAID AND LOCKED', order.id, order.attempts[0].hash)
    const deadline = Date.now() + 12 * 60000
    let reopened = false,
      marker = ''
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 8000))
      const next = await state(page).catch(() => ({}))
      const status = [next.lab || 'reconnecting', !!next.sale?.shop?.archived].join(' ')
      if (marker !== status) {
        console.log(status)
        marker = status
      }
      if (!next.sale || !next.sale.shop.archived || next.lab !== 'ready') continue
      assert.equal(next.sale.id, sale.id)
      assert.equal(next.sale.orders[0].attempts[0].hash, order.attempts[0].hash)
      reopened = true
      break
    }
    assert.ok(reopened, 'No new channel session detected')
    await page.reload()
    await page.getByText('Check saved payment', { exact: true }).waitFor()
    await action('checksale')
    await action('recover')
    await page.check('#ack')
    await action('commit')
    await page.getByText('Order recovered', { exact: true }).waitFor()
    const fixed = (await state(page)).sale
    assert.ok(fixed.log.some((e) => e.archived && e.type === 'lookup'))
    assert.equal(fixed.orders[0].credits, 1)
    await action('late')
    await page.getByText('Late notification ignored', { exact: true }).waitFor()
    const final = (await state(page)).sale
    assert.equal(final.log.filter((e) => e.type === 'credit').length, 1)
    assert.equal(final.shop.edition, fixed.shop.edition)
    const file = await page.request.get(url + 'api/print/' + sale.id)
    assert.equal(file.status(), 200)
    const body = await file.text()
    assert.ok(body.includes(order.attempts[0].hash) && body.includes(fixed.shop.edition))
    console.log(
      'PASS after cloud replacement: original receipt, saved evidence disclosed, one credit, same print after replay',
      fixed.shop.edition,
    )
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
