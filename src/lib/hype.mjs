// Hyperliquid perpetuals (main crypto + HIP-3 builder dexes): parsing, classification and chart stats.
// Pure ES module (.mjs) for node --test without bundler.

const COMMODITIES = new Set([
  'BRENTOIL', 'BRENT', 'CL', 'WTI', 'OIL', 'USOIL', 'CRUDE',
  'NATGAS', 'GAS', 'GOLD', 'SILVER', 'COPPER', 'PLATINUM', 'PALLADIUM',
  'WHEAT', 'SOY', 'CORN', 'COFFEE', 'SUGAR', 'URANIUM', 'GOLDJM', 'SILVERJM',
])

const INDICES = new Set([
  'XYZ100', 'SP500', 'USA500', 'USA100', 'US500', 'USTECH', 'SMALL2000',
  'JPN225', 'EWY', 'KWEB', 'EUR', 'GBP', 'JPY', 'DXY', 'USBOND', '10Y',
  'MAG7', 'SEMIS', 'SEMI', 'USENERGY', 'INFOTECH', 'DEFENSE', 'ENERGY',
  'BIOTECH', 'ROBOT', 'NUCLEAR', 'GLDMINE', 'TOTAL2', 'OTHERS', 'BTCD', 'H100',
])

const CRYPTO_SYMS = new Set([
  'BTC', 'ETH', 'SOL', 'HYPE', 'XRP', 'DOGE', 'SUI', 'BNB', 'LTC', 'LINK',
  'BCH', 'AVAX', 'ADA', 'DOT', 'UNI', 'AAVE', 'XMR', 'ZEC', 'ENA', 'PUMP',
  'FARTCOIN', 'LIT', 'LIGHTER', 'XPL', 'IP', 'USDE', 'PEPE', 'WIF', 'ARB', 'OP',
])

export const FRIENDLY_LABELS = {
  'xyz:BRENTOIL': 'Brent Crude',
  'xyz:CL': 'WTI Crude',
  'xyz:GOLD': 'Gold',
  'xyz:SILVER': 'Silver',
  'xyz:COPPER': 'Copper',
  'xyz:NATGAS': 'Natural Gas',
  'xyz:PLATINUM': 'Platinum',
  'xyz:PALLADIUM': 'Palladium',
  'xyz:XYZ100': 'Nasdaq 100',
  'xyz:SP500': 'S&P 500',
  'xyz:NVDA': 'NVIDIA',
  'xyz:TSLA': 'Tesla',
  'xyz:AAPL': 'Apple',
  'xyz:MSFT': 'Microsoft',
  'xyz:GOOGL': 'Alphabet',
  'xyz:AMZN': 'Amazon',
  'xyz:META': 'Meta',
  'xyz:PLTR': 'Palantir',
  'xyz:MSTR': 'MicroStrategy',
  'xyz:COIN': 'Coinbase',
  'xyz:HOOD': 'Robinhood',
  'xyz:AMD': 'AMD',
  'xyz:INTC': 'Intel',
  'xyz:MU': 'Micron',
  'xyz:NFLX': 'Netflix',
  'xyz:ORCL': 'Oracle',
  'xyz:SOXL': 'Semis 3x',
  'xyz:SPCX': 'SpaceX',
  'xyz:ANT': 'Anthropic',
  'vntl:SPACEX': 'SpaceX',
  'vntl:OPENAI': 'OpenAI',
  'vntl:ANTHROPIC': 'Anthropic',
  'km:US500': 'S&P 500',
  'km:USOIL': 'WTI Crude',
  'cash:WTI': 'WTI Crude',
  'cash:USA500': 'S&P 500',
  'BTC': 'Bitcoin',
  'ETH': 'Ethereum',
  'SOL': 'Solana',
  'HYPE': 'Hyperliquid',
  'XRP': 'XRP',
  'DOGE': 'Dogecoin',
  'SUI': 'Sui',
  'BNB': 'BNB',
  'AVAX': 'Avalanche',
  'LINK': 'Chainlink',
  'AAVE': 'Aave',
  'ARB': 'Arbitrum',
  'OP': 'Optimism',
}

export function splitCoin(coin) {
  const s = String(coin || '').trim()
  const idx = s.indexOf(':')
  if (idx > 0) return { dex: s.slice(0, idx), sym: s.slice(idx + 1) }
  return { dex: '', sym: s }
}

export function classifyCoin(coin, dex = '') {
  const parsed = splitCoin(coin)
  const d = (dex || parsed.dex || '').toLowerCase()
  const sym = parsed.sym.toUpperCase()
  if (!d) return 'crypto'
  if (COMMODITIES.has(sym)) return 'commodities'
  if (INDICES.has(sym)) return 'indices'
  if (d === 'hyna' || CRYPTO_SYMS.has(sym)) return 'crypto'
  return 'equities'
}

export function friendlyLabel(coin) {
  if (FRIENDLY_LABELS[coin]) return FRIENDLY_LABELS[coin]
  const { sym } = splitCoin(coin)
  return sym
}

const num = v => {
  if (v == null || v === '') return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}

/**
 * Parse a Hyperliquid metaAndAssetCtxs response [meta, ctxs] into normalized markets.
 */
export function parseMetaAndCtxs(meta, ctxs, dex = '', dexName = '') {
  if (!meta || !Array.isArray(meta.universe) || !Array.isArray(ctxs)) return []
  const out = []
  const n = Math.min(meta.universe.length, ctxs.length)
  for (let i = 0; i < n; i++) {
    const u = meta.universe[i]
    const c = ctxs[i]
    if (!u || !c || u.isDelisted) continue
    const coin = String(u.name || '').trim()
    if (!coin) continue
    const markPx = num(c.markPx)
    if (markPx == null || markPx <= 0) continue
    const prevDayPx = num(c.prevDayPx)
    const midPx = num(c.midPx)
    const oraclePx = num(c.oraclePx)
    const vol24h = num(c.dayNtlVlm) ?? 0
    const oiBase = num(c.openInterest) ?? 0
    const oiUsd = oiBase * markPx
    const funding1h = num(c.funding)
    const fundingAnn = funding1h != null ? funding1h * 24 * 365 * 100 : null
    const premium = num(c.premium)
    const ch24 = prevDayPx != null && prevDayPx > 0 ? ((markPx / prevDayPx) - 1) * 100 : null
    const ch24Abs = prevDayPx != null && prevDayPx > 0 ? markPx - prevDayPx : null
    const parsed = splitCoin(coin)
    const d = dex || parsed.dex
    out.push({
      coin,
      sym: parsed.sym,
      dex: d,
      dexName: dexName || (d ? d.toUpperCase() : 'Perp'),
      label: friendlyLabel(coin),
      cat: classifyCoin(coin, d),
      isHip3: Boolean(d),
      markPx,
      midPx,
      oraclePx,
      prevDayPx,
      ch24,
      ch24Abs,
      vol24h,
      oiBase,
      oiUsd,
      funding1h,
      fundingAnn,
      premium,
      maxLev: num(u.maxLeverage),
      szDecimals: num(u.szDecimals) ?? 2,
    })
  }
  return out
}

/**
 * Parse Hyperliquid candleSnapshot rows into sorted, deduplicated bars (time in unix seconds).
 */
export function parseCandles(raw) {
  if (!Array.isArray(raw)) return []
  const byT = new Map()
  for (const r of raw) {
    if (!r) continue
    const tMs = num(r.t)
    const o = num(r.o), h = num(r.h), l = num(r.l), c = num(r.c)
    if (tMs == null || o == null || h == null || l == null || c == null) continue
    const t = Math.floor(tMs / 1000)
    byT.set(t, { t, o, h, l, c, v: num(r.v) ?? 0, n: num(r.n) ?? 0 })
  }
  return Array.from(byT.values()).sort((a, b) => a.t - b.t)
}

/**
 * Compute detail header & stats bar values from visible candles + optional reference close / live mark.
 */
export function computeChartStats(candles, prevClose = null, livePx = null) {
  if (!Array.isArray(candles) || candles.length === 0) {
    return {
      last: livePx,
      prev: prevClose,
      change: livePx != null && prevClose != null ? livePx - prevClose : null,
      changePct: livePx != null && prevClose != null && prevClose > 0 ? ((livePx / prevClose) - 1) * 100 : null,
      high: null,
      highTime: null,
      low: null,
      lowTime: null,
      startTime: null,
      endTime: null,
      totalVol: 0,
    }
  }
  const first = candles[0]
  const tail = candles[candles.length - 1]
  const last = livePx != null && Number.isFinite(livePx) ? livePx : tail.c
  const prev = prevClose != null && Number.isFinite(prevClose) && prevClose > 0 ? prevClose : first.o
  let high = -Infinity, highTime = first.t
  let low = Infinity, lowTime = first.t
  let totalVol = 0
  for (const b of candles) {
    if (b.h > high) { high = b.h; highTime = b.t }
    if (b.l < low) { low = b.l; lowTime = b.t }
    totalVol += b.v || 0
  }
  const change = prev > 0 ? last - prev : null
  const changePct = prev > 0 ? ((last / prev) - 1) * 100 : null
  return {
    last,
    prev,
    change,
    changePct,
    high: Number.isFinite(high) ? high : null,
    highTime,
    low: Number.isFinite(low) ? low : null,
    lowTime,
    startTime: first.t,
    endTime: tail.t,
    totalVol,
  }
}

export function priceDecimals(px) {
  if (px == null || !Number.isFinite(px) || px <= 0) return 2
  if (px >= 10000) return 1
  if (px >= 100) return 2
  if (px >= 1) return 3
  if (px >= 0.05) return 4
  return 5
}

export function filterAndSortMarkets(markets, { cat = 'all', query = '', sort = 'vol' } = {}) {
  const q = String(query || '').trim().toLowerCase()
  const filtered = (markets || []).filter(m => {
    if (cat === 'hip3' && !m.isHip3) return false
    if (cat === 'commodities' && m.cat !== 'commodities') return false
    if (cat === 'equities' && m.cat !== 'equities' && m.cat !== 'indices') return false
    if (cat === 'crypto' && m.cat !== 'crypto') return false
    if (q) {
      const hay = `${m.coin} ${m.sym} ${m.label} ${m.dexName}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
  const cmp = (a, b) => {
    if (sort === 'oi') return (b.oiUsd ?? -1) - (a.oiUsd ?? -1)
    if (sort === 'ch24') return (b.ch24 ?? -1e9) - (a.ch24 ?? -1e9)
    if (sort === 'fund') return (b.fundingAnn ?? -1e9) - (a.fundingAnn ?? -1e9)
    return (b.vol24h ?? -1) - (a.vol24h ?? -1)
  }
  return filtered.sort(cmp)
}

/**
 * Compute startTime (ms) and safe candle interval for a given range while respecting the ~5000-candle API cap.
 */
export const RANGE_MS = {
  '1D': 24 * 3600e3,
  '3D': 3 * 24 * 3600e3,
  '1W': 7 * 24 * 3600e3,
  '1M': 30 * 24 * 3600e3,
  'MAX': 365 * 24 * 3600e3,
}

export const INTERVAL_MS = {
  '1m': 60e3,
  '5m': 5 * 60e3,
  '15m': 15 * 60e3,
  '1h': 3600e3,
  '1d': 24 * 3600e3,
}

export function candleWindow(range, interval, nowMs = Date.now()) {
  const dur = RANGE_MS[range] ?? RANGE_MS['1D']
  const step = INTERVAL_MS[interval] ?? INTERVAL_MS['5m']
  const maxDur = step * 4800
  const span = Math.min(dur, maxDur)
  return { startTime: Math.max(0, Math.floor(nowMs - span)), endTime: Math.floor(nowMs) }
}
