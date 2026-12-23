import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeLivePoints, mergeSidraPoints, econBrLive, ecstBrLive, econSgsLive, ecoBrFill } from './brLive.mjs'

test('mergeLivePoints: acrescenta o mês novo, corrige o último e não volta no tempo', () => {
  const base = [['2026-10-01', 0.32], ['2026-11-01', 0.22]]
  assert.deepEqual(mergeLivePoints(base, [['2026-11-01', 0.22], ['2026-12-01', 0.67]]), [['2026-10-01', 0.32], ['2026-11-01', 0.22], ['2026-12-01', 0.67]])
  assert.deepEqual(mergeLivePoints(base, [['2026-09-01', 0.7]]), base)
  assert.deepEqual(mergeLivePoints(base, [['2026-12-01', null], ['x', 1]]), base)
  assert.deepEqual(mergeLivePoints(base, null), base)
})

test('mergeSidraPoints', () => {
  const base = [['202611', 'novembro 2026', 0.22]]
  assert.deepEqual(mergeSidraPoints(base, [['202612', 'dezembro 2026', 0.67]]), [['202611', 'novembro 2026', 0.22], ['202612', 'dezembro 2026', 0.67]])
})

const br = { sgs: { '7478': [['2026-11-01', 0.22], ['2026-12-01', 0.67]], '433': [['2026-11-01', 0.36]] },
  sidra: { ipca15: [['202611', 'novembro 2026', 0.22], ['202612', 'dezembro 2026', 0.67]], ipca15_12m: [['202611', 'novembro 2026', 4.64], ['202612', 'dezembro 2026', 5.08]] } }

test('econBrLive: monta IPCA-15 mensal e 12 meses logo depois do IPCA quando o retrato não os tem', () => {
  const series = [{ id: 'SGS433', country: 'BR', points: [['2026-11-01', 0.36]] }, { id: 'SGS13522', country: 'BR', points: [['2026-11-01', 4.82]] },
    { id: 'SGS189', country: 'BR', points: [['2026-11-01', 1.24]] }, { id: 'FEDFUNDS', country: 'US', points: [] }]
  const out = econBrLive(series, br)
  assert.deepEqual(out.map(s => s.id), ['SGS433', 'SGS13522', 'SGS7478', 'IPCA15_12M', 'SGS189', 'FEDFUNDS'])
  assert.deepEqual(out[2].points.at(-1), ['2026-12-01', 0.67])
  assert.deepEqual(out[3].points.at(-1), ['2026-12-01', 5.08])
  assert.equal(econBrLive(series, null).length, 4)
})

test('econBrLive: com o retrato já atualizado, só mescla', () => {
  const series = [{ id: 'SGS13522', country: 'BR', points: [] }, { id: 'SGS7478', country: 'BR', points: [['2026-11-01', 0.22]] },
    { id: 'IPCA15_12M', country: 'BR', points: [['2026-11-01', 4.64]] }]
  const out = econBrLive(series, br)
  assert.deepEqual(out.map(s => s.id), ['SGS13522', 'SGS7478', 'IPCA15_12M'])
  assert.deepEqual(out[1].points.at(-1), ['2026-12-01', 0.67])
  assert.deepEqual(out[2].points.at(-1), ['2026-12-01', 5.08])
})

test('ECST: SIDRA e SGS ao vivo', () => {
  const ec = ecstBrLive({ sidra: [{ id: 'ipca15', points: [['202611', 'novembro 2026', 0.22]] }] }, br)
  assert.deepEqual(ec.sidra.find(s => s.id === 'ipca15').points.at(-1), ['202612', 'dezembro 2026', 0.67])
  assert.deepEqual(ec.sidra.find(s => s.id === 'ipca15_12m').points.at(-1), ['202612', 'dezembro 2026', 5.08])
  const en = econSgsLive({ series: [{ id: 'SGS7478', country: 'BR', points: [['2026-11-01', 0.22]] }] }, br)
  assert.deepEqual(en.series[0].points.at(-1), ['2026-12-01', 0.67])
})

test('ECO: realizado do IPCA-15 só depois da hora da divulgação', () => {
  const ev = [{ country: 'BR', time: '2026-12-23T09:00-03:00', series: 'ipca15', period: '12/2026', actual: null, prior: 0.22 }]
  const before = ecoBrFill(ev, br, Date.parse('2026-12-23T08:59-03:00'))
  assert.equal(before.filled, 0)
  const after = ecoBrFill(ev, br, Date.parse('2026-12-23T10:30-03:00'))
  assert.equal(after.filled, 1)
  assert.equal(after.events[0].actual, 0.67)
  assert.equal(after.events[0].live, true)
  // sem o período na série: continua vazio
  const old = { ...br, sidra: { ipca15: [['202611', 'novembro 2026', 0.22]] } }
  assert.equal(ecoBrFill(ev, old, Date.parse('2026-12-23T10:30-03:00')).filled, 0)
  // já preenchido pelo retrato: não mexe
  assert.equal(ecoBrFill([{ ...ev[0], actual: 0.67 }], br, Date.parse('2026-12-23T10:30-03:00')).filled, 0)
})

test('ECO: IBC-Br usa o mês da divulgação menos 2; INPC pelo nome', () => {
  const b2 = { sgs: { '24364': [['2026-10-01', 0.12], ['2026-11-01', 0.3]], '188': [['2026-11-01', 0.41]] } }
  const r = ecoBrFill([{ country: 'BR', time: '2027-01-18T09:00-03:00', series: 'sgs:24364', period: '11/2026', actual: null, prior: 0.12 },
    { country: 'BR', time: '2026-12-11T09:00-03:00', series: null, event: 'INPC consumer prices', event_pt: 'Índice Nacional de Preços ao Consumidor', period: '11/2026', actual: null, prior: null }],
    b2, Date.parse('2027-01-18T12:00-03:00'))
  assert.equal(r.events[0].actual, 0.3)
  assert.equal(r.events[1].actual, 0.41)
})
