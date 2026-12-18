/* Browser regression. Local fixtures simulate a sleeping server. Set PAIDONCE_URL to
   run the same practice checks on the real public frontend in a new browser. */
const { chromium } = require('playwright')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const web = join(__dirname, '..', 'web')
const sample = JSON.parse(readFileSync(join(web, 'sample.json')))
const shops = JSON.parse(readFileSync(join(web, 'scenarios.json')))
const archive = JSON.parse(readFileSync(join(__dirname, '..', 'examples', 'observations.json')))
const live = process.env.PAIDONCE_URL
const url = live || 'https://paidonce-fixture.netlify.app/'
const errors = [],
  posts = []
const types = {
  mjs: 'text/javascript',
  woff2: 'font/woff2',
  css: 'text/css',
  svg: 'image/svg+xml',
  html: 'text/html',
  mp4: 'video/mp4',
  json: 'application/json',
}
let state = 'down',
  requests = 0
async function fixtures(route) {
  const r = route.request(),
    uri = r.url()
  if (r.method() === 'POST') posts.push(new URL(uri).pathname)
  if (!uri.startsWith(url)) return route.abort()
  if (live) return route.continue()
  const path = new URL(uri).pathname
  if (path === '/healthz') return route.fulfill({ json: { status: state } })
  if (path === '/api/config') {
    requests++
    if (state === 'down')
      return route.fulfill({ status: 503, contentType: 'text/html', body: 'Starting up' })
    return route.fulfill({
      json: {
        lab: state,
        ledger: true,
        hosted: true,
        cloud: true,
        reader: false,
        network: 'Fibd',
        session: 'fixture',
      },
    })
  }
  if (path === '/api/workspace')
    return state === 'cookies'
      ? route.fulfill({ status: 403, json: { error: 'Cookie unavailable' } })
      : route.fulfill({ json: { batches: [sample] } })
  const file = path === '/' ? 'index.html' : path.slice(1)
  const contentType = types[file.split('.').pop()]
  if (!contentType) return route.abort()
  return route.fulfill({ path: join(web, file), contentType })
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    headless: true,
    args: ['--disable-background-networking'],
  })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 970 } })
    await context.route('**/*', fixtures)
    context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const action = (k) =>
      page
        .locator('[data-do="' + k + '"]')
        .first()
        .click()
    const nav = (k) => page.locator('[data-view="' + k + '"]').click()
    const capture = async (name) => {
      if (process.env.PAIDONCE_SHOTS)
        await page.screenshot({ path: join(process.env.PAIDONCE_SHOTS, name + '.png') })
    }
    if (!live) {
      await page.goto(url)
      await page.locator('#paper[data-ready]').waitFor()
      await page.locator('header [data-watch]').click()
      await page.waitForFunction(() => document.querySelector('video').currentTime > 0)
      await page.keyboard.press('Escape')
      await page.locator('.opening:not([hidden])').waitFor()
      await page.locator('.start').click()
      await page.locator('#outage').waitFor()
      assert.ok(await page.locator('[data-do=sale]').isDisabled())
      await page.uncheck('#outage')
      await capture('waking')
      for (const width of [320, 390, 540, 768, 1440]) {
        await page.setViewportSize({ width, height: 880 })
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          'connecting at ' + width,
        )
        if (width === 390) await capture('waking-mobile')
      }
      state = 'starting'
      await page.locator('[data-view=lab]').waitFor()
      assert.ok(await page.locator('[data-do=sale]').isDisabled())
      state = 'ready'
      await page.locator('[data-do=sale]:enabled').waitFor()
      assert.equal(await page.isChecked('#outage'), false)
      assert.ok(requests >= 3)
      assert.deepEqual(posts, [])
      console.log(
        'PASS cold start, film, busy HTML response, channel opening, automatic activation, choice preserved, no charge',
      )
      await nav('overview')
      await page.goto(url + 'app.html#lab')
      await page.locator('[data-do=sale]:enabled').waitFor({ timeout: 3000 })
      assert.deepEqual(posts, [])
      console.log('PASS direct checkout link reused in the same tab')
      state = 'cookies'
      await page.reload()
      await page.locator('[data-do=reconnect]').waitFor()
      assert.ok(await page.locator('[data-do=sale]').isDisabled())
      state = 'ready'
      await action('reconnect')
      await page.locator('[data-do=sale]:enabled').waitFor()
      assert.deepEqual(posts, [])
      console.log('PASS blocked guest cookie, retry after restoring access, no unintended POST')
      await page.goto(url)
      await page.locator('header [data-watch]').click()
      await page.locator('#movieStatus a[href="app.html#lab"]').waitFor()
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 880 })
        assert.ok(
          await page.locator('#movie').evaluate((m) => m.scrollWidth <= m.clientWidth),
          'player at ' + width,
        )
      }
      await page.locator('#movieStatus a').click()
      await page.locator('[data-do=sale]:enabled').waitFor()
      assert.deepEqual(posts, [])
      console.log('PASS video shows a link to the ready checkout without submitting a payment')
    }
    if (live) {
      await page.goto(url + 'app.html')
      await page.locator('[data-view=lab]').waitFor({ timeout: 200000 })
      await page.goto(url + 'app.html#lab')
      await page.locator('#outage').waitFor({ timeout: 5500 })
      assert.deepEqual(posts, [])
      console.log('PASS public dashboard to checkout bookmark in the same tab')
    }
    const t = Date.now()
    await page.goto(url + 'app.html?demo=1', { waitUntil: 'domcontentloaded' })
    await page.locator('[data-id="PO-2048"].oid').waitFor()
    console.log('Practice orders visible in', Date.now() - t, 'ms')
    await page.evaluate(() => document.fonts.ready)
    await capture('practice')
    const cases = new Map()
    for (const row of shops[0].orders) cases.set(archive.expected[row.id], row)
    assert.equal(cases.size, 13)
    for (const [code, row] of cases) {
      await page.fill('#q', row.id)
      await page.locator('tr[data-id="' + row.id + '"]').click()
      await page.locator('dialog .outcome').waitFor()
      const has = (key) => page.locator('dialog [data-do="' + key + '"]').count()
      assert.equal(await has('confirm'), Number(code === 'missing'), code)
      assert.equal(await has('slip'), Number(code === 'ok'), code)
      assert.equal(await has('receipt'), Number(!['ok', 'missing'].includes(code)), code)
      await page.keyboard.press('Escape')
    }
    await page.fill('#q', '')
    await page.locator('tr[data-id="PO-2048"]').click()
    await action('note')
    await page.fill('#notes', 'Verified the receiving invoice against the store order.')
    await action('savenote')
    await action('confirm')
    assert.ok(await page.locator('[data-do=commit]').isDisabled())
    await page.check('#ack')
    await action('commit')
    await action('slip')
    await page.getByText('Customer receipt', { exact: true }).waitFor()
    const file = page.waitForEvent('download')
    await action('receipt')
    assert.match(readFileSync(await (await file).path(), 'utf8'), /Practice receipt/)
    await action('close')
    await page.reload()
    await page.locator('tr[data-id="PO-2048"]').click()
    await page.locator('dialog .outcome.matched').waitFor()
    assert.equal(await page.locator('dialog [data-do=confirm]').count(), 0)
    await page.keyboard.press('Escape')
    await nav('batches')
    assert.equal(await page.locator('.batchitem').count(), 3)
    await capture('shops')
    for (const b of shops.slice(1)) {
      await page.locator('[data-do=batch][data-batch="' + b.id + '"]').click()
      await page.locator('tr[data-id="' + b.orders[0].id + '"]').waitFor()
      await nav('batches')
    }
    await action('restartDemo')
    await action('resetPractice')
    await page.locator('tr.row-review[data-id="PO-2048"]').waitFor()
    await page.waitForFunction(() => !document.querySelector('#toast.show'))
    for (const width of [320, 375, 390, 540, 650, 768, 960, 1280, 1440]) {
      await page.setViewportSize({ width, height: 920 })
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'width ' + width,
      )
      if (width === 390) await capture('practice-mobile')
    }
    assert.deepEqual(posts, [])
    assert.deepEqual(errors, [])
    console.log(
      'PASS all 13 decisions, 3 shops, note, confirmation, receipt, refresh, reset, 9 widths, no writes to the live ledger',
    )
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
