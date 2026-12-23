// Matemática pura do POPT (Portfolio Optimizer & Efficient Frontier).
// Sem dependências externas, módulo ES puro (.mjs) para testes diretos com node --test.

export const POPT_DEFAULTS = {
  tickers: ['SPY', 'QQQ', 'IWM', 'TLT', 'GC=F'],
  horizon: '2A',
  model: 'ms',
  rf: 4,
  benchmark: 'SPY',
  view: 'perf',
}

export const POPT_PRESETS = [
  {
    id: 'us',
    en: 'US Multi-Asset',
    pt: 'Multiativos EUA',
    tickers: ['SPY', 'QQQ', 'IWM', 'TLT', 'GC=F'],
    benchmark: 'SPY',
    rf: 4,
  },
  {
    id: 'br',
    en: 'Brazil Blue Chips',
    pt: 'Blue Chips Brasil',
    tickers: ['PETR4.SA', 'VALE3.SA', 'ITUB4.SA', 'WEGE3.SA', 'B3SA3.SA', 'BBAS3.SA'],
    benchmark: '^BVSP',
    rf: 10.5,
  },
  {
    id: 'global',
    en: 'Global ETFs & Macro',
    pt: 'ETFs Globais e Macro',
    tickers: ['SPY', 'QQQ', 'TLT', 'EEM', 'EWZ', 'GC=F', 'BTC-USD'],
    benchmark: 'SPY',
    rf: 4,
  },
  {
    id: 'tech',
    en: 'US Large Caps',
    pt: 'Large Caps EUA',
    tickers: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'JPM', 'BRK-B'],
    benchmark: 'SPY',
    rf: 4,
  },
]

export const TRADING_DAYS = 252

function dot(a, b) {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

function matVec(M, v) {
  const n = M.length
  const out = new Array(n)
  for (let i = 0; i < n; i++) {
    let s = 0
    const row = M[i]
    for (let j = 0; j < n; j++) s += row[j] * v[j]
    out[i] = s
  }
  return out
}

/** Projeção euclidiana exata no simplex Δ = { w >= 0, sum(w) = 1 } (Duchi et al., 2008). */
export function projectSimplex(v) {
  const n = v.length
  const u = [...v].sort((a, b) => b - a)
  let cssv = 0
  let rho = -1
  for (let i = 0; i < n; i++) {
    cssv += u[i]
    const t = (cssv - 1) / (i + 1)
    if (u[i] - t > 0) rho = i
  }
  const theta = (u.slice(0, rho + 1).reduce((s, x) => s + x, 0) - 1) / (rho + 1)
  const out = new Array(n)
  let sum = 0
  for (let i = 0; i < n; i++) {
    out[i] = Math.max(0, v[i] - theta)
    sum += out[i]
  }
  if (sum > 0) {
    for (let i = 0; i < n; i++) out[i] /= sum
  }
  return out
}

/**
 * Projeção euclidiana em { y >= 0 : a^T y = 1 } onde pelo menos um a_i > 0.
 * Resolve sum_i a_i * max(0, v_i - nu * a_i) = 1 por bisseção exata em nu.
 */
function projectWeightedHyperplane(v, a) {
  const n = v.length
  const evalSum = (nu) => {
    let s = 0
    for (let i = 0; i < n; i++) {
      const yi = v[i] - nu * a[i]
      if (yi > 0) s += a[i] * yi
    }
    return s
  }
  // Encontra intervalo [lo, hi] tal que evalSum(lo) >= 1 >= evalSum(hi)
  // Note: evalSum(nu) é estritamente decrescente quando > 0.
  let lo = 0
  let hi = 0
  for (let i = 0; i < n; i++) {
    if (a[i] > 0) {
      const z = v[i] / a[i]
      if (z > hi) hi = z
      if (z < lo) lo = z
    }
  }
  let step = 1
  while (evalSum(lo) < 1 && step < 1e12) {
    lo -= step
    step *= 2
  }
  step = 1
  while (evalSum(hi) > 1 && step < 1e12) {
    hi += step
    step *= 2
  }
  for (let it = 0; it < 80; it++) {
    const mid = 0.5 * (lo + hi)
    if (evalSum(mid) > 1) lo = mid
    else hi = mid
  }
  const nu = 0.5 * (lo + hi)
  const out = new Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.max(0, v[i] - nu * a[i])
  return out
}

/** Maior autovalor de matriz simétrica positiva semi-definida (iteração de potência + fallback norma ∞). */
function spectralNorm(cov) {
  const n = cov.length
  let infNorm = 0
  for (let i = 0; i < n; i++) {
    let rs = 0
    for (let j = 0; j < n; j++) rs += Math.abs(cov[i][j])
    if (rs > infNorm) infNorm = rs
  }
  if (infNorm === 0) return 1
  let v = new Array(n).fill(1 / Math.sqrt(n))
  let lam = infNorm
  for (let it = 0; it < 40; it++) {
    const mv = matVec(cov, v)
    const norm = Math.sqrt(dot(mv, mv))
    if (norm < 1e-18) return infNorm
    lam = dot(v, mv)
    v = mv.map(x => x / norm)
  }
  return Math.max(lam * 1.01, 1e-12)
}

/**
 * Alinha séries de preços por interseção exata de datas (>= fromDate) e calcula retornos diários simples.
 * @param {Array<Array<{time: string, close: number}>>} seriesList
 * @param {string} [fromDate]
 */
export function alignPriceSeries(seriesList, fromDate = '') {
  const n = seriesList.length
  if (n < 2) return null
  const maps = seriesList.map(rows => {
    const m = new Map()
    for (const r of rows || []) {
      if (r && r.time && Number.isFinite(r.close) && r.close > 0 && (!fromDate || r.time >= fromDate)) {
        m.set(r.time, r.close)
      }
    }
    return m
  })
  // Interseção de datas ordenada cronologicamente
  const firstDates = [...maps[0].keys()].sort()
  const dates = []
  for (const d of firstDates) {
    let ok = true
    for (let k = 1; k < n; k++) {
      if (!maps[k].has(d)) { ok = false; break }
    }
    if (ok) dates.push(d)
  }
  if (dates.length < 30) return null
  const prices = Array.from({ length: n }, (_, k) => dates.map(d => maps[k].get(d)))
  const T = dates.length - 1
  const returns = new Array(T)
  for (let t = 0; t < T; t++) {
    const row = new Array(n)
    for (let k = 0; k < n; k++) {
      row[k] = prices[k][t + 1] / prices[k][t] - 1
    }
    returns[t] = row
  }
  return { dates, prices, returns }
}

/** Estima vetor de retornos médios anualizados, matriz de covariância anualizada e matriz de correlação. */
export function estimateMoments(returns) {
  const T = returns.length
  const n = returns[0].length
  const mean = new Array(n).fill(0)
  for (let t = 0; t < T; t++) {
    const r = returns[t]
    for (let i = 0; i < n; i++) mean[i] += r[i]
  }
  for (let i = 0; i < n; i++) mean[i] /= T

  const cov = Array.from({ length: n }, () => new Array(n).fill(0))
  const denom = Math.max(1, T - 1)
  for (let t = 0; t < T; t++) {
    const r = returns[t]
    for (let i = 0; i < n; i++) {
      const di = r[i] - mean[i]
      for (let j = i; j < n; j++) {
        cov[i][j] += di * (r[j] - mean[j])
      }
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      const v = (cov[i][j] / denom) * TRADING_DAYS
      cov[i][j] = v
      cov[j][i] = v
    }
  }

  const mu = mean.map(m => m * TRADING_DAYS)
  const vols = cov.map((row, i) => Math.sqrt(Math.max(0, row[i])))
  const corr = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => {
      if (i === j) return 1
      const d = vols[i] * vols[j]
      return d > 0 ? Math.max(-1, Math.min(1, cov[i][j] / d)) : 0
    }),
  )
  return { mu, cov, corr, vols }
}

/** Métricas completas de uma carteira (pesos, retorno, vol, Sharpe, contribuição ao risco, razão de diversificação). */
export function portfolioStats(weights, mu, cov, rf = 0) {
  const n = weights.length
  const sw = matVec(cov, weights)
  const variance = Math.max(0, dot(weights, sw))
  const vol = Math.sqrt(variance)
  const ret = dot(weights, mu)
  const sharpe = vol > 1e-12 ? (ret - rf) / vol : 0
  const riskContrib = new Array(n)
  let weightedVolSum = 0
  for (let i = 0; i < n; i++) {
    riskContrib[i] = variance > 1e-18 ? (weights[i] * sw[i]) / variance : 1 / n
    weightedVolSum += weights[i] * Math.sqrt(Math.max(0, cov[i][i]))
  }
  const divRatio = vol > 1e-12 ? weightedVolSum / vol : 1
  return { weights, ret, vol, sharpe, riskContrib, divRatio }
}

/**
 * Resolve min_{w in Δ} 0.5 * w^T Σ w - gamma * μ^T w via FISTA com restart adaptativo.
 * Quando gamma = 0, obtém a carteira de Mínima Variância Global.
 */
export function solveMeanVariance(mu, cov, gamma = 0, w0 = null, maxIters = 5000, tol = 1e-12) {
  const n = mu.length
  const L = spectralNorm(cov)
  const step = 1 / L
  let w = w0 ? [...w0] : new Array(n).fill(1 / n)
  let y = [...w]
  let t = 1

  for (let it = 0; it < maxIters; it++) {
    const Sy = matVec(cov, y)
    const grad = new Array(n)
    for (let i = 0; i < n; i++) grad[i] = Sy[i] - gamma * mu[i]
    const cand = new Array(n)
    for (let i = 0; i < n; i++) cand[i] = y[i] - step * grad[i]
    const wNext = projectSimplex(cand)

    let maxDiff = 0
    let restartDot = 0
    for (let i = 0; i < n; i++) {
      const diff = wNext[i] - w[i]
      if (Math.abs(diff) > maxDiff) maxDiff = Math.abs(diff)
      restartDot += (y[i] - wNext[i]) * diff
    }

    if (restartDot > 0) {
      // Restart adaptativo (O'Donoghue & Candès 2015)
      t = 1
      y = [...wNext]
    } else {
      const tNext = 0.5 * (1 + Math.sqrt(1 + 4 * t * t))
      const beta = (t - 1) / tNext
      const yNext = new Array(n)
      for (let i = 0; i < n; i++) yNext[i] = wNext[i] + beta * (wNext[i] - w[i])
      t = tNext
      y = yNext
    }
    w = wNext
    if (maxDiff < tol) break
  }
  return w
}

/** Carteira de Mínima Variância (long-only). */
export function solveMinVariance(cov, maxIters = 5000) {
  const zeros = new Array(cov.length).fill(0)
  return solveMeanVariance(zeros, cov, 0, null, maxIters)
}

/**
 * Carteira de Máximo Índice de Sharpe (long-only) via transformação convexa de Cornuejols-Tütüncü:
 * min_{y >= 0} 0.5 * y^T Σ y  s.a.  (μ - rf·1)^T y = 1,  w* = y* / sum(y*).
 */
export function solveMaxSharpe(mu, cov, rf = 0, maxIters = 6000) {
  const n = mu.length
  const excess = mu.map(m => m - rf)
  let maxExcess = -Infinity
  let bestIdx = 0
  for (let i = 0; i < n; i++) {
    if (excess[i] > maxExcess) {
      maxExcess = excess[i]
      bestIdx = i
    }
  }
  if (maxExcess <= 1e-10) {
    // Nenhum ativo supera rf: escolhe o ativo/carteira menos negativa ao longo da fronteira
    const mvW = solveMinVariance(cov)
    const mvS = portfolioStats(mvW, mu, cov, rf)
    const singleW = new Array(n).fill(0)
    singleW[bestIdx] = 1
    const singleS = portfolioStats(singleW, mu, cov, rf)
    return singleS.sharpe > mvS.sharpe ? singleW : mvW
  }

  // Inicialização viável: concentra no ativo de maior excesso de retorno
  let y = new Array(n).fill(0)
  y[bestIdx] = 1 / maxExcess
  let z = [...y]
  let t = 1
  const L = spectralNorm(cov)
  const step = 1 / L

  for (let it = 0; it < maxIters; it++) {
    const Sz = matVec(cov, z)
    const cand = new Array(n)
    for (let i = 0; i < n; i++) cand[i] = z[i] - step * Sz[i]
    const yNext = projectWeightedHyperplane(cand, excess)

    let maxDiff = 0
    let restartDot = 0
    for (let i = 0; i < n; i++) {
      const diff = yNext[i] - y[i]
      if (Math.abs(diff) > maxDiff) maxDiff = Math.abs(diff)
      restartDot += (z[i] - yNext[i]) * diff
    }

    if (restartDot > 0) {
      t = 1
      z = [...yNext]
    } else {
      const tNext = 0.5 * (1 + Math.sqrt(1 + 4 * t * t))
      const beta = (t - 1) / tNext
      const zNext = new Array(n)
      for (let i = 0; i < n; i++) zNext[i] = yNext[i] + beta * (yNext[i] - y[i])
      t = tNext
      z = zNext
    }
    y = yNext
    if (maxDiff < 1e-12) break
  }

  const sumY = y.reduce((s, x) => s + x, 0)
  if (!(sumY > 0)) return solveMinVariance(cov)
  return y.map(x => x / sumY)
}

/**
 * Carteira Risk Parity / Equal Risk Contribution (Griveau-Billion, Richard & Roncalli, 2013).
 * Coordenada cíclica (CCD) sobre min_{x > 0} 0.5 x^T Σ x - (1/N) sum ln(x_i).
 */
export function solveRiskParity(cov, maxIters = 1000, tol = 1e-13) {
  const n = cov.length
  const b = 1 / n
  // Inicialização por inverso da volatilidade
  const x = new Array(n)
  for (let i = 0; i < n; i++) {
    const diag = cov[i][i]
    x[i] = diag > 1e-16 ? 1 / Math.sqrt(diag) : 1
  }

  for (let it = 0; it < maxIters; it++) {
    let maxDiff = 0
    for (let i = 0; i < n; i++) {
      const diag = cov[i][i]
      if (diag <= 1e-18) continue
      let cross = 0
      const row = cov[i]
      for (let j = 0; j < n; j++) {
        if (j !== i) cross += row[j] * x[j]
      }
      const xNew = (-cross + Math.sqrt(cross * cross + 4 * diag * b)) / (2 * diag)
      const diff = Math.abs(xNew - x[i]) / Math.max(1e-12, x[i])
      if (diff > maxDiff) maxDiff = diff
      x[i] = xNew
    }
    if (maxDiff < tol) break
  }

  const sumX = x.reduce((s, v) => s + v, 0)
  return sumX > 0 ? x.map(v => v / sumX) : new Array(n).fill(1 / n)
}

/**
 * Traça a Fronteira Eficiente de Markowitz da Mínima Variância até o ativo de maior retorno.
 * Usa varredura logarítmica de gamma com warm-start e remove pontos redundantes.
 */
export function computeEfficientFrontier(mu, cov, rf = 0, nPoints = 48) {
  const n = mu.length
  const mvW = solveMinVariance(cov)
  const mv = portfolioStats(mvW, mu, cov, rf)
  const pts = [mv]

  // Escala típica de gamma baseada na variância e spread de retornos
  const maxMu = Math.max(...mu)
  const minMu = Math.min(...mu)
  const spread = Math.max(1e-4, maxMu - minMu)
  const avgVar = cov.reduce((s, row, i) => s + row[i], 0) / n
  const gBase = avgVar / spread

  let w = mvW
  for (let k = 0; k < nPoints; k++) {
    const frac = k / Math.max(1, nPoints - 1)
    const gamma = gBase * Math.pow(10, -2.5 + 5.2 * frac)
    w = solveMeanVariance(mu, cov, gamma, w, 3000, 1e-11)
    const st = portfolioStats(w, mu, cov, rf)
    const prev = pts[pts.length - 1]
    if (st.ret > prev.ret + 1e-6 || st.vol > prev.vol + 1e-6) {
      pts.push(st)
    }
  }

  // Garante o extremo superior (100% no ativo de maior retorno)
  let bestIdx = 0
  for (let i = 1; i < n; i++) if (mu[i] > mu[bestIdx]) bestIdx = i
  const topW = new Array(n).fill(0)
  topW[bestIdx] = 1
  const topSt = portfolioStats(topW, mu, cov, rf)
  const last = pts[pts.length - 1]
  if (topSt.ret > last.ret + 1e-5) pts.push(topSt)

  return pts.sort((a, b) => a.vol - b.vol)
}

/** Calcula drawdown máximo (em %, valor <= 0) de uma série de NAV. */
export function maxDrawdownPct(navValues) {
  let peak = -Infinity
  let mdd = 0
  for (const v of navValues) {
    if (v > peak) peak = v
    if (peak > 0) {
      const dd = (v / peak - 1) * 100
      if (dd < mdd) mdd = dd
    }
  }
  return mdd
}

/**
 * Simula evolução histórica de NAV (base 100) com rebalanceamento mensal no primeiro pregão do mês.
 */
export function simulatePortfolioNav(dates, returns, weights) {
  const n = weights.length
  let hold = [...weights]
  let nav = 100
  const series = [{ time: dates[0], value: 100 }]
  const vals = [100]

  for (let t = 0; t < returns.length; t++) {
    const r = returns[t]
    let pr = 0
    for (let i = 0; i < n; i++) pr += hold[i] * r[i]
    nav *= 1 + pr
    if (1 + pr > 1e-12) {
      for (let i = 0; i < n; i++) hold[i] = (hold[i] * (1 + r[i])) / (1 + pr)
    }
    const dPrev = dates[t]
    const dCur = dates[t + 1]
    if (dCur.slice(0, 7) !== dPrev.slice(0, 7)) {
      hold = [...weights]
    }
    series.push({ time: dCur, value: nav })
    vals.push(nav)
  }

  const totalReturn = nav - 100
  const mdd = maxDrawdownPct(vals)
  return { series, totalReturn, mdd }
}

/** Alinha uma série de benchmark (base 100) às datas da carteira (forward-fill se houver feriado distinto). */
export function alignBenchmarkNav(dates, benchRows) {
  if (!benchRows || !benchRows.length || !dates.length) return null
  const sorted = [...benchRows].filter(r => r && Number.isFinite(r.close) && r.close > 0).sort((a, b) => a.time.localeCompare(b.time))
  if (!sorted.length) return null
  let ptr = 0
  while (ptr + 1 < sorted.length && sorted[ptr + 1].time <= dates[0]) ptr++
  if (sorted[ptr].time > dates[0]) return null
  const base = sorted[ptr].close
  const series = []
  const vals = []
  for (const d of dates) {
    while (ptr + 1 < sorted.length && sorted[ptr + 1].time <= d) ptr++
    const v = (sorted[ptr].close / base) * 100
    series.push({ time: d, value: v })
    vals.push(v)
  }
  return { series, totalReturn: vals[vals.length - 1] - 100, mdd: maxDrawdownPct(vals) }
}

/**
 * Pipeline completo de otimização para POPT.
 */
export function computePortfolioOptimization({ tickers, seriesList, benchRows = null, fromDate = '', rfPct = 4 }) {
  const aligned = alignPriceSeries(seriesList, fromDate)
  if (!aligned) return null
  const { dates, returns } = aligned
  const n = tickers.length
  const rf = rfPct / 100
  const { mu, cov, corr, vols } = estimateMoments(returns)

  const mvW = solveMinVariance(cov)
  const msW = solveMaxSharpe(mu, cov, rf)
  const rpW = solveRiskParity(cov)
  const eqW = new Array(n).fill(1 / n)

  const models = {
    mv: { ...portfolioStats(mvW, mu, cov, rf), ...simulatePortfolioNav(dates, returns, mvW) },
    ms: { ...portfolioStats(msW, mu, cov, rf), ...simulatePortfolioNav(dates, returns, msW) },
    rp: { ...portfolioStats(rpW, mu, cov, rf), ...simulatePortfolioNav(dates, returns, rpW) },
    eq: { ...portfolioStats(eqW, mu, cov, rf), ...simulatePortfolioNav(dates, returns, eqW) },
  }

  const frontier = computeEfficientFrontier(mu, cov, rf, 48)
  const assets = tickers.map((ticker, i) => ({
    ticker,
    ret: mu[i],
    vol: vols[i],
    sharpe: vols[i] > 1e-12 ? (mu[i] - rf) / vols[i] : 0,
  }))
  const benchmark = benchRows ? alignBenchmarkNav(dates, benchRows) : null

  return {
    tickers,
    from: dates[0],
    to: dates[dates.length - 1],
    obs: returns.length,
    rf,
    mu,
    cov,
    corr,
    vols,
    assets,
    frontier,
    models,
    benchmark,
  }
}
