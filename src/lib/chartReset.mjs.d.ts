export const MIN_VISIBLE_BARS: number
export const SEPARATOR_PX: number
export function regionAt(x: number, y: number, plotW: number, plotH: number): 'price' | 'time' | 'pane'
export function nearSeparator(y: number, paneHeights: number[], tol?: number): boolean
export function spacingLimits(plotW: number, fitBars: number, minBars?: number): { min: number; max: number } | null
export function clampRight(range: { from: number; to: number } | null, maxTo: number, eps?: number): { from: number; to: number } | null
export function wheelAction(o: { desktop: boolean; ctrlKey?: boolean; metaKey?: boolean; deltaX?: number; deltaY?: number }): 'lib' | 'page'
export function createTapDetector(o?: { maxTapMs?: number; maxGapMs?: number; maxMove?: number; maxDist?: number }): {
  down(id: number, x: number, y: number, t: number): void
  move(id: number, x: number, y: number): void
  up(id: number, x: number, y: number, t: number): boolean
  cancel(id: number): void
}
export function isSecondClick(prev: { x: number; y: number; t: number } | null, cur: { x: number; y: number; t: number }, maxMs?: number, maxDist?: number): boolean
export function shouldReset(lastAt: number | null, now: number, gap?: number): boolean
