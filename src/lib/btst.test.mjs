import test from 'node:test'
import assert from 'node:assert/strict'
import { runBacktest, normalizeParams, holdingDays, BTST_DEFAULTS } from './btst.mjs'

function makeBars(closes, startIso = '2024-01-01') {
  const start = Date.parse(startIso + 'T00:00:00Z')
  return closes.map((c, i) => {
    const d = new Date(start + i * 86400000).toISOString().slice(0, 10)
    return { time: d, open: c, high: c * 1.01, low: c * 0.99, close: c }
  })
}

test('holdingDays calcula diferença exata em dias corridos', () => {
  assert.equal(holdingDays('2024-01-01', '2024-01-11'), 10)
  assert.equal(holdingDays('2024-01-01', '2024-01-01'), 0)
  assert.equal(holdingDays('2024-01-10', '2024-01-01'), 0)
})

test('normalizeParams aplica limites e defaults por estratégia', () => {
  assert.deepEqual(normalizeParams('sma'), BTST_DEFAULTS.params.sma)
  assert.deepEqual(normalizeParams('sma', [1, 999]), [2, 400])
  assert.deepEqual(normalizeParams('didi', [3, 8, 20]), [3, 8, 20])
  assert.deepEqual(normalizeParams('rsi', [14, 1, 99]), [14, 5, 95])
  assert.deepEqual(normalizeParams('mom', [500, 1]), [250, 2])
})

test('SMA crossover: sem look-ahead bias e retorno exato em tendência de alta', () => {
  // 10 barras de aquecimento estáveis em 100, depois alta constante
  const closes = [100, 100, 100, 100, 100, 102, 104, 106, 108, 110, 112, 114]
  const bars = makeBars(closes)
  const res = runBacktest(bars, { strategy: 'sma', params: [2, 4], costBps: 0, mode: 'long' })
  assert.ok(res)
  assert.equal(res.equityCurve[0].value, 100)
  assert.equal(res.bhCurve[0].value, 100)
  // Na barra 5 (close=102), SMA2=101 > SMA4=100.5 -> entra comprado em 102 e captura 102 -> 114
  assert.equal(res.trades.length, 1)
  assert.equal(res.trades[0].side, 'LONG')
  assert.equal(res.trades[0].entryPrice, 102)
  assert.equal(res.trades[0].exitPrice, 114)
  assert.equal(res.trades[0].open, true)
  const expectedFinal = 100 * (114 / 102)
  assert.ok(Math.abs(res.last.strategy - expectedFinal) < 1e-9)
  assert.ok(Math.abs(res.last.bh - 114) < 1e-9)
  // Sem NaN nem Infinity em nenhum KPI
  for (const v of Object.values(res.metrics)) {
    if (v != null) assert.ok(Number.isFinite(v))
  }
})

test('Custo de transação (bps) reduz patrimônio final conforme giro', () => {
  const closes = [100, 100, 100, 100, 105, 110, 100, 90, 95, 105, 115]
  const bars = makeBars(closes)
  const r0 = runBacktest(bars, { strategy: 'sma', params: [2, 3], costBps: 0, mode: 'long' })
  const r50 = runBacktest(bars, { strategy: 'sma', params: [2, 3], costBps: 50, mode: 'long' })
  assert.ok(r0 && r50)
  assert.ok(r0.trades.length >= 1)
  assert.ok(r50.last.strategy < r0.last.strategy)
})

test('Long/Short gera operações SHORT em queda e supera Long-only em tendência de baixa', () => {
  const closes = [100, 100, 100, 100, 98, 96, 94, 92, 90, 88, 86, 84]
  const bars = makeBars(closes)
  const rLong = runBacktest(bars, { strategy: 'sma', params: [2, 4], costBps: 0, mode: 'long' })
  const rLs = runBacktest(bars, { strategy: 'sma', params: [2, 4], costBps: 0, mode: 'ls' })
  assert.ok(rLong && rLs)
  assert.equal(rLong.trades.length, 0)
  assert.equal(rLong.last.strategy, 100)
  assert.equal(rLs.trades.length, 1)
  assert.equal(rLs.trades[0].side, 'SHORT')
  assert.ok(rLs.last.strategy > 100)
  assert.ok(rLs.last.bh < 100)
})

test('Agulhada do Didi (3/8/20) gera sinal altista quando Curta > 0 e Longa < 0', () => {
  const closes = [
    ...Array(25).fill(100),
    101, 102, 104, 106, 109, 112, 115, 118, 120, 123,
    120, 116, 112, 108, 104, 100, 96, 93, 90, 88,
  ]
  const bars = makeBars(closes)
  const res = runBacktest(bars, { strategy: 'didi', params: [3, 8, 20], costBps: 0, mode: 'ls' })
  assert.ok(res)
  assert.ok(res.trades.some(t => t.side === 'LONG'))
  assert.ok(res.trades.some(t => t.side === 'SHORT'))
  assert.ok(res.metrics.maxDrawdown <= 0)
})

test('RSI Mean Reversion compra em sobrevenda e vende em sobrecompra', () => {
  // Queda forte para RSI < 30 seguida de forte recuperação para RSI > 70
  const closes = [
    100, 99, 98, 97, 96, 94, 92, 90, 87, 84, 81, 78, 75, 72, 69, 66,
    70, 75, 81, 88, 96, 105, 115, 125, 135, 145, 155,
  ]
  const bars = makeBars(closes)
  const res = runBacktest(bars, { strategy: 'rsi', params: [14, 30, 70], costBps: 0, mode: 'long' })
  assert.ok(res)
  assert.ok(res.trades.length >= 1)
  assert.equal(res.trades[0].side, 'LONG')
  assert.ok(res.trades[0].returnPct > 0)
})

test('Donchian Breakout (mom) entra no rompimento de máxima anterior sem look-ahead', () => {
  // 10 barras estáveis em 100 (high=101, low=99), depois rompe para 105 e continua subindo
  const closes = [
    100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
    105, 108, 112, 115, 118, 110, 104, 98, 95,
  ]
  const bars = makeBars(closes)
  const res = runBacktest(bars, { strategy: 'mom', params: [5, 3], costBps: 0, mode: 'long' })
  assert.ok(res)
  assert.equal(res.trades.length, 1)
  assert.equal(res.trades[0].entryPrice, 105)
  assert.equal(res.trades[0].open, false)
})

test('Casos extremos: série curta retorna null e zero operações não produz NaN/Infinity', () => {
  assert.equal(runBacktest([], {}), null)
  assert.equal(runBacktest(makeBars([100, 101]), {}), null)
  // Série plana: nenhuma operação
  const flat = makeBars(Array(30).fill(100))
  const res = runBacktest(flat, { strategy: 'sma', params: [5, 10], costBps: 5 })
  assert.ok(res)
  assert.equal(res.metrics.tradeCount, 0)
  assert.equal(res.metrics.winRate, null)
  assert.equal(res.metrics.profitFactor, null)
  assert.equal(res.metrics.sharpe, null)
  assert.equal(res.metrics.sortino, null)
  assert.equal(res.metrics.totalReturn, 0)
  assert.equal(res.metrics.maxDrawdown, 0)
})
