export interface DidiDefaults {
  short: number
  mid: number
  long: number
  trixPeriod: number
  trixSignal: number
  rsiPeriod: number
}
export declare const DIDI_DEFAULTS: DidiDefaults

export type DidiPt = { time: string; value: number }
export type DidiCandle = { time: string; open: number; high: number; low: number; close: number }

export interface DidiBundle {
  candles: DidiCandle[]
  ma50: DidiPt[]
  ma100: DidiPt[]
  ma200: DidiPt[]
  trix: DidiPt[]
  trixSignal: DidiPt[]
  rsi: DidiPt[]
  curta: DidiPt[]
  longa: DidiPt[]
  drawdown: DidiPt[]
  maxDrawdown: number
  last: {
    time: string
    close: number
    open: number
    high: number
    low: number
    ma50: number | null
    ma100: number | null
    ma200: number | null
    trix: number | null
    trixSignal: number | null
    rsi: number | null
    curta: number | null
    longa: number | null
    drawdown: number | null
  }
}

export declare function sma(values: (number | null)[], n: number): (number | null)[]
export declare function ema(values: (number | null)[], n: number): (number | null)[]
export declare function trix(close: number[], n?: number, sig?: number): { trix: (number | null)[]; signal: (number | null)[] }
export declare function rsiWilder(close: number[], n?: number): (number | null)[]
export declare function didiIndex(close: number[], shortP?: number, midP?: number, longP?: number): {
  curta: (number | null)[]
  longa: (number | null)[]
  smaShort: (number | null)[]
  smaMid: (number | null)[]
  smaLong: (number | null)[]
}
export declare function drawdownSeries(closes: number[]): (number | null)[]
export declare function computeDidiBundle(
  rows: DidiCandle[],
  opts?: { from?: string; to?: string; shortP?: number; midP?: number; longP?: number; trixP?: number; trixSig?: number; rsiP?: number },
): DidiBundle | null
