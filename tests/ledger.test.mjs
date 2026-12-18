import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import {
  shannons,
  ckb,
  reconcile,
  markCredit,
  readBatch,
  statement,
  parseCSV,
} from '../web/ledger.mjs'
const demo = JSON.parse(readFileSync(new URL('../web/sample.json', import.meta.url)))
const time = '2026-12-17T22:00:00Z'
const read = (s) => readBatch(s, 'demo', 'copy', time)
const sample = () => structuredClone(demo)
const rows = (b) => reconcile(b).rows
const decision = (b) => rows(b)[0].code
const first = (b) => b.orders[0].attempts[0]
const fixture = statement(demo, true)
test('captured Fiber evidence and exact settled amount', () => {
  const result = reconcile(demo)
  assert.equal(result.unique, 26)
  assert.equal(result.settled, 23)
  assert.equal(result.total, 3184650000000n)
  assert.deepEqual(result.counts, { matched: 18, pending: 2, review: 4 })
  assert.equal(result.rows[2].code, 'held')
  assert.equal(result.rows[3].code, 'twice')
  assert.equal(result.rows[7].code, 'ok')
  assert.equal(result.rows[8].code, 'wait')
  assert.equal(result.rows[10].code, 'short')
})
test('credit exactly once after a missed callback, even after a reload', () => {
  const b = sample(),
    key = b.orders[0].id
  markCredit(b, key, time)
  assert.equal(decision(b), 'ok')
  const reloaded = JSON.parse(JSON.stringify(b))
  assert.throws(() => markCredit(reloaded, key, time))
  assert.equal(reloaded.log.length, 1)
  assert.equal(reconcile(reloaded).total, reconcile(demo).total)
  assert.throws(() => markCredit(read(fixture), key, time, [b]))
})
test('a replacement payment hash cannot hide an earlier credit in a saved batch', () => {
  const b = sample(),
    copy = read(fixture),
    key = b.orders[0].id
  first(copy).hash = '0x' + 'a'.repeat(64)
  assert.throws(() => markCredit(copy, key, time, [b]))
  markCredit(b, key, time)
  assert.throws(() => markCredit(copy, key, time, [b]))
  assert.equal(copy.orders[0].credits, 0)
})
test('repeated rows and retry attempts do not add duplicate settlement', () => {
  const b = read(fixture + fixture.split('\r\n')[1] + '\r\n')
  assert.equal(first(b).hash, first(demo).hash)
  assert.equal(b.orders[0].attempts.length, 1)
  assert.deepEqual(b.orders, demo.orders)
  assert.equal(decision(b), 'missing')
  assert.deepEqual(read(statement(b)).orders, b.orders)
})
test('cross-order hash reuse gets one receipt and two blocked orders', () => {
  const b = sample()
  b.orders[1].attempts = structuredClone(b.orders[0].attempts)
  assert.deepEqual(
    rows(b)
      .slice(0, 2)
      .map((x) => x.code),
    ['shared', 'shared'],
  )
  assert.equal(reconcile(b).settled, 22)
  first(b).amount = '1234'
  assert.equal(reconcile(b).excluded, 1)
  assert.equal(reconcile(b).settled, 21)
})
test('only one matching paid record and no other active invoice may be credited', () => {
  const b = sample(),
    p = b.orders[0].attempts
  p.push({ ...first(b), hash: '0x' + 'b'.repeat(64), state: 'Open', sender: '' })
  assert.equal(decision(b), 'race')
  p[1].state = 'Expired'
  p[1].sender = 'Failed'
  assert.equal(decision(b), 'missing')
  p[1].sender = 'Inflight'
  assert.equal(decision(b), 'conflict')
  p.pop()
  b.orders[0].credits = 2
  assert.equal(decision(b), 'over')
  b.orders[0].credits = 1
  first(b).state = 'Expired'
  first(b).sender = 'Failed'
  assert.equal(decision(b), 'unbacked')
})
for (const [change, expected] of [
  [{ state: 'Paid', sender: 'Failed' }, 'conflict'],
  [{ state: 'Paid', sender: 'Inflight' }, 'conflict'],
  [{ state: 'Received', sender: 'Success' }, 'conflict'],
  [{ state: 'Open', sender: 'Success' }, 'conflict'],
  [{ state: 'Cancelled', sender: 'Failed' }, 'closed'],
  [{ state: 'Expired', sender: 'Created' }, 'conflict'],
  [{ state: 'Received', sender: 'Inflight' }, 'held'],
  [{ state: 'Open', sender: 'Failed' }, 'wait'],
  [{ hash: '' }, 'unknown'],
  [{ amount: '' }, 'unknown'],
  [{ amount: '10' }, 'short'],
  [{ network: 'Fibb' }, 'conflict'],
]) {
  test('blocks correction when ' + JSON.stringify(change), () => {
    const b = sample()
    Object.assign(first(b), change)
    assert.equal(decision(b), expected)
    assert.throws(() => markCredit(b, b.orders[0].id, time))
  })
}
test('exact ledger units, smallest amount, high values, and independent fees', () => {
  assert.equal(shannons('0.00000001'), '1')
  const s = '999999999999.00000001'
  assert.equal(ckb(shannons(s), false), s)
  for (const invalid of ['1.111111111', '1e10', '+1', '-2', '3,200', '.5', 'NaN'])
    assert.throws(() => shannons(invalid))
  const b = sample()
  first(b).fee = '123456'
  assert.equal(reconcile(b).fees, 123456n)
  assert.equal(reconcile(b).total, reconcile(demo).total)
})
test('input safety, inconsistent retries, network and asset mismatches', () => {
  for (const invalid of [
    fixture.replace('Maya Chen', '=HYPERLINK(A1)'),
    fixture.replace('Fibd', 'Fibb'),
    fixture.replace('Paid', 'paid'),
    fixture.replace(first(demo).hash, '0x12'),
    fixture.replace('PO-1083', 'PO-1084'),
    fixture.replace('1250.00', '0'),
    fixture.replace('Maya Chen', '+SUM(A1)'),
    fixture.replace('Maya Chen', '-1'),
    fixture.replace('Maya Chen', '@input'),
    fixture.replace('"network"', '"asset"'),
    fixture.replace('"network"', '"asset","network"').replace('"Fibd"', '"USDT","Fibd"'),
    fixture + fixture.split('\r\n')[1].replace('Paid', 'Received'),
    '"broken',
    'x,y\n1,2',
  ])
    assert.throws(() => read(invalid))
})
test('quoted names, CRLF and BOM, order-only CSV', () => {
  const b = read('\uFEFF' + fixture.replace('Maya Chen', 'Maya, ""M"" Chen'))
  assert.equal(b.orders[0].customer, 'Maya, "M" Chen')
  assert.deepEqual(parseCSV('"abcd","a,b"\n'), [['abcd', 'a,b']])
  const input =
    'order_id,customer,credit_count,expected_ckb,payment_hash,network\n456,C,0,3,' +
    first(b).hash +
    ',Fibd'
  assert.equal(decision(read(input)), 'unknown')
})
if (process.argv.includes('--examples')) {
  writeFileSync(new URL('../examples/store.csv', import.meta.url), fixture)
  const b = read(fixture)
  markCredit(b, b.orders[0].id, time)
  writeFileSync(new URL('../examples/corrected.csv', import.meta.url), statement(b))
}
