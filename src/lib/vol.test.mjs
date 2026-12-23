import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ANNUALIZATION,
  EWMA_LAMBDA,
  VOL_WINDOWS,
  quantile,
  hasValidOhlc,
  rollingCloseToClose,
  rollingParkinson,
  rollingGarmanKlass,
  ewmaVol,
  classifyRegime,
  computeVolBundle,
} from './vol.mjs'

function makeSyntheticRows(n, { flat = false } = {}) {
  const rows = []
  let price = 100
  const start = Date.UTC(2020, 0, 2)
  for (let i = 0; i < n; i++) {
    const dt = new Date(start + i * 86400000).toISOString().slice(0, 10)
    // Deterministic oscillatory returns
    const ret = 0.012 * Math.sin(i * 0.37) + 0.008 * Math.cos(i * 0.13)
    const prev = price
    price = prev * Math.exp(ret)
    const open = flat ? price : prev * Math.exp(ret * 0.25)
    const hiBase = Math.max(open, price)
    const loBase = Math.min(open, price)
    const spread = flat ? 0 : 0.007 + 0.004 * Math.abs(Math.sin(i * 0.21))
    const high = flat ? price : hiBase * (1 + spread)
    const low = flat ? price : loBase * (1 - spread)
    rows.push({ time: dt, open, high, low, close: price, volume: 100000 })
  }
  return rows
}

test('quantile matches linear interpolation on sorted and unsorted arrays', () => {
  assert.equal(quantile([], 0.5), null)
  assert.equal(quantile([42], 0.25), 42)
  const arr = [40, 10, 50, 20, 30]
  assert.equal(quantile(arr, 0), 10)
  assert.equal(quantile(arr, 0.25), 20)
  assert.equal(quantile(arr, 0.5), 30)
  assert.equal(quantile(arr, 0.75), 40)
  assert.equal(quantile(arr, 1), 50)
  assert.ok(Math.abs(quantile([10, 20, 30, 40], 0.25) - 17.5) < 1e-12)
})

test('hasValidOhlc distinguishes real OHLC from close-only series', () => {
  assert.equal(hasValidOhlc(makeSyntheticRows(50)), true)
  assert.equal(hasValidOhlc(makeSyntheticRows(50, { flat: true })), false)
  assert.equal(hasValidOhlc([]), false)
})

test('rollingCloseToClose computes exact annualized sample std of log returns', () => {
  // Alternating +1% / -1% log returns
  const rows = []
  let p = 100
  for (let i = 0; i <= 10; i++) {
    if (i > 0) p = p * Math.exp(i % 2 === 1 ? 0.01 : -0.01)
    rows.push({ time: `2024-01-${String(i + 1).padStart(2, '0')}`, open: p, high: p, low: p, close: p })
  }
  const v = rollingCloseToClose(rows, 10)
  assert.equal(v[9], null)
  // 5 values of +0.01 and 5 values of -0.01 => mean = 0, sum sq = 10 * 1e-4, sample var = (10/9)*1e-4
  const expected = Math.sqrt((10 / 9) * 1e-4 * ANNUALIZATION) * 100
  assert.ok(Math.abs(v[10] - expected) < 1e-12)
})

test('rollingParkinson matches exact closed-form formula', () => {
  // Constant H/L = exp(0.02) on every bar
  const rows = Array.from({ length: 10 }, (_, i) => ({
    time: `2024-01-${String(i + 1).padStart(2, '0')}`,
    open: 100,
    high: 100 * Math.exp(0.02),
    low: 100,
    close: 100 * Math.exp(0.01),
  }))
  const v = rollingParkinson(rows, 5)
  assert.equal(v[3], null)
  const expected = Math.sqrt((ANNUALIZATION / (4 * Math.LN2)) * (0.02 * 0.02)) * 100
  assert.ok(Math.abs(v[4] - expected) < 1e-12)
  assert.ok(Math.abs(v[9] - expected) < 1e-12)
})

test('rollingGarmanKlass matches exact closed-form formula', () => {
  const hl = 0.03
  const co = 0.01
  const rows = Array.from({ length: 10 }, (_, i) => ({
    time: `2024-01-${String(i + 1).padStart(2, '0')}`,
    open: 100,
    high: 100 * Math.exp(hl),
    low: 100,
    close: 100 * Math.exp(co),
  }))
  const v = rollingGarmanKlass(rows, 5)
  assert.equal(v[3], null)
  const term = 0.5 * hl * hl - (2 * Math.LN2 - 1) * co * co
  const expected = Math.sqrt(term * ANNUALIZATION) * 100
  assert.ok(Math.abs(v[4] - expected) < 1e-12)
})

test('ewmaVol follows RiskMetrics recursion exactly', () => {
  const rets = [0.01, -0.02, 0.015, -0.005]
  let p = 100
  const rows = [{ time: '2024-01-01', open: p, high: p, low: p, close: p }]
  for (let i = 0; i < rets.length; i++) {
    p = p * Math.exp(rets[i])
    rows.push({ time: `2024-01-0${i + 2}`, open: p, high: p, low: p, close: p })
  }
  const ev = ewmaVol(rows, EWMA_LAMBDA)
  assert.equal(ev[0], null)
  let v = rets[0] ** 2
  assert.ok(Math.abs(ev[1] - Math.sqrt(v * ANNUALIZATION) * 100) < 1e-12)
  for (let i = 1; i < rets.length; i++) {
    v = EWMA_LAMBDA * v + (1 - EWMA_LAMBDA) * rets[i] ** 2
    assert.ok(Math.abs(ev[i + 1] - Math.sqrt(v * ANNUALIZATION) * 100) < 1e-12)
  }
})

test('classifyRegime assigns thresholds accurately', () => {
  const th = { p25: 15, p50: 20, p75: 25, p90: 35 }
  assert.equal(classifyRegime(14.99, th), 'low')
  assert.equal(classifyRegime(15, th), 'normal')
  assert.equal(classifyRegime(25, th), 'normal')
  assert.equal(classifyRegime(25.01, th), 'elevated')
  assert.equal(classifyRegime(35, th), 'elevated')
  assert.equal(classifyRegime(35.01, th), 'extreme')
  assert.equal(classifyRegime(null, th), null)
})

test('computeVolBundle builds monotonic cone percentiles and falls back gracefully on close-only series', () => {
  const rows = makeSyntheticRows(600)
  const bundle = computeVolBundle(rows, { estimator: 'gk', activeWindow: 21 })
  assert.ok(bundle)
  assert.equal(bundle.cone.length, VOL_WINDOWS.length)
  assert.equal(bundle.summary.hasOhlc, true)
  assert.equal(bundle.summary.ohlcFallback, false)
  assert.equal(bundle.summary.effectiveEstimator, 'gk')

  for (const row of bundle.cone) {
    assert.ok(row.n > 0)
    assert.ok(row.min <= row.p10 + 1e-12)
    assert.ok(row.p10 <= row.p25 + 1e-12)
    assert.ok(row.p25 <= row.p50 + 1e-12)
    assert.ok(row.p50 <= row.p75 + 1e-12)
    assert.ok(row.p75 <= row.p90 + 1e-12)
    assert.ok(row.p90 <= row.max + 1e-12)
    assert.ok(row.percentileRank >= 0 && row.percentileRank <= 100)
    assert.ok(row.pkCurrent != null && row.gkCurrent != null && row.ccCurrent != null)
  }

  const pctSum = Object.values(bundle.regimeStats.pcts).reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(pctSum - 100) < 1e-9)

  // Close-only series fallback
  const flatRows = makeSyntheticRows(400, { flat: true })
  const flatBundle = computeVolBundle(flatRows, { estimator: 'pk', activeWindow: 21 })
  assert.ok(flatBundle)
  assert.equal(flatBundle.summary.hasOhlc, false)
  assert.equal(flatBundle.summary.ohlcFallback, true)
  assert.equal(flatBundle.summary.effectiveEstimator, 'cc')
  assert.equal(flatBundle.summary.pkCurrent, null)
  assert.equal(flatBundle.summary.gkCurrent, null)
  assert.ok(flatBundle.summary.ccCurrent != null)
})
