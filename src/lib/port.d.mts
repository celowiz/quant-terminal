export type PoptModelKey = 'ms' | 'mv' | 'rp' | 'eq'
export type PoptHorizon = '1A' | '2A' | '3A' | '5A'
export type PoptViewTab = 'perf' | 'corr'

export interface PoptPreset {
  id: string
  en: string
  pt: string
  tickers: string[]
  benchmark: string
  rf: number
}

export interface PortfolioStats {
  weights: number[]
  ret: number
  vol: number
  sharpe: number
  riskContrib: number[]
  divRatio: number
}

export interface PortfolioModelResult extends PortfolioStats {
  series: { time: string; value: number }[]
  totalReturn: number
  mdd: number
}

export interface AssetPoint {
  ticker: string
  ret: number
  vol: number
  sharpe: number
}

export interface PoptResult {
  tickers: string[]
  from: string
  to: string
  obs: number
  rf: number
  mu: number[]
  cov: number[][]
  corr: number[][]
  vols: number[]
  assets: AssetPoint[]
  frontier: PortfolioStats[]
  models: Record<PoptModelKey, PortfolioModelResult>
  benchmark: { series: { time: string; value: number }[]; totalReturn: number; mdd: number } | null
}

export const POPT_DEFAULTS: {
  tickers: string[]
  horizon: PoptHorizon
  model: PoptModelKey
  rf: number
  benchmark: string
  view: PoptViewTab
}

export const POPT_PRESETS: PoptPreset[]
export const TRADING_DAYS: number

export function projectSimplex(v: number[]): number[]
export function alignPriceSeries(
  seriesList: { time: string; close: number }[][],
  fromDate?: string,
): { dates: string[]; prices: number[][]; returns: number[][] } | null
export function estimateMoments(returns: number[][]): {
  mu: number[]
  cov: number[][]
  corr: number[][]
  vols: number[]
}
export function portfolioStats(weights: number[], mu: number[], cov: number[][], rf?: number): PortfolioStats
export function solveMeanVariance(mu: number[], cov: number[][], gamma?: number, w0?: number[] | null, maxIters?: number, tol?: number): number[]
export function solveMinVariance(cov: number[][], maxIters?: number): number[]
export function solveMaxSharpe(mu: number[], cov: number[][], rf?: number, maxIters?: number): number[]
export function solveRiskParity(cov: number[][], maxIters?: number, tol?: number): number[]
export function computeEfficientFrontier(mu: number[], cov: number[][], rf?: number, nPoints?: number): PortfolioStats[]
export function maxDrawdownPct(navValues: number[]): number
export function simulatePortfolioNav(
  dates: string[],
  returns: number[][],
  weights: number[],
): { series: { time: string; value: number }[]; totalReturn: number; mdd: number }
export function alignBenchmarkNav(
  dates: string[],
  benchRows: { time: string; close: number }[],
): { series: { time: string; value: number }[]; totalReturn: number; mdd: number } | null
export function computePortfolioOptimization(input: {
  tickers: string[]
  seriesList: { time: string; close: number }[][]
  benchRows?: { time: string; close: number }[] | null
  fromDate?: string
  rfPct?: number
}): PoptResult | null
