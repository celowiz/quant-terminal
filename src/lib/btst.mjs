// Motor de backtest client-side da função BTST (Backtest de Estratégias).
// Módulo puro (.mjs) para ser testado com `node --test` sem bundler.
// Sem look-ahead bias: sinais calculados no fechamento da barra i são executados no fechamento
// da barra i e capturam o retorno da barra i → i+1, descontando custo de transação no giro.

import { sma, rsiWilder, didiIndex, drawdownSeries } from './didi.mjs'

export const BTST_DEFAULTS = {
  strategy: 'sma',
  period: '2A',
  tf: 'd',
  mode: 'long',
  costBps: 5,
  params: {
    sma: [20, 50],
    didi: [3, 8, 20],
    rsi: [14, 30, 70],
    mom: [20, 10],
  },
}

export const BTST_STRATEGIES = ['sma', 'didi', 'rsi', 'mom']

/** Desvio-padrão amostral (n - 1). Retorna null se n < 2 ou não finito. */
export function sampleStd(arr) {
  if (!arr || arr.length < 2) return null
  let sum = 0
  for (let i = 0; i < arr.length; i++) sum += arr[i]
  const mean = sum / arr.length
  let ss = 0
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - mean
    ss += d * d
  }
  const v = Math.sqrt(ss / (arr.length - 1))
  return Number.isFinite(v) ? v : null
}

/** Número de dias corridos entre duas datas YYYY-MM-DD. */
export function holdingDays(fromIso, toIso) {
  if (!fromIso || !toIso) return 0
  const a = Date.parse(fromIso.slice(0, 10) + 'T00:00:00Z')
  const b = Date.parse(toIso.slice(0, 10) + 'T00:00:00Z')
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0
  return Math.max(0, Math.round((b - a) / 86400000))
}

/** Normaliza e limita parâmetros por estratégia. */
export function normalizeParams(strategy, raw) {
  const def = BTST_DEFAULTS.params[strategy] || BTST_DEFAULTS.params.sma
  const arr = Array.isArray(raw) ? raw : []
  const clamp = (v, lo, hi, fb) => {
    const n = Math.round(Number(v))
    if (!Number.isFinite(n)) return fb
    return Math.max(lo, Math.min(hi, n))
  }
  if (strategy === 'sma') {
    const fast = clamp(arr[0], 2, 200, def[0])
    const slow = clamp(arr[1], 3, 400, def[1])
    return [fast, slow]
  }
  if (strategy === 'didi') {
    const s = clamp(arr[0], 1, 100, def[0])
    const m = clamp(arr[1], 2, 150, def[1])
    const l = clamp(arr[2], 3, 250, def[2])
    return [s, m, l]
  }
  if (strategy === 'rsi') {
    const n = clamp(arr[0], 2, 100, def[0])
    const os = clamp(arr[1], 5, 49, def[1])
    const ob = clamp(arr[2], 51, 95, def[2])
    return [n, os, ob]
  }
  if (strategy === 'mom') {
    const entry = clamp(arr[0], 2, 250, def[0])
    const exit = clamp(arr[1], 2, 250, def[1])
    return [entry, exit]
  }
  return [...def]
}

/** Calcula as métricas de performance de uma curva de capital (base 100) e série de retornos por barra. */
export function computeCurveMetrics(equity, returns, annFactor) {
  if (!equity || equity.length < 2) {
    return {
      totalReturn: null,
      cagr: null,
      annVol: null,
      sharpe: null,
      sortino: null,
      maxDrawdown: null,
    }
  }
  const nBars = equity.length - 1
  const finalEq = equity[equity.length - 1]
  const totalReturn = Number.isFinite(finalEq) ? (finalEq / 100 - 1) * 100 : null
  const cagr =
    Number.isFinite(finalEq) && finalEq > 0 && nBars >= 1
      ? (Math.pow(finalEq / 100, annFactor / nBars) - 1) * 100
      : null

  const n = returns.length
  let mean = null
  if (n >= 1) {
    let s = 0
    for (let i = 0; i < n; i++) s += returns[i]
    mean = s / n
  }
  const std = sampleStd(returns)
  const annVol = std != null ? std * Math.sqrt(annFactor) * 100 : null
  const sharpe =
    mean != null && std != null && std > 0 ? (mean / std) * Math.sqrt(annFactor) : null

  let downSq = 0
  for (let i = 0; i < n; i++) {
    if (returns[i] < 0) downSq += returns[i] * returns[i]
  }
  const downDev = n >= 2 ? Math.sqrt(downSq / n) : null
  const sortino =
    mean != null && downDev != null && downDev > 0
      ? (mean / downDev) * Math.sqrt(annFactor)
      : null

  const dd = drawdownSeries(equity)
  let maxDd = 0
  for (let i = 0; i < dd.length; i++) {
    if (dd[i] != null && dd[i] < maxDd) maxDd = dd[i]
  }

  return {
    totalReturn: Number.isFinite(totalReturn) ? totalReturn : null,
    cagr: Number.isFinite(cagr) ? cagr : null,
    annVol: Number.isFinite(annVol) ? annVol : null,
    sharpe: Number.isFinite(sharpe) ? sharpe : null,
    sortino: Number.isFinite(sortino) ? sortino : null,
    maxDrawdown: Number.isFinite(maxDd) ? maxDd : null,
  }
}

/**
 * Executa o backtest client-side sobre barras OHLC ordenadas por data.
 *
 * @param {Array<{time:string,open:number,high:number,low:number,close:number}>} rows
 * @param {{
 *   strategy?: 'sma'|'didi'|'rsi'|'mom',
 *   from?: string,
 *   to?: string,
 *   tf?: 'd'|'w',
 *   mode?: 'long'|'ls',
 *   costBps?: number,
 *   params?: number[],
 * }} [opts]
 */
export function runBacktest(rows, opts = {}) {
  if (!Array.isArray(rows) || rows.length < 3) return null

  const strategy = BTST_STRATEGIES.includes(opts.strategy) ? opts.strategy : BTST_DEFAULTS.strategy
  const tf = opts.tf === 'w' ? 'w' : 'd'
  const mode = opts.mode === 'ls' ? 'ls' : 'long'
  const rawCost = Number(opts.costBps)
  const costBps = Number.isFinite(rawCost) ? Math.max(0, Math.min(200, Math.round(rawCost))) : BTST_DEFAULTS.costBps
  const costRate = costBps / 10000
  const params = normalizeParams(strategy, opts.params)
  const annFactor = tf === 'w' ? 52 : 252

  const clean = rows.filter(
    r =>
      r &&
      typeof r.time === 'string' &&
      Number.isFinite(r.close) &&
      r.close > 0 &&
      Number.isFinite(r.high) &&
      Number.isFinite(r.low),
  )
  if (clean.length < 3) return null

  const closes = clean.map(r => r.close)
  const highs = clean.map(r => r.high)
  const lows = clean.map(r => r.low)

  // Pré-computa indicadores sobre todo o histórico disponível (aquecimento antes da janela)
  let smaFast = null
  let smaSlow = null
  let didi = null
  let rsi = null
  let upperEntry = null
  let lowerEntry = null
  let upperExit = null
  let lowerExit = null

  if (strategy === 'sma') {
    smaFast = sma(closes, params[0])
    smaSlow = sma(closes, params[1])
  } else if (strategy === 'didi') {
    didi = didiIndex(closes, params[0], params[1], params[2])
  } else if (strategy === 'rsi') {
    rsi = rsiWilder(closes, params[0])
  } else if (strategy === 'mom') {
    const nEntry = params[0]
    const nExit = params[1]
    upperEntry = new Array(clean.length).fill(null)
    lowerEntry = new Array(clean.length).fill(null)
    upperExit = new Array(clean.length).fill(null)
    lowerExit = new Array(clean.length).fill(null)
    for (let i = 0; i < clean.length; i++) {
      if (i >= nEntry) {
        let hi = -Infinity
        let lo = Infinity
        for (let j = i - nEntry; j < i; j++) {
          if (highs[j] > hi) hi = highs[j]
          if (lows[j] < lo) lo = lows[j]
        }
        upperEntry[i] = hi
        lowerEntry[i] = lo
      }
      if (i >= nExit) {
        let hi = -Infinity
        let lo = Infinity
        for (let j = i - nExit; j < i; j++) {
          if (highs[j] > hi) hi = highs[j]
          if (lows[j] < lo) lo = lows[j]
        }
        upperExit[i] = hi
        lowerExit[i] = lo
      }
    }
  }

  // Recorta índices da janela selecionada
  const from = opts.from || '0000'
  const to = opts.to || '9999'
  const idxs = []
  for (let i = 0; i < clean.length; i++) {
    const t = clean[i].time
    if (t >= from && t <= to) idxs.push(i)
  }
  if (idxs.length < 2) return null

  const M = idxs.length
  const stratEq = new Array(M)
  const bhEq = new Array(M)
  const stratRets = []
  const bhRets = []
  const trades = []

  stratEq[0] = 100
  bhEq[0] = 100

  let eq = 100
  let bh = 100
  let pos = 0 // começa zerado no início da janela
  let openTrade = null

  const nextSignal = (gi, curPos) => {
    if (strategy === 'sma') {
      const f = smaFast[gi]
      const s = smaSlow[gi]
      if (f == null || s == null) return 0
      if (f > s) return 1
      if (f < s) return mode === 'ls' ? -1 : 0
      return curPos
    }
    if (strategy === 'didi') {
      const c = didi.curta[gi]
      const l = didi.longa[gi]
      if (c == null || l == null) return 0
      if (c > 0 && l < 0) return 1
      if (c < 0 && l > 0) return mode === 'ls' ? -1 : 0
      return 0
    }
    if (strategy === 'rsi') {
      const v = rsi[gi]
      if (v == null) return curPos
      const [, os, ob] = params
      if (v < os) return 1
      if (v > ob) return mode === 'ls' ? -1 : 0
      return curPos
    }
    if (strategy === 'mom') {
      const c = closes[gi]
      const ue = upperEntry[gi]
      const le = lowerEntry[gi]
      const ux = upperExit[gi]
      const lx = lowerExit[gi]
      if (ue == null || le == null || ux == null || lx == null) return curPos
      if (c > ue) return 1
      if (mode === 'ls' && c < le) return -1
      if (curPos === 1 && c < lx) return 0
      if (curPos === -1 && c > ux) return 0
      return curPos
    }
    return 0
  }

  const closeOpenTrade = (exitTime, exitPrice, isOpen) => {
    if (!openTrade) return
    const grossRatio =
      openTrade.side === 'LONG'
        ? exitPrice / openTrade.entryPrice
        : 2 - exitPrice / openTrade.entryPrice
    const netRatio = grossRatio * (1 - costRate) * (isOpen ? 1 : 1 - costRate)
    const retPct = (netRatio - 1) * 100
    trades.push({
      entryTime: openTrade.entryTime,
      exitTime,
      side: openTrade.side,
      entryPrice: openTrade.entryPrice,
      exitPrice,
      returnPct: Number.isFinite(retPct) ? retPct : 0,
      days: holdingDays(openTrade.entryTime, exitTime),
      open: isOpen,
    })
    openTrade = null
  }

  for (let k = 0; k < M - 1; k++) {
    const gi = idxs[k]
    const giNext = idxs[k + 1]
    const bar = clean[gi]
    const nextBar = clean[giNext]

    const target = nextSignal(gi, pos)
    const turnover = Math.abs(target - pos)
    const prevEq = eq

    if (turnover > 0) {
      eq = eq * (1 - turnover * costRate)
      if (pos !== 0) closeOpenTrade(bar.time, bar.close, false)
      if (target !== 0) {
        openTrade = {
          entryTime: bar.time,
          entryPrice: bar.close,
          side: target > 0 ? 'LONG' : 'SHORT',
        }
      }
      pos = target
    }

    const rAsset = nextBar.close / bar.close - 1
    eq = Math.max(0, eq * (1 + pos * rAsset))
    bh = Math.max(0, bh * (1 + rAsset))

    stratEq[k + 1] = eq
    bhEq[k + 1] = bh
    stratRets.push(prevEq > 0 ? eq / prevEq - 1 : 0)
    bhRets.push(rAsset)
  }

  if (openTrade) {
    const lastBar = clean[idxs[M - 1]]
    closeOpenTrade(lastBar.time, lastBar.close, true)
  }

  const stratDdArr = drawdownSeries(stratEq)
  const bhDdArr = drawdownSeries(bhEq)

  const equityCurve = idxs.map((gi, k) => ({ time: clean[gi].time, value: stratEq[k] }))
  const bhCurve = idxs.map((gi, k) => ({ time: clean[gi].time, value: bhEq[k] }))
  const drawdownCurve = idxs.map((gi, k) => ({ time: clean[gi].time, value: stratDdArr[k] ?? 0 }))
  const bhDrawdownCurve = idxs.map((gi, k) => ({ time: clean[gi].time, value: bhDdArr[k] ?? 0 }))

  const stratMetrics = computeCurveMetrics(stratEq, stratRets, annFactor)
  const bhMetrics = computeCurveMetrics(bhEq, bhRets, annFactor)

  const tradeCount = trades.length
  let wins = 0
  let grossProfit = 0
  let grossLoss = 0
  for (let i = 0; i < trades.length; i++) {
    const r = trades[i].returnPct
    if (r > 0) {
      wins++
      grossProfit += r
    } else if (r < 0) {
      grossLoss += Math.abs(r)
    }
  }
  const winRate = tradeCount > 0 ? (wins / tradeCount) * 100 : null
  const profitFactor = tradeCount > 0 && grossLoss > 0 ? grossProfit / grossLoss : null

  return {
    strategy,
    tf,
    mode,
    costBps,
    params,
    from: clean[idxs[0]].time,
    to: clean[idxs[M - 1]].time,
    bars: M,
    equityCurve,
    bhCurve,
    drawdownCurve,
    bhDrawdownCurve,
    metrics: {
      ...stratMetrics,
      winRate,
      profitFactor,
      tradeCount,
    },
    bhMetrics,
    trades,
    last: {
      time: clean[idxs[M - 1]].time,
      strategy: stratEq[M - 1],
      bh: bhEq[M - 1],
      drawdown: stratDdArr[M - 1] ?? 0,
      bhDrawdown: bhDdArr[M - 1] ?? 0,
    },
  }
}
