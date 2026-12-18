const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const url = process.env.PAIDONCE_URL || 'http://127.0.0.1:8726/'
const orderCSV = readFileSync(join(__dirname, '..', 'examples', 'store.csv'), 'utf8')
const runLab = process.argv.includes('--lab')
const errors = []
;(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME || undefined,
    args: ['--disable-background-networking'],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 970 },
      acceptDownloads: true,
    })
    page.setDefaultTimeout(4500)
    page.on('pageerror', (e) => errors.push(e.message))
    const click = (s) => page.locator(s).first().click()
    const act = (a) => click('[data-do="' + a + '"]')
    const nav = (a) => click('button[data-view="' + a + '"]')
    const expect = (s) => page.getByText(s, { exact: true }).first().waitFor()
    const open = (id) => click('tr[data-id="' + id + '"]')
    const no = async (a) =>
      assert.equal(await page.locator('dialog [data-do="' + a + '"]').count(), 0)
    const config = async () =>
      page.evaluate(async () => {
        const r = await fetch('/api/config')
        return r.ok ? r.json() : {}
      })
    let connected = false
    const entry = async () =>
      page.evaluate(async (connected) => {
        if (connected) {
          const config = await (await fetch('/api/config')).json()
          const db = await (
            await fetch('/api/workspace', { headers: { 'X-PaidOnce': config.session } })
          ).json()
          return db.batches.find((x) => x.id === (localStorage.getItem('po-active') || 'sample'))
        }
        const db = JSON.parse(localStorage.getItem('paidonce.v1'))
        return db.batches.find((x) => x.id === db.selected)
      }, connected)
    async function download(a) {
      const wait = page.waitForEvent('download')
      await act(a)
      const item = await wait
      return readFileSync(await item.path(), 'utf-8')
    }
    async function importData(data) {
      await act('new')
      await page.setInputFiles('#file', {
        name: 'shop.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(data),
      })
    }
    async function credit() {
      await act('confirm')
      assert.equal(await page.locator('[data-do=commit]').isDisabled(), true)
      await page.check('#ack')
      await act('commit')
      await page.locator('dialog .outcome.matched').waitFor()
    }
    await page.goto(url)
    await page.locator('#paper[data-ready]').waitFor()
    await page.locator('header [data-watch]').click()
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0)
    await page.locator('video').evaluate((v) => {
      v.currentTime = 70
    })
    await page.waitForFunction(() => {
      const v = document.querySelector('video')
      return v.currentTime >= 70 && v.readyState >= 2
    })
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('video').paused)
    await page.locator('.steps button').nth(1).click()
    await expect('One credit missing')
    await page.locator('header .cta').click()
    await expect('Payments')
    connected = !!(await config()).ledger
    if (connected && !process.env.PAIDONCE_TEST_DATABASE)
      throw Error('Use an isolated test database. See README.')

    assert.equal((await entry()).orders.length, 24)
    const bars = page.locator('.spectrum [data-do=segmentOrder]')
    assert.equal(await bars.count(), 24)
    await bars.first().focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await expect('Order PO-1083')
    await no('confirm')
    await act('close')
    await click('[data-do=tab][data-tab=pending]')
    assert.equal(await page.locator('tbody tr').count(), 2)
    await open('PO-1082')
    await expect('Payment held')
    await no('confirm')
    await page.keyboard.press('Escape')
    await nav('review')
    await act('start')
    await page.locator('dialog .outcome h3').waitFor()
    await page.keyboard.press('ArrowRight')
    await expect('Multiple payments')
    await no('confirm')
    await act('orderprev')
    assert.equal(await page.locator('#dialogName').innerText(), 'Order PO-1084')
    await act('close')
    await open('PO-1074')
    await expect('Amount mismatch')
    await no('confirm')
    await act('close')
    await nav('overview')
    await act('next')
    await page.locator('tr[data-id="PO-1074"]').waitFor()
    await act('previous')
    await click('[data-key=due]')
    await page.locator('tr[data-id="PO-1065"]').waitFor()
    await act('filter')
    await page.selectOption('#attempts', 'Multiple')
    await act('apply')
    assert.equal(await page.locator('tbody tr').count(), 2)
    await act('export')
    const subset = await download('filtered')
    assert.equal(subset.trim().split('\n').length, 5)
    assert.ok(
      subset.includes('PO-1081') && subset.includes('PO-1077') && !subset.includes('PO-1084'),
    )
    await act('filter')
    await act('removefilters')
    await act('filter')
    await page.selectOption('#issue', 'missing')
    await act('apply')
    assert.equal(await page.locator('tbody tr').count(), 2)
    await act('unfilter')
    await page.keyboard.press('/')
    await page.keyboard.type('Maya')
    await open('PO-1084')
    await act('note')
    await page.fill('#notes', 'Private note <b>integrity</b>')
    await act('savenote')
    await expect('Private note <b>integrity</b>')
    await credit()
    await expect(connected ? 'Saved in ledger' : 'Saved in browser')
    await no('confirm')
    await act('slip')
    await expect('Payment received')
    const slip = await download('receipt')
    assert.ok(
      slip.includes('PO-1084') && slip.includes('1,250.00') && !slip.includes('Private note'),
    )
    await act('close')
    await page.reload()
    await expect('Payments')
    await open('PO-1084')
    await no('confirm')
    await act('close')
    await act('export')
    const csv = await download('csv')
    assert.match(csv, /"PO-1084","Maya Chen","1250.00","1"/)
    assert.match(csv, /Multiple payments/)
    await act('export')
    const audit = JSON.parse(await download('audit'))
    assert.equal(audit.summary.received_shannons, '3184650000000')
    assert.equal(audit.summary.review, 3)
    assert.equal(audit.batch.log.filter((e) => e.type === 'credit').length, 1)
    await nav('activity')
    await click('[data-do=timeline][data-tab=store]')
    await expect('Credit recorded · PO-1084')
    await click('[data-do=timeline][data-tab=checks]')
    await act('moreevents')
    assert.equal(await page.locator('.timeline [data-do=order]').count(), 26)
    await click('[data-do=timeline][data-tab=exports]')
    assert.ok((await page.locator('.timeline .listrow').count()) >= 3)
    await nav('overview')
    await importData('bad,columns\n1,2')
    await page.locator('.error:not([hidden])').waitFor()
    assert.equal(await page.locator('[data-do=import]').isDisabled(), true)
    await act('close')
    await importData(orderCSV)
    await act('import')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    await open('PO-1084')
    await no('confirm')
    await expect('Overlapping records')
    await act('overlap')
    await expect('Compare records')
    assert.equal(await page.locator('dialog .details').count(), 2)
    assert.ok((await page.locator('dialog .details').last().innerText()).includes('Credit count'))
    assert.equal((await entry()).orders[0].credits, 0)
    await act('close')
    await act('storage')
    await act('forget')
    await act('delete')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    await act('storage')
    await act('forget')
    await act('delete')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    assert.equal((await entry()).orders[0].credits, 0)
    console.log(
      'PASS  navigation, filters, blocked actions, receipt, CSV, audit, reload and repeat import',
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await click('.col-customer .customer')
    await page.locator('dialog').getByText('Missing credit', { exact: true }).waitFor()
    await credit()
    await act('slip')
    await expect('Payment received')
    await act('close')
    await nav('batches')
    await page.locator('button[data-do=batch][data-batch=sample]').waitFor()
    await act('rename')
    await page.fill('#titleInput', 'December ledger')
    await act('renameok')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    assert.equal((await entry()).name, 'December ledger')
    await act('batch')
    await click('.batchpick')
    await click('dialog [data-do=batch]')
    await page.setViewportSize({ width: 650, height: 684 })
    await act('find')
    await page.fill('#q2', 'Inflight')
    assert.equal(await page.locator('tbody tr').count(), 1)
    await act('unfind')
    await act('theme')
    await page.reload()
    await expect('Payments')
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
    await act('theme')
    await nav('lab')
    await click('button[data-do=case][data-id="PO-1082"]')
    await expect('Payment held')
    await no('confirm')
    await act('close')
    await nav('overview')
    const widths = [
      320, 350, 360, 375, 390, 420, 480, 490, 491, 540, 600, 605, 606, 620, 650, 660, 670, 680, 744,
      754, 800, 810, 811, 851, 900, 930, 931, 1000, 1015, 1024, 1051, 1100, 1125, 1210, 1235, 1280,
      1440, 1920,
    ]
    for (const width of widths) {
      await page.setViewportSize({ width, height: 880 })
      const sizes = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.querySelector('table').offsetWidth -
          document.querySelector('.transactions').offsetWidth,
        document.querySelector('.table-tools').scrollWidth -
          document.querySelector('.table-tools').clientWidth,
      ])
      assert.ok(
        sizes[0] === width && sizes[1] <= 0 && sizes[2] <= 0,
        JSON.stringify({ width, sizes }),
      )
    }
    console.log(
      'PASS  phone credit, navigation, filters, theme persistence, activity and',
      widths.length,
      'responsive sizes',
    )
    if (runLab) {
      assert.ok(url.startsWith('http://127.0.0.1:'))
      await page.setViewportSize({ width: 1440, height: 970 })
      await nav('lab')
      assert.equal(await page.isChecked('#outage'), true)
      await act('sale')
      await page.locator('.recovery').waitFor({ timeout: 30000 })
      const sale = await entry()
      assert.equal(sale.kind, 'lab')
      assert.equal(sale.shop.delivery, 'failed')
      assert.equal(sale.orders[0].credits, 0)
      assert.equal((await page.request.get(url + 'api/print/' + sale.id)).status(), 403)
      assert.equal(BigInt(sale.balances.after) - BigInt(sale.balances.before), 12500000000n)
      assert.equal(sale.orders[0].attempts[0].state, 'Paid')
      assert.equal(sale.orders[0].attempts[0].sender, 'Success')
      await act('checksale')
      await act('recover')
      await page.check('#ack')
      await act('commit')
      await expect('Order recovered')
      const result = await entry()
      assert.ok(result.shop.edition)
      const print = page.waitForEvent('download')
      await click('[data-print]')
      const printBody = readFileSync(await (await print).path(), 'utf-8')
      assert.ok(
        printBody.includes(result.shop.edition) &&
          printBody.includes(result.orders[0].attempts[0].hash),
      )
      const user = await browser.newPage({ viewport: { width: 650, height: 684 } })
      await user.goto(url + 'app.html')
      await user.getByText('Order recovered', { exact: true }).waitFor()
      await user.locator('[data-do=late]').click()
      await user.getByText('Late notification ignored', { exact: true }).waitFor()
      const final = await entry()
      assert.equal(final.orders[0].credits, 1)
      assert.equal(final.log.filter((e) => e.type === 'credit').length, 1)
      assert.equal(final.shop.edition, result.shop.edition)
      assert.equal(await (await user.request.get(url + 'api/print/' + sale.id)).text(), printBody)
      await user.close()
      await page.reload()
      await expect('Payments')
      await act('shoporder')
      await expect('Customer receipt')
      await act('close')
      console.log(
        'PASS  live sale, 503, recheck, download, second browser and late notification',
        sale.orders[0].attempts[0].hash,
      )
      await nav('lab')
      await page.uncheck('#outage')
      await act('sale')
      await page.getByText('Order complete', { exact: true }).waitFor({ timeout: 30000 })
      assert.equal((await entry()).shop.delivery, 'delivered')
      assert.equal((await entry()).orders[0].credits, 1)
      console.log('PASS  normal shop callback credited without intervention')
      if (process.env.READER_URL) {
        await page.goto(process.env.READER_URL + 'app.html')
        const data =
          'order_id,customer,credit_count,expected_ckb,payment_hash,network\nBuyer-1,Maya,0,125,' +
          sale.orders[0].attempts[0].hash +
          ',Fibd'
        await importData(data)
        await act('import')
        await page.locator('dialog[open]').waitFor({ state: 'hidden' })
        await open('Buyer-1')
        await expect('Incomplete evidence')
        await no('confirm')
        await act('close')
        await act('allnodes')
        await page.locator('td').getByText('Paid', { exact: true }).waitFor()
        await open('Buyer-1')
        await expect('Node lookup')
        await page.locator('dialog').getByText('Missing credit', { exact: true }).waitFor()
        const b = await entry()
        assert.equal(b.log[0].before[0].state, 'Unknown')
        assert.equal(b.log[0].after[0].state, 'Paid')
        console.log('PASS  receiving-node-only import recovers 125 CKB from the hash')
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
