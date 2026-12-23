export type BtstStrategy = 'sma' | 'didi' | 'rsi' | 'mom'
export type BtstTf = 'd' | 'w'
export type BtstMode = 'long' | 'ls'

export interface BtstDefaults {
  strategy: BtstStrategy
  period: string
  tf: BtstTf
  mode: BtstMode
  costBps: number
  params: Record<BtstStrategy, number[]>
}

export declare const BTST_DEFAULTS: BtstDefaults
export declare const BTST_STRATEGIES: BtstStrategy[]

export type BtstPt = { time: string; value: number }
export type BtstBar = { time: string; open: number; high: number; low: number; close: number }

export interface BtstTrade {
  entryTime: string
  exitTime: string
  side: 'LONG' | 'SHORT'
  entryPrice: number
  exitPrice: number
  returnPct: number
  days: number
  open: boolean
}

export interface BtstCurveMetrics {
  totalReturn: number | null
  cagr: number | null
  annVol: number | null
  sharpe: number | null
  sortino: number | null
  maxDrawdown: number | null
}

export interface BtstMetrics extends BtstCurveMetrics {
  winRate: number | null
  profitFactor: number | null
  tradeCount: number
}

export interface BtstResult {
  strategy: BtstStrategy
  tf: BtstTf
  mode: BtstMode
  costBps: number
  params: number[]
  from: string
  to: string
  bars: number
  equityCurve: BtstPt[]
  bhCurve: BtstPt[]
  drawdownCurve: BtstPt[]
  bhDrawdownCurve: BtstPt[]
  metrics: BtstMetrics
  bhMetrics: BtstCurveMetrics
  trades: BtstTrade[]
  last: {
    time: string
    strategy: number
    bh: number
    drawdown: number
    bhDrawdown: number
  }
}

export declare function sampleStd(arr: number[]): number | null
export declare function holdingDays(fromIso: string, toIso: string): number
export declare function normalizeParams(strategy: BtstStrategy, raw?: number[]): number[]
export declare function computeCurveMetrics(equity: number[], returns: number[], annFactor: number): BtstCurveMetrics
export declare function runBacktest(
  rows: BtstBar[],
  opts?: {
    strategy?: BtstStrategy
    from?: string
    to?: string
    tf?: BtstTf
    mode?: BtstMode
    costBps?: number
    params?: number[]
  },
): BtstResult | null
