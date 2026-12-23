import test from 'node:test'
import assert from 'node:assert/strict'
import { expiryLabel, futuresPrevClose } from './futRoll.mjs'

test('vencimento PT/EN', () => {
  assert.equal(expiryLabel('2027-03', 'pt'), 'mar/27')
  assert.equal(expiryLabel('2027-02', 'en'), 'Feb/27')
  assert.equal(expiryLabel(undefined, 'pt'), null)
  assert.equal(expiryLabel('2027-13', 'pt'), null)
})

test('fechamento anterior do mesmo contrato só para a barra seguinte', () => {
  const m = { prev_close: 91.34, prev_date: '2026-12-22' }
  assert.equal(futuresPrevClose(m, '2026-12-23'), 91.34)
  assert.equal(futuresPrevClose(m, '2026-12-22'), null)
  assert.equal(futuresPrevClose({}, '2026-12-23'), null)
})
