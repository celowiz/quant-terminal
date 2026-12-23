import test from 'node:test'
import assert from 'node:assert/strict'
import {
  projectSimplex,
  alignPriceSeries,
  estimateMoments,
  portfolioStats,
  solveMinVariance,
  solveMaxSharpe,
  solveRiskParity,
  computeEfficientFrontier,
  maxDrawdownPct,
  simulatePortfolioNav,
  alignBenchmarkNav,
  computePortfolioOptimization,
} from './port.mjs'

const approx = (a, b, tol = 1e-6, msg = '') => {
  assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${a} ≈ ${b} (diff ${Math.abs(a - b)} > ${tol})`)
}

test('projectSimplex: non-negative and sums to 1', () => {
  const cases = [
    [0.2, 0.3, 0.5],
    [-1, 2, 0.5],
    [10, 10, 10],
    [-5, -2, -3],
    [0, 0, 0, 0],
  ]
  for (const v of cases) {
    const p = projectSimplex(v)
    assert.equal(p.length, v.length)
    for (const x of p) assert.ok(x >= -1e-12)
    approx(p.reduce((s, x) => s + x, 0), 1, 1e-10)
  }
  const p2 = projectSimplex([0.8, 0.8, -0.5])
  approx(p2[0], 0.5, 1e-9)
  approx(p2[1], 0.5, 1e-9)
  approx(p2[2], 0, 1e-9)
})

test('solveMinVariance: matches closed-form 2-asset solution', () => {
  // 2 assets: sigma1 = 0.2, sigma2 = 0.1, rho = 0
  // w1* = var2 / (var1 + var2) = 0.01 / 0.05 = 0.2, w2* = 0.8
  const cov = [
    [0.04, 0],
    [0, 0.01],
  ]
  const w = solveMinVariance(cov)
  approx(w[0], 0.2, 1e-7, 'w1')
  approx(w[1], 0.8, 1e-7, 'w2')
})

test('solveMinVariance: achieves lower or equal variance than any single asset or 1/N', () => {
  const cov = [
    [0.04, 0.012, -0.004, 0.005],
    [0.012, 0.09, -0.006, 0.009],
    [-0.004, -0.006, 0.0225, 0.002],
    [0.005, 0.009, 0.002, 0.03],
  ]
  const mu = [0.09, 0.14, 0.04, 0.07]
  const wMv = solveMinVariance(cov)
  const stMv = portfolioStats(wMv, mu, cov, 0.03)
  const stEq = portfolioStats([0.25, 0.25, 0.25, 0.25], mu, cov, 0.03)
  assert.ok(stMv.vol <= stEq.vol + 1e-9)
  for (let i = 0; i < 4; i++) {
    assert.ok(stMv.vol <= Math.sqrt(cov[i][i]) + 1e-9)
    assert.ok(wMv[i] >= -1e-12)
  }
  approx(wMv.reduce((s, x) => s + x, 0), 1, 1e-9)
})

test('solveMaxSharpe: beats or equals every frontier point and single asset', () => {
  const cov = [
    [0.04, 0.015, -0.005],
    [0.015, 0.09, -0.003],
    [-0.005, -0.003, 0.0225],
  ]
  const mu = [0.10, 0.16, 0.05]
  const rf = 0.03
  const wMs = solveMaxSharpe(mu, cov, rf)
  const stMs = portfolioStats(wMs, mu, cov, rf)
  approx(wMs.reduce((s, x) => s + x, 0), 1, 1e-9)
  for (const x of wMs) assert.ok(x >= -1e-12)

  const frontier = computeEfficientFrontier(mu, cov, rf, 50)
  for (const p of frontier) {
    assert.ok(stMs.sharpe >= p.sharpe - 1e-6, `Max Sharpe ${stMs.sharpe} < frontier ${p.sharpe}`)
  }
  // Check closed-form interior tangency for uncorrelated diagonal case
  const diagCov = [
    [0.04, 0],
    [0, 0.09],
  ]
  const diagMu = [0.08, 0.13]
  const diagRf = 0.02
  // Unconstrained tangency w ~ Sigma^-1 (mu - rf) = [0.06/0.04, 0.11/0.09] = [1.5, 1.2222...]
  const wDiag = solveMaxSharpe(diagMu, diagCov, diagRf)
  const exp0 = 1.5 / (1.5 + 11 / 9)
  approx(wDiag[0], exp0, 1e-6, 'diag tangency w0')
  approx(wDiag[1], 1 - exp0, 1e-6, 'diag tangency w1')
})

test('solveRiskParity: equalizes risk contributions to 1/N', () => {
  const cov = [
    [0.04, 0.012, -0.004, 0.008],
    [0.012, 0.09, -0.006, 0.015],
    [-0.004, -0.006, 0.0225, 0.001],
    [0.008, 0.015, 0.001, 0.0625],
  ]
  const mu = [0.08, 0.12, 0.04, 0.10]
  const wRp = solveRiskParity(cov)
  const st = portfolioStats(wRp, mu, cov, 0.03)
  approx(wRp.reduce((s, x) => s + x, 0), 1, 1e-10)
  for (let i = 0; i < 4; i++) {
    assert.ok(wRp[i] > 0)
    approx(st.riskContrib[i], 0.25, 1e-8, `RC[${i}]`)
  }
  assert.ok(st.divRatio >= 1)
})

test('computeEfficientFrontier: monotone volatility and return from min-var to max-return asset', () => {
  const cov = [
    [0.02, 0.005, 0.002],
    [0.005, 0.05, 0.01],
    [0.002, 0.01, 0.10],
  ]
  const mu = [0.05, 0.10, 0.18]
  const fr = computeEfficientFrontier(mu, cov, 0.03, 40)
  assert.ok(fr.length >= 10)
  for (let i = 1; i < fr.length; i++) {
    assert.ok(fr[i].vol >= fr[i - 1].vol - 1e-8)
    assert.ok(fr[i].ret >= fr[i - 1].ret - 1e-6)
  }
  approx(fr[fr.length - 1].ret, 0.18, 1e-6)
})

test('alignPriceSeries, estimateMoments, simulatePortfolioNav, maxDrawdownPct, full pipeline', () => {
  const dates = []
  const start = new Date(Date.UTC(2024, 0, 2))
  for (let i = 0; i < 80; i++) {
    const d = new Date(start.getTime() + i * 86400000)
    dates.push(d.toISOString().slice(0, 10))
  }
  const s1 = dates.map((time, i) => ({ time, close: 100 * Math.pow(1.001, i) * (1 + 0.01 * Math.sin(i)) }))
  const s2 = dates.map((time, i) => ({ time, close: 50 * Math.pow(1.0005, i) * (1 + 0.015 * Math.cos(i * 0.7)) }))
  const s3 = dates.map((time, i) => ({ time, close: 200 * Math.pow(1.0002, i) * (1 - 0.008 * Math.sin(i * 0.9)) }))

  const aligned = alignPriceSeries([s1, s2, s3])
  assert.ok(aligned)
  assert.equal(aligned.dates.length, 80)
  assert.equal(aligned.returns.length, 79)

  const mom = estimateMoments(aligned.returns)
  assert.equal(mom.mu.length, 3)
  assert.equal(mom.corr.length, 3)
  for (let i = 0; i < 3; i++) approx(mom.corr[i][i], 1, 1e-12)

  const sim = simulatePortfolioNav(aligned.dates, aligned.returns, [0.4, 0.3, 0.3])
  assert.equal(sim.series.length, 80)
  approx(sim.series[0].value, 100, 1e-12)
  assert.ok(sim.mdd <= 0)

  approx(maxDrawdownPct([100, 120, 90, 110]), -25, 1e-10)

  const bench = alignBenchmarkNav(aligned.dates, s1)
  assert.ok(bench)
  approx(bench.series[0].value, 100, 1e-12)

  const res = computePortfolioOptimization({
    tickers: ['A', 'B', 'C'],
    seriesList: [s1, s2, s3],
    benchRows: s1,
    rfPct: 4,
  })
  assert.ok(res)
  assert.equal(res.obs, 79)
  assert.ok(res.models.ms.sharpe >= res.models.mv.sharpe - 1e-6)
  assert.ok(res.models.mv.vol <= res.models.eq.vol + 1e-6)
  for (const rc of res.models.rp.riskContrib) approx(rc, 1 / 3, 1e-6)
})
