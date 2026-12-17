export type Bar = { time: string; open: number; high: number; low: number; close: number }
export type Pivot = { i: number; p: number; t: 'H' | 'L'; prov?: boolean }
export type LPivot = Pivot & { label: string }
export type Rule = { id: string; ok: boolean; v: number | null; diagonal?: boolean }
export type Guide = { id: string; s: number; v: number | null }
export type Count = { valid: boolean; diagonal: boolean; rules: Rule[]; guides: Guide[]; score: number; dir: number; m: number; pts: LPivot[] }
export type Sub = { wave: string; kind: 'impulse' | 'abc'; score: number; pts: LPivot[]; developing?: boolean; thr?: number }
export type Proj = { wave: string; kind: 'target' | 'retr' | 'invalid' | 'zone' | 'cap'; ratio: number | null; base: string; price: number; dist: number | null }
export type Analysis = {
  atr: number; thr: { d0: number; d1: number; d2: number }; pivots: Pivot[]; best: Count | null; alt: Count | null
  subs: Sub[]; minors: (Sub & { parent: string })[]; current: { label: string | null; from: LPivot } | null; proj: Proj[]; altProj: Proj[]; lastClose: number
}
export const LABELS: string[]
export const MIN_SCORE: number
export const SENS: Record<'fine' | 'normal' | 'coarse', number>
export function atrPct(rows: Bar[]): number | null
export function zigzag(rows: Bar[], thr: number, from?: number, to?: number, startType?: 'H' | 'L' | null): Pivot[]
export function fibFit(r: number, targets: number[], tol?: number): number
export function evaluate(x: number[], t: number[], dev?: number | null): Omit<Count, 'm' | 'pts'>
export function evaluateABC(x: number[], t: number[]): Omit<Count, 'm' | 'pts'>
export function countsAt(rows: Bar[], P: Pivot[]): Count[]
export function subCount(rows: Bar[], a: Pivot, b: Pivot | null, kind: 'impulse' | 'abc', thr: number, allowAbc?: boolean): Sub | null
export function fitSub(rows: Bar[], a: Pivot, b: Pivot | null, kind: 'impulse' | 'abc', allowAbc: boolean, minThr: number): (Sub & { thr: number }) | null
export function projections(c: Count, lastClose: number): Proj[]
export function analyze(rows: Bar[], sens?: 'fine' | 'normal' | 'coarse'): Analysis | null
export const FINER_K: number[]
export function analyzeAuto(rows: Bar[], sens?: 'fine' | 'normal' | 'coarse'): (Analysis & { auto: { sens: string; k: number } | null }) | null
export function channel(c: Count | null): { from: number; slope: number; base: (i: number) => number; top: (i: number) => number; kind: '2-4' | '0-2' } | null
export function projPath(c: Count | null): { wave: string; ratio: number; base: string; from: { i: number; p: number }; to: { i: number; p: number } } | null
export function rsiDivergence(c: Count | null, rows: Bar[], rsiArr: (number | null)[]): { i3: number; i5: number; p3: number; p5: number; r3: number; r5: number; divergence: boolean; prov: boolean } | null
export type WaveSize = { label: string; from: LPivot; to: LPivot; abs: number; pct: number | null; bars: number; ratio: number | null; ref: string | null }
export function waveSizes(pts: LPivot[]): WaveSize[]

export function visibleBars(range: { from: number; to: number } | null, n: number): { lo: number; hi: number } | null
export const VIEW_COVER_MIN: number
export const VIEW_OUTSIDE_MAX: number
export function viewDiffers(visible: { lo: number; hi: number } | null, win: { lo: number; hi: number } | null): boolean
