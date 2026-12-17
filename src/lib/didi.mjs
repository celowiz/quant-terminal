// Cálculos técnicos da função DIDI (Agulhada do Didi, médias móveis, TRIX, RSI e drawdown).
// Módulo puro (.mjs) para ser testado com `node --test` sem bundler.

export const DIDI_DEFAULTS = {
  short: 3,
  mid: 8,
  long: 20,
  trixPeriod: 15,
  trixSignal: 9,
  rsiPeriod: 14,
}

/** Média móvel simples (SMA) sobre valores numéricos; retorna null antes de n barras válidas. */
export function sma(values, n) {
  const out = new Array(values.length).fill(null)
  if (!Number.isInteger(n) || n < 1) return out
  let sum = 0
  let valid = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (v != null && Number.isFinite(v)) {
      sum += v
      valid++
    } else {
      sum = 0
      valid = 0
      continue
    }
    if (valid > n) {
      sum -= values[i - n]
      valid = n
    }
    if (valid === n) out[i] = sum / n
  }
  return out
}

/** Média móvel exponencial (EMA) que aceita nulls iniciais; semente = SMA dos primeiros n valores válidos. */
export function ema(values, n) {
  const out = new Array(values.length).fill(null)
  if (!Number.isInteger(n) || n < 1) return out
  const alpha = 2 / (n + 1)
  let prev = null
  let acc = 0
  let count = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (v == null || !Number.isFinite(v)) {
      if (prev == null) { acc = 0; count = 0 }
      continue
    }
    if (prev == null) {
      acc += v
      count++
      if (count === n) {
        prev = acc / n
        out[i] = prev
      }
    } else {
      prev = alpha * v + (1 - alpha) * prev
      out[i] = prev
    }
  }
  return out
}

/** TRIX padrão (Jack Hutson): taxa de variação percentual de 1 período da EMA triplamente suavizada,
 *  acompanhada de sua linha de sinal (MME / EMA). Padrão: n = 15, sinal = 9. */
export function trix(close, n = DIDI_DEFAULTS.trixPeriod, sig = DIDI_DEFAULTS.trixSignal) {
  const e1 = ema(close, n)
  const e2 = ema(e1, n)
  const e3 = ema(e2, n)
  const line = new Array(close.length).fill(null)
  for (let i = 1; i < close.length; i++) {
    if (e3[i] != null && e3[i - 1] != null && e3[i - 1] !== 0) {
      line[i] = (e3[i] / e3[i - 1] - 1) * 100
    }
  }
  const signal = ema(line, sig)
  return { trix: line, signal }
}

/** RSI de Wilder (suavização exponencial 1/n). Padrão: 14 períodos. */
export function rsiWilder(close, n = DIDI_DEFAULTS.rsiPeriod) {
  const out = new Array(close.length).fill(null)
  if (!Number.isInteger(n) || n < 1 || close.length <= n) return out
  let g = 0
  let l = 0
  for (let i = 1; i <= n; i++) {
    const d = close[i] - close[i - 1]
    if (d > 0) g += d
    else l -= d
  }
  g /= n
  l /= n
  out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l)
  for (let i = n + 1; i < close.length; i++) {
    const d = close[i] - close[i - 1]
    g = (g * (n - 1) + Math.max(d, 0)) / n
    l = (l * (n - 1) + Math.max(-d, 0)) / n
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l)
  }
  return out
}

/** Índice Didi / Agulhada do Didi (Odir Aguiar):
 *  três médias móveis simples (padrão curta = 3, média = 8, longa = 20),
 *  normalizadas pela média central e centradas em zero:
 *    curta = SMA(curta) / SMA(média) - 1
 *    longa = SMA(longa) / SMA(média) - 1
 */
export function didiIndex(close, shortP = DIDI_DEFAULTS.short, midP = DIDI_DEFAULTS.mid, longP = DIDI_DEFAULTS.long) {
  const smaShort = sma(close, shortP)
  const smaMid = sma(close, midP)
  const smaLong = sma(close, longP)
  const curta = close.map((_, i) => (smaShort[i] != null && smaMid[i] != null && smaMid[i] !== 0 ? smaShort[i] / smaMid[i] - 1 : null))
  const longa = close.map((_, i) => (smaLong[i] != null && smaMid[i] != null && smaMid[i] !== 0 ? smaLong[i] / smaMid[i] - 1 : null))
  return { curta, longa, smaShort, smaMid, smaLong }
}

/** Drawdown percentual (%) a partir do pico acumulado dentro da janela fornecida (valores <= 0). */
export function drawdownSeries(closes) {
  let peak = -Infinity
  return closes.map(c => {
    if (c == null || !Number.isFinite(c) || c <= 0) return null
    if (c > peak) peak = c
    return (c / peak - 1) * 100
  })
}

const lastFinite = arr => {
  for (let i = arr.length - 1; i >= 0; i--) {
    const v = arr[i]?.value
    if (v != null && Number.isFinite(v)) return v
  }
  return null
}

/** Calcula todos os indicadores sobre o histórico completo e recorta na janela [from, to].
 *  O drawdown é calculado exclusivamente dentro da janela selecionada. */
export function computeDidiBundle(rows, opts = {}) {
  const {
    from = '0000',
    to = '9999',
    shortP = DIDI_DEFAULTS.short,
    midP = DIDI_DEFAULTS.mid,
    longP = DIDI_DEFAULTS.long,
    trixP = DIDI_DEFAULTS.trixPeriod,
    trixSig = DIDI_DEFAULTS.trixSignal,
    rsiP = DIDI_DEFAULTS.rsiPeriod,
  } = opts

  if (!rows?.length) return null
  const closes = rows.map(r => r.close)
  const ma50All = sma(closes, 50)
  const ma100All = sma(closes, 100)
  const ma200All = sma(closes, 200)
  const trixAll = trix(closes, trixP, trixSig)
  const rsiAll = rsiWilder(closes, rsiP)
  const didiAll = didiIndex(closes, shortP, midP, longP)

  const idx = []
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].time >= from && rows[i].time <= to) idx.push(i)
  }
  if (!idx.length) return null

  const pick = arr => {
    const out = []
    for (const i of idx) {
      if (arr[i] != null && Number.isFinite(arr[i])) out.push({ time: rows[i].time, value: arr[i] })
    }
    return out
  }

  const candles = idx.map(i => ({
    time: rows[i].time,
    open: rows[i].open,
    high: rows[i].high,
    low: rows[i].low,
    close: rows[i].close,
  }))
  const winCloses = idx.map(i => rows[i].close)
  const ddVals = drawdownSeries(winCloses)
  const drawdown = []
  let maxDd = 0
  for (let k = 0; k < idx.length; k++) {
    if (ddVals[k] != null && Number.isFinite(ddVals[k])) {
      drawdown.push({ time: rows[idx[k]].time, value: ddVals[k] })
      if (ddVals[k] < maxDd) maxDd = ddVals[k]
    }
  }

  const ma50 = pick(ma50All)
  const ma100 = pick(ma100All)
  const ma200 = pick(ma200All)
  const trixLine = pick(trixAll.trix)
  const trixSignal = pick(trixAll.signal)
  const rsi = pick(rsiAll)
  const curta = pick(didiAll.curta)
  const longa = pick(didiAll.longa)
  const lastCandle = candles[candles.length - 1]

  return {
    candles,
    ma50,
    ma100,
    ma200,
    trix: trixLine,
    trixSignal,
    rsi,
    curta,
    longa,
    drawdown,
    maxDrawdown: maxDd,
    last: {
      time: lastCandle.time,
      close: lastCandle.close,
      open: lastCandle.open,
      high: lastCandle.high,
      low: lastCandle.low,
      ma50: lastFinite(ma50),
      ma100: lastFinite(ma100),
      ma200: lastFinite(ma200),
      trix: lastFinite(trixLine),
      trixSignal: lastFinite(trixSignal),
      rsi: lastFinite(rsi),
      curta: lastFinite(curta),
      longa: lastFinite(longa),
      drawdown: lastFinite(drawdown),
    },
  }
}
