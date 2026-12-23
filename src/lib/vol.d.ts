export type VolEstimator = 'cc' | 'pk' | 'gk'
export type VolHorizon = '2A' | '5A' | '10A' | 'MAX'
export type VolRegime = 'low' | 'normal' | 'elevated' | 'extreme'
export type VolTermStructure = 'contango' | 'flat' | 'inverted'

export const ANNUALIZATION: number
export const VOL_WINDOWS: readonly number[]
export const EWMA_LAMBDA: number
export const VOL_HORIZONS: readonly VolHorizon[]
export const VOL_ESTIMATORS: readonly VolEstimator[]
export const VOL_DEFAULTS: {
  horizon: VolHorizon
  estimator: VolEstimator
  window: number
  lambda: number
}

export interface VolRow {
  time: string
  open: number
  high: number
  low: number
  close: number
  volume?: number
}

export interface ConeRow {
  window: number
  n: number
  min: number | null
  p10: number | null
  p25: number | null
  p50: number | null
  p75: number | null
  p90: number | null
  max: number | null
  current: number | null
  percentileRank: number | null
  deltaVsMedian: number | null
  ccCurrent: number | null
  pkCurrent: number | null
  gkCurrent: number | null
}

export interface VolSeriesPoint {
  time: string
  v10: number | null
  v21: number | null
  v63: number | null
  v126: number | null
  v252: number | null
  active: number | null
  ewma: number | null
  regime: VolRegime | null
}

export interface VolThresholds {
  p25: number | null
  p50: number | null
  p75: number | null
  p90: number | null
}

export interface VolBundle {
  cone: ConeRow[]
  series: VolSeriesPoint[]
  thresholds: VolThresholds
  regimeStats: {
    currentRegime: VolRegime | null
    counts: Record<VolRegime, number>
    pcts: Record<VolRegime, number>
    totalDays: number
  }
  summary: {
    firstDate: string
    lastDate: string
    totalBars: number
    hasOhlc: boolean
    ohlcFallback: boolean
    estimator: VolEstimator
    effectiveEstimator: VolEstimator
    activeWindow: number
    lambda: number
    currentVol: number | null
    currentPercentile: number | null
    currentDeltaVsMedian: number | null
    ewmaCurrent: number | null
    ccCurrent: number | null
    pkCurrent: number | null
    gkCurrent: number | null
    termRatio: number | null
    termStructure: VolTermStructure | null
  }
}

export function quantile(values: number[], p: number): number | null
export function hasValidOhlc(rows: VolRow[]): boolean
export function rollingCloseToClose(rows: VolRow[], window: number): (number | null)[]
export function rollingParkinson(rows: VolRow[], window: number): (number | null)[]
export function rollingGarmanKlass(rows: VolRow[], window: number): (number | null)[]
export function ewmaVol(rows: VolRow[], lambda?: number): (number | null)[]
export function classifyRegime(value: number | null, thresholds: VolThresholds | null): VolRegime | null
export function computeVolBundle(
  rows: VolRow[],
  opts?: { from?: string; estimator?: VolEstimator; activeWindow?: number; lambda?: number },
): VolBundle | null
