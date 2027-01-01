import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyCoin,
  friendlyLabel,
  parseMetaAndCtxs,
  parseCandles,
  computeChartStats,
  priceDecimals,
  filterAndSortMarkets,
  candleWindow,
} from './hype.mjs'

test('classifyCoin separates crypto, HIP-3 commodities, indices and equities', () => {
  assert.equal(classifyCoin('BTC'), 'crypto')
  assert.equal(classifyCoin('xyz:BRENTOIL', 'xyz'), 'commodities')
  assert.equal(classifyCoin('xyz:CL', 'xyz'), 'commodities')
  assert.equal(classifyCoin('xyz:GOLD', 'xyz'), 'commodities')
  assert.equal(classifyCoin('xyz:XYZ100', 'xyz'), 'indices')
  assert.equal(classifyCoin('xyz:SP500', 'xyz'), 'indices')
  assert.equal(classifyCoin('xyz:NVDA', 'xyz'), 'equities')
  assert.equal(classifyCoin('hyna:BTC', 'hyna'), 'crypto')
  assert.equal(friendlyLabel('xyz:BRENTOIL'), 'Brent Crude')
  assert.equal(friendlyLabel('xyz:UNKNOWN'), 'UNKNOWN')
})

test('parseMetaAndCtxs normalizes prices, OI USD, 24h change and annualized funding, skipping delisted', () => {
  const meta = {
    universe: [
      { name: 'xyz:BRENTOIL', szDecimals: 2, maxLeverage: 20 },
      { name: 'xyz:WHEAT', szDecimals: 2, maxLeverage: 5, isDelisted: true },
    ],
  }
  const ctxs = [
    { markPx: '94.50', prevDayPx: '90.00', midPx: '94.48', oraclePx: '94.45', dayNtlVlm: '105000000', openInterest: '1000000', funding: '0.0001' },
    { markPx: '6.30', prevDayPx: '6.30', dayNtlVlm: '0', openInterest: '0', funding: '0' },
  ]
  const res = parseMetaAndCtxs(meta, ctxs, 'xyz', 'XYZ')
  assert.equal(res.length, 1)
  assert.equal(res[0].coin, 'xyz:BRENTOIL')
  assert.equal(res[0].isHip3, true)
  assert.equal(res[0].cat, 'commodities')
  assert.ok(Math.abs(res[0].ch24 - 5) < 1e-9)
  assert.ok(Math.abs(res[0].ch24Abs - 4.5) < 1e-9)
  assert.equal(res[0].oiUsd, 94500000)
  assert.ok(Math.abs(res[0].fundingAnn - (0.0001 * 24 * 365 * 100)) < 1e-6)
})

test('parseCandles sorts, deduplicates and filters invalid bars', () => {
  const raw = [
    { t: 1700000060000, o: '91', h: '93', l: '90.5', c: '92.5', v: '120', n: 10 },
    { t: 1700000000000, o: '90', h: '91.2', l: '89.8', c: '91', v: '80', n: 8 },
    { t: 1700000060000, o: '91', h: '94', l: '90.5', c: '93.5', v: '150', n: 12 },
    { t: null, o: 'bad', h: '1', l: '1', c: '1' },
  ]
  const bars = parseCandles(raw)
  assert.equal(bars.length, 2)
  assert.equal(bars[0].t, 1700000000)
  assert.equal(bars[1].c, 93.5)
})

test('computeChartStats extracts high/low times and change vs previous close', () => {
  const bars = [
    { t: 100, o: 90, h: 91, l: 89.5, c: 90.5, v: 10, n: 1 },
    { t: 200, o: 90.5, h: 94.15, l: 90.2, c: 94.1, v: 20, n: 2 },
  ]
  const st = computeChartStats(bars, 90.45, 94.27)
  assert.equal(st.last, 94.27)
  assert.equal(st.prev, 90.45)
  assert.equal(st.high, 94.15)
  assert.equal(st.highTime, 200)
  assert.equal(st.low, 89.5)
  assert.equal(st.lowTime, 100)
  assert.ok(Math.abs(st.change - (94.27 - 90.45)) < 1e-9)
  assert.equal(st.totalVol, 30)
})

test('filterAndSortMarkets and candleWindow respect filters and 5000-candle cap', () => {
  const ms = [
    { coin: 'BTC', sym: 'BTC', label: 'Bitcoin', dexName: 'Perp', cat: 'crypto', isHip3: false, vol24h: 2e9, oiUsd: 1e9, ch24: -2, fundingAnn: 5 },
    { coin: 'xyz:BRENTOIL', sym: 'BRENTOIL', label: 'Brent Crude', dexName: 'XYZ', cat: 'commodities', isHip3: true, vol24h: 1e8, oiUsd: 1.7e8, ch24: 4.2, fundingAnn: 12 },
  ]
  assert.equal(filterAndSortMarkets(ms, { cat: 'commodities' }).length, 1)
  assert.equal(filterAndSortMarkets(ms, { query: 'brent' })[0].coin, 'xyz:BRENTOIL')
  assert.equal(filterAndSortMarkets(ms, { sort: 'ch24' })[0].coin, 'xyz:BRENTOIL')

  const now = 1_800_000_000_000
  const w = candleWindow('1M', '1m', now)
  assert.ok(now - w.startTime <= 4800 * 60e3)
  assert.equal(priceDecimals(94.27), 3)
  assert.equal(priceDecimals(47167), 1)
})
