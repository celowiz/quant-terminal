import test from 'node:test'
import assert from 'node:assert/strict'
import { isISODate, oneOf, numOf, int, num, bool, text, date, range, list, opt, flags, rec, decodeParam, hasParam, encodeParam, mergeSearch } from './urlState.mjs'

test('isISODate', () => {
  assert.equal(isISODate('2026-02-28'), true)
  assert.equal(isISODate('2026-02-30'), false)
  assert.equal(isISODate('2026-2-3'), false)
  assert.equal(isISODate(null), false)
})

test('decodeParam: válido, inválido e ausente', () => {
  const p = oneOf(['1A', '2A', '5A'])
  assert.equal(decodeParam('?p=5A', 'p', p, '2A'), '5A')
  assert.equal(decodeParam('?p=7A', 'p', p, '2A'), '2A')
  assert.equal(decodeParam('', 'p', p, '2A'), '2A')
  assert.equal(decodeParam('p=1A', 'p', p, '2A'), '1A')
  assert.equal(decodeParam('?x=%zz&p=1A', 'p', p, '2A'), '1A')
  assert.equal(hasParam('?p=1A', 'p', p), true)
  assert.equal(hasParam('?p=9A', 'p', p), false)
})

test('números e booleanos', () => {
  assert.equal(decodeParam('?n=14', 'n', int(2, 100), 9), 14)
  assert.equal(decodeParam('?n=1', 'n', int(2, 100), 9), 9)
  assert.equal(decodeParam('?n=abc', 'n', int(2, 100), 9), 9)
  assert.equal(decodeParam('?n=1.5', 'n', num(0, 10), 2), 1.5)
  assert.equal(decodeParam('?y=5', 'y', numOf([1, 2, 5]), 2), 5)
  assert.equal(decodeParam('?y=3', 'y', numOf([1, 2, 5]), 2), 2)
  assert.equal(decodeParam('?v=1', 'v', bool, false), true)
  assert.equal(decodeParam('?v=0', 'v', bool, true), false)
  assert.equal(decodeParam('?v=yes', 'v', bool, true), true)
})

test('texto, data, janela, lista e opcional', () => {
  assert.equal(decodeParam('?b=VALE3.SA', 'b', text(), 'X'), 'VALE3.SA')
  assert.equal(decodeParam('?b=%3Cscript%3E', 'b', text(), 'X'), 'X')
  assert.equal(decodeParam('?d=2026-12-01', 'd', date, ''), '2026-12-01')
  assert.deepEqual(decodeParam('?w=2022-07-01..2026-10-30', 'w', range, null), { a: '2022-07-01', b: '2026-10-30' })
  assert.equal(decodeParam('?w=2026-10-30..2022-07-01', 'w', range, null), null)
  assert.equal(decodeParam('?w=2022-13-01..2026-10-30', 'w', range, null), null)
  assert.deepEqual(decodeParam('?c=PETR4,VALE3', 'c', list(text(), 5), []), ['PETR4', 'VALE3'])
  assert.deepEqual(decodeParam('?c=PETR4,<x>', 'c', list(text(), 5), ['A']), ['A'])
  assert.deepEqual(decodeParam('?c=a,b,c', 'c', list(text(), 2), ['A']), ['A'])
  assert.equal(decodeParam('?s=-', 's', opt(text()), 'X'), null)
  assert.equal(decodeParam('?s=AB', 's', opt(text()), null), 'AB')
})

test('encodeParam omite o padrão', () => {
  assert.equal(encodeParam(oneOf(['1A', '2A']), '2A', '2A'), null)
  assert.equal(encodeParam(oneOf(['1A', '2A']), '1A', '2A'), '1A')
  assert.equal(encodeParam(range, null, null), null)
  assert.equal(encodeParam(range, { a: '2022-07-01', b: '2026-10-30' }, null), '2022-07-01..2026-10-30')
  assert.equal(encodeParam(list(text()), ['A', 'B'], ['A', 'B']), null)
  assert.equal(encodeParam(bool, true, false), '1')
  assert.equal(encodeParam(opt(text()), null, 'X'), '-')
})

test('ida e volta (encode → decode)', () => {
  const cases = [[oneOf(['d', 'w', 'm']), 'w'], [int(0, 99), 42], [num(), 0.125], [bool, false], [range, { a: '2020-01-02', b: '2021-03-04' }], [list(text()), ['^BVSP', 'VALE3.SA']], [opt(text()), null]]
  for (const [c, v] of cases) assert.deepEqual(c.dec(c.enc(v)), v)
})

test('mergeSearch mantém outros parâmetros, remove nulos e deixa vírgulas legíveis', () => {
  assert.equal(mergeSearch('?ga_debug=1&p=2A', { p: '5A', w: '2022-07-01..2026-10-30' }), '?ga_debug=1&p=5A&w=2022-07-01..2026-10-30')
  assert.equal(mergeSearch('?p=5A', { p: null }), '')
  assert.equal(mergeSearch('', { c: 'A,B' }), '?c=A,B')
  assert.equal(mergeSearch('?a=1', { b: '' }), '?a=1')
})

test('flags e rec', () => {
  const f = flags(['R', 'F', 'D'])
  assert.deepEqual(decodeParam('?k=R,D', 'k', f, null), { R: true, F: false, D: true })
  assert.deepEqual(decodeParam('?k=-', 'k', f, null), { R: false, F: false, D: false })
  assert.equal(decodeParam('?k=R,X', 'k', f, null), null)
  assert.equal(f.enc({ R: true, F: false, D: true }), 'R,D')
  const r = rec(['S', 'K', 'call'])
  assert.deepEqual(decodeParam('?o=S:30.5,K:31,call:f', 'o', r, null), { S: 30.5, K: 31, call: false })
  assert.equal(decodeParam('?o=Z:1', 'o', r, null), null)
  assert.equal(r.enc({ S: 30.5, call: true }), 'S:30.5,call:t')
  assert.equal(r.enc({}), '-')
  assert.equal(encodeParam(r, {}, {}), null)
})
