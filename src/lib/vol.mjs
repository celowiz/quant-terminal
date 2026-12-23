// Motor matemático da função VCONE (Cone e Regimes de Volatilidade).
// Módulo puro (.mjs) sem dependências de React/Next para testes com `node --test`.

export const ANNUALIZATION = 252
export const VOL_WINDOWS = [10, 21, 63, 126, 252]
export const EWMA_LAMBDA = 0.94
export const VOL_HORIZONS = ['2A', '5A', '10A', 'MAX']
export const VOL_ESTIMATORS = ['cc', 'pk', 'gk']

export const VOL_DEFAULTS = {
  horizon: '5A',
  estimator: 'cc',
  window: 21,
  lambda: EWMA_LAMBDA,
}

const SQRT_252 = Math.sqrt(ANNUALIZATION)
const PK_DENOM = 4 * Math.LN2
const GK_COEFF = 2 * Math.LN2 - 1

/** Quantil com interpolação linear (equivalente a numpy.percentile(..., method='linear')). */
export function quantile(values, p) {
  if (!values || !values.length) return null
  const s = [...values].sort((a, b) => a - b)
  if (s.length === 1) return s[0]
  const clamped = Math.max(0, Math.min(1, p))
  const pos = clamped * (s.length - 1)
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return s[lo]
  return s[lo] + (pos - lo) * (s[hi] - s[lo])
}

/** Verifica se a série tem barras OHLC válidas (ao menos 20% das barras com High > Low). */
export function hasValidOhlc(rows) {
  if (!rows || !rows.length) return false
  let valid = 0
  let nonFlat = 0
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (
      r &&
      Number.isFinite(r.open) && r.open > 0 &&
      Number.isFinite(r.high) && r.high > 0 &&
      Number.isFinite(r.low) && r.low > 0 &&
      Number.isFinite(r.close) && r.close > 0 &&
      r.high >= r.low
    ) {
      valid++
      if (r.high > r.low) nonFlat++
    }
  }
  return valid >= Math.max(10, Math.floor(rows.length * 0.5)) && nonFlat / rows.length >= 0.2
}

/**
 * Volatilidade realizada Close-to-Close anualizada (%) em janela móvel de `window` retornos logarítmicos.
 * Usa desvio-padrão amostral (denominador w - 1).
 * Alinhado a `rows`: índice i usa retornos de i - window + 1 até i (requer rows[i - window] .. rows[i]).
 */
export function rollingCloseToClose(rows, window) {
  const n = rows.length
  const out = new Array(n).fill(null)
  if (window < 2 || n <= window) return out

  const rets = new Array(n).fill(null)
  for (let i = 1; i < n; i++) {
    const prev = rows[i - 1]?.close
    const cur = rows[i]?.close
    if (Number.isFinite(prev) && prev > 0 && Number.isFinite(cur) && cur > 0) {
      rets[i] = Math.log(cur / prev)
    }
  }

  for (let i = window; i < n; i++) {
    let sum = 0
    let ok = true
    for (let j = i - window + 1; j <= i; j++) {
      if (rets[j] == null) { ok = false; break }
      sum += rets[j]
    }
    if (!ok) continue
    const mean = sum / window
    let sq = 0
    for (let j = i - window + 1; j <= i; j++) {
      const d = rets[j] - mean
      sq += d * d
    }
    out[i] = Math.sqrt((sq / (window - 1)) * ANNUALIZATION) * 100
  }
  return out
}

/**
 * Estimador de Parkinson (1980) baseado na amplitude High-Low, anualizado (%).
 * sigma = sqrt(252 / (4 * w * ln 2) * sum(ln(H/L)^2)) * 100
 */
export function rollingParkinson(rows, window) {
  const n = rows.length
  const out = new Array(n).fill(null)
  if (window < 1 || n < window) return out

  const hlSq = new Array(n).fill(null)
  for (let i = 0; i < n; i++) {
    const h = rows[i]?.high
    const l = rows[i]?.low
    if (Number.isFinite(h) && h > 0 && Number.isFinite(l) && l > 0 && h >= l) {
      const u = Math.log(h / l)
      hlSq[i] = u * u
    }
  }

  for (let i = window - 1; i < n; i++) {
    let sum = 0
    let ok = true
    for (let j = i - window + 1; j <= i; j++) {
      if (hlSq[j] == null) { ok = false; break }
      sum += hlSq[j]
    }
    if (!ok) continue
    out[i] = Math.sqrt((ANNUALIZATION / (PK_DENOM * window)) * sum) * 100
  }
  return out
}

/**
 * Estimador de Garman-Klass (1980) usando OHLC, anualizado (%).
 * v_t = 0.5 * ln(H/L)^2 - (2*ln(2) - 1) * ln(C/O)^2
 * sigma = sqrt(252 * max(0, mean(v_t))) * 100
 */
export function rollingGarmanKlass(rows, window) {
  const n = rows.length
  const out = new Array(n).fill(null)
  if (window < 1 || n < window) return out

  const terms = new Array(n).fill(null)
  for (let i = 0; i < n; i++) {
    const r = rows[i]
    if (
      r &&
      Number.isFinite(r.open) && r.open > 0 &&
      Number.isFinite(r.high) && r.high > 0 &&
      Number.isFinite(r.low) && r.low > 0 &&
      Number.isFinite(r.close) && r.close > 0 &&
      r.high >= r.low
    ) {
      const hl = Math.log(r.high / r.low)
      const co = Math.log(r.close / r.open)
      terms[i] = 0.5 * hl * hl - GK_COEFF * co * co
    }
  }

  for (let i = window - 1; i < n; i++) {
    let sum = 0
    let ok = true
    for (let j = i - window + 1; j <= i; j++) {
      if (terms[j] == null) { ok = false; break }
      sum += terms[j]
    }
    if (!ok) continue
    const meanVar = Math.max(0, sum / window)
    out[i] = Math.sqrt(meanVar * ANNUALIZATION) * 100
  }
  return out
}

/**
 * Volatilidade EWMA (RiskMetrics, lambda = 0.94 por padrão), anualizada (%).
 * Inicializa var_1 = r_1^2 e atualiza var_t = lambda * var_{t-1} + (1 - lambda) * r_t^2.
 */
export function ewmaVol(rows, lambda = EWMA_LAMBDA) {
  const n = rows.length
  const out = new Array(n).fill(null)
  if (n < 2) return out

  let variance = null
  for (let i = 1; i < n; i++) {
    const prev = rows[i - 1]?.close
    const cur = rows[i]?.close
    if (!(Number.isFinite(prev) && prev > 0 && Number.isFinite(cur) && cur > 0)) {
      continue
    }
    const r = Math.log(cur / prev)
    const r2 = r * r
    variance = variance == null ? r2 : lambda * variance + (1 - lambda) * r2
    out[i] = Math.sqrt(variance) * SQRT_252 * 100
  }
  return out
}

/** Classifica um nível de volatilidade em regime com base nos percentis P25, P75 e P90. */
export function classifyRegime(value, thresholds) {
  if (value == null || !Number.isFinite(value) || !thresholds) return null
  const { p25, p75, p90 } = thresholds
  if (p25 == null || p75 == null || p90 == null) return null
  if (value < p25) return 'low'
  if (value <= p75) return 'normal'
  if (value <= p90) return 'elevated'
  return 'extreme'
}

function lastNonNull(arr, indices) {
  for (let k = indices.length - 1; k >= 0; k--) {
    const v = arr[indices[k]]
    if (v != null && Number.isFinite(v)) return v
  }
  return null
}

/**
 * Calcula todo o pacote de Cone e Regimes de Volatilidade sobre a série histórica.
 * As janelas móveis e o EWMA são aquecidos no histórico completo antes do recorte `from`.
 */
export function computeVolBundle(rows, opts = {}) {
  const estimator = VOL_ESTIMATORS.includes(opts.estimator) ? opts.estimator : VOL_DEFAULTS.estimator
  const activeWindow = VOL_WINDOWS.includes(opts.activeWindow) ? opts.activeWindow : VOL_DEFAULTS.window
  const lambda = Number.isFinite(opts.lambda) && opts.lambda > 0 && opts.lambda < 1 ? opts.lambda : EWMA_LAMBDA
  const from = opts.from || '0000'

  if (!rows || rows.length < 15) return null

  const indices = []
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].time >= from) indices.push(i)
  }
  if (!indices.length) return null

  const sliceRows = indices.map(i => rows[i])
  const hasOhlc = hasValidOhlc(sliceRows)
  const ohlcFallback = !hasOhlc && (estimator === 'pk' || estimator === 'gk')
  const effectiveEstimator = ohlcFallback ? 'cc' : estimator

  // Séries completas (aquecidas no histórico todo)
  const ccByW = {}
  const pkByW = {}
  const gkByW = {}
  for (const w of VOL_WINDOWS) {
    ccByW[w] = rollingCloseToClose(rows, w)
    pkByW[w] = hasOhlc ? rollingParkinson(rows, w) : null
    gkByW[w] = hasOhlc ? rollingGarmanKlass(rows, w) : null
  }
  const ewmaFull = ewmaVol(rows, lambda)

  const activeMap = effectiveEstimator === 'pk' ? pkByW : effectiveEstimator === 'gk' ? gkByW : ccByW

  // Cone de volatilidade por janela sobre o recorte
  const cone = VOL_WINDOWS.map(w => {
    const arr = activeMap[w]
    const vals = []
    for (let k = 0; k < indices.length; k++) {
      const v = arr[indices[k]]
      if (v != null && Number.isFinite(v)) vals.push(v)
    }
    const current = lastNonNull(arr, indices)
    const ccCurrent = lastNonNull(ccByW[w], indices)
    const pkCurrent = pkByW[w] ? lastNonNull(pkByW[w], indices) : null
    const gkCurrent = gkByW[w] ? lastNonNull(gkByW[w], indices) : null

    if (!vals.length) {
      return {
        window: w,
        n: 0,
        min: null,
        p10: null,
        p25: null,
        p50: null,
        p75: null,
        p90: null,
        max: null,
        current,
        percentileRank: null,
        deltaVsMedian: null,
        ccCurrent,
        pkCurrent,
        gkCurrent,
      }
    }
    const sorted = [...vals].sort((a, b) => a - b)
    const min = sorted[0]
    const max = sorted[sorted.length - 1]
    const p10 = quantile(sorted, 0.10)
    const p25 = quantile(sorted, 0.25)
    const p50 = quantile(sorted, 0.50)
    const p75 = quantile(sorted, 0.75)
    const p90 = quantile(sorted, 0.90)

    let percentileRank = null
    if (current != null) {
      let le = 0
      for (let j = 0; j < sorted.length; j++) {
        if (sorted[j] <= current) le++
      }
      percentileRank = (le / sorted.length) * 100
    }
    const deltaVsMedian = current != null && p50 != null ? current - p50 : null

    return {
      window: w,
      n: sorted.length,
      min,
      p10,
      p25,
      p50,
      p75,
      p90,
      max,
      current,
      percentileRank,
      deltaVsMedian,
      ccCurrent,
      pkCurrent,
      gkCurrent,
    }
  })

  const activeCone = cone.find(c => c.window === activeWindow) || cone[1]
  const thresholds = {
    p25: activeCone?.p25 ?? null,
    p50: activeCone?.p50 ?? null,
    p75: activeCone?.p75 ?? null,
    p90: activeCone?.p90 ?? null,
  }

  // Série temporal recortada com classificação de regime
  const counts = { low: 0, normal: 0, elevated: 0, extreme: 0 }
  let totalRegimeDays = 0
  const series = indices.map(i => {
    const activeVal = activeMap[activeWindow][i]
    const regime = classifyRegime(activeVal, thresholds)
    if (regime) {
      counts[regime]++
      totalRegimeDays++
    }
    return {
      time: rows[i].time,
      v10: activeMap[10][i],
      v21: activeMap[21][i],
      v63: activeMap[63][i],
      v126: activeMap[126][i],
      v252: activeMap[252][i],
      active: activeVal,
      ewma: ewmaFull[i],
      regime,
    }
  })

  const pcts = {
    low: totalRegimeDays ? (counts.low / totalRegimeDays) * 100 : 0,
    normal: totalRegimeDays ? (counts.normal / totalRegimeDays) * 100 : 0,
    elevated: totalRegimeDays ? (counts.elevated / totalRegimeDays) * 100 : 0,
    extreme: totalRegimeDays ? (counts.extreme / totalRegimeDays) * 100 : 0,
  }

  const ewmaCurrent = lastNonNull(ewmaFull, indices)
  const currentVol = activeCone?.current ?? null
  const currentRegime = classifyRegime(currentVol, thresholds)
  const c21 = cone.find(c => c.window === 21)
  const c252 = cone.find(c => c.window === 252)
  const termRatio = c21?.current != null && c252?.current != null && c252.current > 0
    ? c21.current / c252.current
    : null
  const termStructure = termRatio == null
    ? null
    : termRatio > 1.05
      ? 'inverted'
      : termRatio < 0.95
        ? 'contango'
        : 'flat'

  return {
    cone,
    series,
    thresholds,
    regimeStats: {
      currentRegime,
      counts,
      pcts,
      totalDays: totalRegimeDays,
    },
    summary: {
      firstDate: rows[indices[0]].time,
      lastDate: rows[indices[indices.length - 1]].time,
      totalBars: indices.length,
      hasOhlc,
      ohlcFallback,
      estimator,
      effectiveEstimator,
      activeWindow,
      lambda,
      currentVol,
      currentPercentile: activeCone?.percentileRank ?? null,
      currentDeltaVsMedian: activeCone?.deltaVsMedian ?? null,
      ewmaCurrent,
      ccCurrent: activeCone?.ccCurrent ?? null,
      pkCurrent: activeCone?.pkCurrent ?? null,
      gkCurrent: activeCone?.gkCurrent ?? null,
      termRatio,
      termStructure,
    },
  }
}
