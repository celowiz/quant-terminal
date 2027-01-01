export type HypeCat = 'crypto' | 'commodities' | 'equities' | 'indices'

export interface HypeMarket {
  coin: string
  sym: string
  dex: string
  dexName: string
  label: string
  cat: HypeCat
  isHip3: boolean
  markPx: number
  midPx: number | null
  oraclePx: number | null
  prevDayPx: number | null
  ch24: number | null
  ch24Abs: number | null
  vol24h: number
  oiBase: number
  oiUsd: number
  funding1h: number | null
  fundingAnn: number | null
  premium: number | null
  maxLev: number | null
  szDecimals: number
}

export interface HypeCandle {
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
  n: number
}

export interface HypeChartStats {
  last: number | null
  prev: number | null
  change: number | null
  changePct: number | null
  high: number | null
  highTime: number | null
  low: number | null
  lowTime: number | null
  startTime: number | null
  endTime: number | null
  totalVol: number
}

export const FRIENDLY_LABELS: Record<string, string>
export const RANGE_MS: Record<string, number>
export const INTERVAL_MS: Record<string, number>

export function splitCoin(coin: string): { dex: string; sym: string }
export function classifyCoin(coin: string, dex?: string): HypeCat
export function friendlyLabel(coin: string): string
export function parseMetaAndCtxs(meta: any, ctxs: any[], dex?: string, dexName?: string): HypeMarket[]
export function parseCandles(raw: any[]): HypeCandle[]
export function computeChartStats(candles: HypeCandle[], prevClose?: number | null, livePx?: number | null): HypeChartStats
export function priceDecimals(px: number | null | undefined): number
export function filterAndSortMarkets(markets: HypeMarket[], opts?: { cat?: string; query?: string; sort?: string }): HypeMarket[]
export function candleWindow(range: string, interval: string, nowMs?: number): { startTime: number; endTime: number }
