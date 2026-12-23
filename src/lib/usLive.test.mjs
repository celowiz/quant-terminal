import { test } from 'node:test'
import assert from 'node:assert/strict'
import { usPeriod, usTransformed, ecoUsFill, econUsAdd } from './usLive.mjs'

test('usPeriod: formatos da agenda', () => {
  assert.equal(usPeriod('November 2026'), '2026-11')
  assert.equal(usPeriod('11/2026'), '2026-11')
  assert.equal(usPeriod('Industries, Corporate Profits, State GDP, and State Personal Income, 3rd Quarter 2026'), '2026-Q3')
  assert.equal(usPeriod('4th Quarter and Year 2026'), '2026-Q4')
  assert.equal(usPeriod('19/12/2026'), '2026-12-19')
  assert.equal(usPeriod('something else'), null)
  assert.equal(usPeriod(null), null)
})

const fred = {
  HSN1F: [['2026-08-01', 665], ['2026-09-01', 615], ['2026-10-01', 632], ['2026-11-01', 562]],
  RSAFS: [['2026-09-01', 100], ['2026-10-01', 101], ['2026-11-01', 101.0101]],
  ICSA: [['2026-12-05', 195000], ['2026-12-12', 181000], ['2026-12-19', 200000]],
  PCEPILFE: Array.from({ length: 15 }, (_, i) => { const m = 9 + i; return [`${2025 + Math.floor((m - 1) / 12)}-${String(((m - 1) % 12) + 1).padStart(2, '0')}-01`, 100 + i] }),
}
const nhs = { country: 'US', time: '2026-12-23T12:00-03:00', series: 'HSN1F', period: 'November 2026', actual: null, prior: 701 }

test('ECO: vendas de casas novas — realizado 562 e anterior revisado 632, só depois da hora', () => {
  assert.equal(ecoUsFill([nhs], fred, Date.parse('2026-12-23T11:59-03:00')).events[0].actual, null)
  assert.equal(ecoUsFill([nhs], fred, Date.parse('2026-12-23T11:59-03:00')).events[0].prior, 701)
  const r = ecoUsFill([nhs], fred, Date.parse('2026-12-23T12:10-03:00'))
  assert.equal(r.events[0].actual, 562)
  assert.equal(r.events[0].prior, 632)
  assert.equal(r.filled, 1); assert.equal(r.revised, 1)
})

test('ECO: sem o mês na série, fica como está', () => {
  const old = { HSN1F: fred.HSN1F.slice(0, 3) }
  const r = ecoUsFill([nhs], old, Date.parse('2026-12-23T12:10-03:00'))
  assert.equal(r.events[0].actual, null)
  assert.equal(r.events[0].prior, 632)
})

test('transformações: var. mensal, pedidos semanais em mil, 12 meses', () => {
  assert.equal(Math.round(usTransformed(fred.RSAFS, 'RSAFS')['2026-11'] * 100) / 100, 0.01)
  assert.equal(usTransformed(fred.ICSA, 'fred:ICSA')['2026-12-19'], 200)
  const ev = [{ country: 'US', time: '2026-12-24T10:30-03:00', series: 'fred:ICSA', period: '19/12/2026', actual: null, prior: 181 }]
  const r = ecoUsFill(ev, fred, Date.parse('2026-12-24T10:31-03:00'))
  assert.equal(r.events[0].actual, 200)
  // Brasil e séries não acompanhadas não mudam
  const br = [{ country: 'BR', time: '2026-12-23T09:00-03:00', series: 'ipca15', period: '12/2026', actual: null }]
  assert.equal(ecoUsFill(br, fred, Date.now()).events[0], br[0])
})

test('ECON: acrescenta vendas de casas novas depois do PIB quando falta no retrato', () => {
  const s = [{ id: 'GDPC1', country: 'US' }, { id: 'DGS10', country: 'US' }]
  const out = econUsAdd(s, { HSN1F: fred.HSN1F }, { HSN1F: { freq: 'M', after: 'GDPC1' } })
  assert.deepEqual(out.map(x => x.id), ['GDPC1', 'HSN1F', 'DGS10'])
  assert.equal(econUsAdd(out, { HSN1F: fred.HSN1F }, { HSN1F: { freq: 'M', after: 'GDPC1' } }).length, 3)
})
