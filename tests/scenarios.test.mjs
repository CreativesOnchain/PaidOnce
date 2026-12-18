import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { reconcile, markCredit, statement, readBatch } from '../web/ledger.mjs'

const load = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const batches = JSON.parse(load('web/scenarios.json'))
const record = JSON.parse(load('examples/observations.json'))
const all = batches.flatMap((b) => reconcile(b).rows)

test('96 orders cover every decision and all balances agree with the original devnet observations', () => {
  assert.equal(all.length, 96)
  assert.equal(new Set(all.map((r) => r.id)).size, 96)
  assert.equal(new Set(all.map((r) => r.code)).size, 13)
  assert.deepEqual(Object.fromEntries(all.map((r) => [r.id, r.code])), record.expected)
  const byHash = new Map(record.invoices.map((x) => [x.observation.hash, x.observation]))
  assert.equal(byHash.size, record.invoices.length)
  const used = new Set()
  for (const row of all) {
    for (const a of row.attempts) {
      if (!a.hash) {
        assert.equal(row.code, 'unknown')
        continue
      }
      const original = byHash.get(a.hash)
      if (used.has(a.hash)) assert.equal(row.code, 'shared')
      used.add(a.hash)
      assert.deepEqual(a, row.code === 'conflict' ? { ...original, sender: 'Failed' } : original)
    }
  }
  assert.equal(used.size, byHash.size)
  const paid = Array.from(byHash.values()).filter((a) => a.state === 'Paid')
  assert.ok(paid.every((a) => a.sender === 'Success' && a.network === 'Fibd'))
  const received = paid.reduce((v, a) => v + BigInt(a.amount), 0n)
  assert.equal(received, BigInt(record.after) - BigInt(record.before))
  assert.equal(
    received,
    batches.reduce((v, b) => v + reconcile(b).total, 0n),
  )
})
for (const original of batches) {
  test(original.name + ' can be imported from its CSV with the exact same decisions', () => {
    const csv = load('examples/' + original.id + '.csv')
    const parsed = readBatch(csv, original.name, original.id, original.created)
    assert.deepEqual(reconcile(parsed), reconcile(original))
    assert.equal(statement(original, true).replaceAll('\r', ''), csv.replaceAll('\r', ''))
  })
  for (const o of original.orders) {
    const code = record.expected[o.id]
    test(
      o.id + ' ' + code + ' • ' + (code === 'missing' ? 'one correction' : 'credit blocked'),
      () => {
        const b = structuredClone(original)
        const apply = () => markCredit(b, o.id, record.created, batches)
        if (code === 'missing') {
          apply()
          assert.equal(b.log.length, 1)
          assert.equal(reconcile(b).rows.find((x) => x.id === o.id).code, 'ok')
        }
        const before = structuredClone(b)
        assert.throws(apply, /Credit blocked/)
        assert.deepEqual(b, before)
        assert.equal(reconcile(b).total, reconcile(original).total)
      },
    )
  }
}
