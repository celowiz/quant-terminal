'use client'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { tc } from '../../lib/themeRuntime'
import { C, MONO, nf, dBR } from './kit'
import { lang } from '../../lib/settings'
import type { ConeRow, VolRegime, VolSeriesPoint, VolThresholds } from '../../lib/vol'

export function regimeColor(r: VolRegime | null): string {
  if (r === 'low') return C.up
  if (r === 'normal') return C.cyan
  if (r === 'elevated') return C.amber
  if (r === 'extreme') return C.down
  return C.muted
}

export function regimeLabel(r: VolRegime | null, isPt: boolean): string {
  if (r === 'low') return isPt ? 'Baixa' : 'Low'
  if (r === 'normal') return 'Normal'
  if (r === 'elevated') return isPt ? 'Elevada' : 'Elevated'
  if (r === 'extreme') return isPt ? 'Extrema' : 'Extreme'
  return '—'
}

function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!(hi > lo) || !Number.isFinite(lo) || !Number.isFinite(hi)) return [lo, hi]
  const raw = (hi - lo) / count
  const pow = Math.pow(10, Math.floor(Math.log10(raw) || 0))
  const r = raw / pow
  const step = (r >= 5 ? 5 : r >= 2 ? 2 : 1) * pow
  const start = Math.floor(lo / step) * step
  const end = Math.ceil(hi / step) * step
  const out: number[] = []
  for (let y = start; y <= end + step * 1e-9; y = +(y + step).toPrecision(10)) {
    if (y >= 0) out.push(y)
  }
  return out.length >= 2 ? out : [lo, hi]
}

export function VolConeChart({
  cone,
  activeWindow,
  onSelectWindow,
}: {
  cone: ConeRow[]
  activeWindow: number
  onSelectWindow: (w: number) => void
}) {
  const isPt = lang() === 'pt'
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ w: 460, h: 240 })
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => {
      const w = Math.max(240, Math.floor(el.clientWidth))
      const h = Math.max(150, Math.floor(el.clientHeight))
      setSize(prev => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const valid = useMemo(() => cone.filter(c => c.n > 0 && c.min != null && c.max != null), [cone])

  const { y0, y1, ticks } = useMemo(() => {
    let lo = Infinity
    let hi = -Infinity
    for (const c of valid) {
      if (c.min != null) lo = Math.min(lo, c.min)
      if (c.max != null) hi = Math.max(hi, c.max)
      if (c.current != null) {
        lo = Math.min(lo, c.current)
        hi = Math.max(hi, c.current)
      }
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { y0: 0, y1: 50, ticks: [0, 25, 50] }
    const pad = Math.max((hi - lo) * 0.08, 1)
    const minVal = Math.max(0, lo - pad)
    const maxVal = hi + pad
    const t = niceTicks(minVal, maxVal, 4)
    return { y0: Math.min(minVal, t[0]), y1: Math.max(maxVal, t[t.length - 1]), ticks: t }
  }, [valid])

  const W = size.w
  const H = size.h
  const m = { l: 18, r: 46, t: 24, b: 24 }
  const plotW = Math.max(40, W - m.l - m.r)
  const plotH = Math.max(40, H - m.t - m.b)

  const sx = (i: number) => {
    if (cone.length <= 1) return m.l + plotW / 2
    return m.l + (i / (cone.length - 1)) * plotW
  }
  const sy = (v: number) => m.t + (1 - (v - y0) / (y1 - y0 || 1)) * plotH

  const bandPath = (loKey: keyof ConeRow, hiKey: keyof ConeRow) => {
    const pts: { x: number; lo: number; hi: number }[] = []
    cone.forEach((c, i) => {
      const lo = c[loKey] as number | null
      const hi = c[hiKey] as number | null
      if (lo != null && hi != null) pts.push({ x: sx(i), lo: sy(lo), hi: sy(hi) })
    })
    if (pts.length < 2) return ''
    const top = pts.map((p, k) => (k === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.hi.toFixed(1)).join(' ')
    const bot = [...pts].reverse().map(p => 'L' + p.x.toFixed(1) + ',' + p.lo.toFixed(1)).join(' ')
    return top + ' ' + bot + ' Z'
  }

  const linePath = (key: keyof ConeRow) => {
    let d = ''
    let pen = false
    cone.forEach((c, i) => {
      const v = c[key] as number | null
      if (v == null) { pen = false; return }
      d += (pen ? 'L' : 'M') + sx(i).toFixed(1) + ',' + sy(v).toFixed(1)
      pen = true
    })
    return d
  }

  const activeIdx = cone.findIndex(c => c.window === activeWindow)
  const shownIdx = hoverIdx != null ? hoverIdx : activeIdx >= 0 ? activeIdx : 0
  const shown = cone[shownIdx]

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * W
    let best = 0
    let bestDist = Infinity
    cone.forEach((_, i) => {
      const dist = Math.abs(sx(i) - px)
      if (dist < bestDist) {
        bestDist = dist
        best = i
      }
    })
    setHoverIdx(best)
  }

  return (
    <div ref={wrapRef} className="relative w-full h-[240px] lg:h-full lg:min-h-[160px] select-none" style={{ fontFamily: MONO }}>
      <div
        className="absolute top-0 left-0 right-0 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2 py-0.5 text-[10px] pointer-events-none"
        style={{ background: 'rgba(13,13,13,0.78)' }}
      >
        {shown ? (
          <>
            <span className="font-bold" style={{ color: C.white }}>{shown.window}d</span>
            <span style={{ color: C.amber }}>{isPt ? 'Atual' : 'Cur'} {nf(shown.current, 1)}%</span>
            <span style={{ color: C.text }}>P50 {nf(shown.p50, 1)}%</span>
            <span style={{ color: C.cyan }}>IQR {nf(shown.p25, 1)}–{nf(shown.p75, 1)}%</span>
            <span style={{ color: C.muted }}>
              {isPt ? 'Pct' : 'Rank'} {shown.percentileRank != null ? nf(shown.percentileRank, 0) + '%' : '—'}
            </span>
          </>
        ) : null}
      </div>

      <svg
        width={W}
        height={H}
        viewBox={'0 0 ' + W + ' ' + H}
        className="block w-full h-full cursor-crosshair"
        onMouseMove={onMove}
        onMouseLeave={() => setHoverIdx(null)}
        onClick={() => {
          if (hoverIdx != null && cone[hoverIdx]) onSelectWindow(cone[hoverIdx].window)
        }}
      >
        {ticks.map((t, i) => {
          const y = sy(t)
          return (
            <g key={i}>
              <line x1={m.l} x2={W - m.r} y1={y} y2={y} stroke={C.line} strokeWidth={0.7} strokeDasharray="2,3" />
              <text x={W - m.r + 5} y={y + 3} fill={C.muted} fontSize={10} fontFamily={MONO}>
                {nf(t, 0)}%
              </text>
            </g>
          )
        })}

        {cone.map((c, i) => {
          const x = sx(i)
          const isAct = c.window === activeWindow
          const isHov = hoverIdx === i
          return (
            <g key={c.window}>
              <line
                x1={x}
                x2={x}
                y1={m.t}
                y2={H - m.b}
                stroke={isHov ? C.amber : isAct ? C.cyan : C.line}
                strokeWidth={isHov || isAct ? 1 : 0.6}
                strokeDasharray={isHov || isAct ? '3,2' : undefined}
                opacity={isHov ? 0.85 : isAct ? 0.55 : 0.4}
              />
              <text
                x={x}
                y={H - 7}
                textAnchor="middle"
                fill={isAct ? C.amber : C.muted}
                fontWeight={isAct ? 700 : 400}
                fontSize={10}
                fontFamily={MONO}
              >
                {c.window}d
              </text>
            </g>
          )
        })}

        <path d={bandPath('min', 'max')} fill={C.blue} fillOpacity={0.1} />
        <path d={bandPath('p10', 'p90')} fill={C.blue} fillOpacity={0.18} />
        <path d={bandPath('p25', 'p75')} fill={C.cyan} fillOpacity={0.24} />

        <path d={linePath('max')} fill="none" stroke={C.down} strokeWidth={1} strokeDasharray="2,3" opacity={0.65} />
        <path d={linePath('min')} fill="none" stroke={C.up} strokeWidth={1} strokeDasharray="2,3" opacity={0.65} />
        <path d={linePath('p90')} fill="none" stroke={C.amber} strokeWidth={1} strokeDasharray="4,3" opacity={0.55} />
        <path d={linePath('p10')} fill="none" stroke={C.cyan} strokeWidth={1} strokeDasharray="4,3" opacity={0.45} />

        <path d={linePath('p50')} fill="none" stroke={tc('#d4d4d4')} strokeWidth={1.5} strokeDasharray="5,3" />
        <path d={linePath('current')} fill="none" stroke={C.amber} strokeWidth={2.4} />

        {cone.map((c, i) => {
          if (c.current == null) return null
          const x = sx(i)
          const y = sy(c.current)
          const isAct = c.window === activeWindow
          return (
            <g key={'pt-' + c.window}>
              {isAct && <circle cx={x} cy={y} r={6.5} fill={C.amber} fillOpacity={0.22} stroke={C.amber} strokeWidth={1} />}
              <circle cx={x} cy={y} r={isAct ? 3.8 : 3} fill={C.amber} stroke={C.bg} strokeWidth={1} />
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export function VolRegimeChart({
  series,
  thresholds,
  activeWindow,
}: {
  series: VolSeriesPoint[]
  thresholds: VolThresholds
  activeWindow: number
}) {
  const isPt = lang() === 'pt'
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ w: 640, h: 360 })
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => {
      const w = Math.max(260, Math.floor(el.clientWidth))
      const h = Math.max(180, Math.floor(el.clientHeight))
      setSize(prev => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const showExtraActive = activeWindow !== 21 && activeWindow !== 63

  const { y0, y1, ticks } = useMemo(() => {
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < series.length; i++) {
      const p = series[i]
      for (const v of [p.v21, p.v63, p.ewma, showExtraActive ? p.active : null]) {
        if (v != null && Number.isFinite(v)) {
          if (v < lo) lo = v
          if (v > hi) hi = v
        }
      }
    }
    for (const tv of [thresholds.p25, thresholds.p75, thresholds.p90]) {
      if (tv != null && Number.isFinite(tv)) {
        if (tv < lo) lo = tv
        if (tv > hi) hi = tv
      }
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { y0: 0, y1: 50, ticks: [0, 25, 50] }
    const pad = Math.max((hi - lo) * 0.08, 1)
    const minVal = Math.max(0, lo - pad)
    const maxVal = hi + pad
    const t = niceTicks(minVal, maxVal, 5)
    return { y0: Math.min(minVal, t[0]), y1: Math.max(maxVal, t[t.length - 1]), ticks: t }
  }, [series, thresholds, showExtraActive])

  const W = size.w
  const H = size.h
  const m = { l: 10, r: 50, t: 26, b: 24 }
  const plotW = Math.max(40, W - m.l - m.r)
  const plotH = Math.max(40, H - m.t - m.b)
  const n = series.length

  const sx = (i: number) => (n <= 1 ? m.l : m.l + (i / (n - 1)) * plotW)
  const sy = (v: number) => m.t + (1 - (v - y0) / (y1 - y0 || 1)) * plotH

  const buildPath = (getter: (p: VolSeriesPoint) => number | null) => {
    const step = Math.max(1, Math.floor(n / Math.max(plotW * 1.5, 400)))
    let d = ''
    let pen = false
    for (let i = 0; i < n; i += step) {
      const v = getter(series[i])
      if (v == null || !Number.isFinite(v)) { pen = false; continue }
      d += (pen ? 'L' : 'M') + sx(i).toFixed(1) + ',' + sy(v).toFixed(1)
      pen = true
    }
    if (n > 1 && (n - 1) % step !== 0) {
      const v = getter(series[n - 1])
      if (v != null && Number.isFinite(v)) {
        d += (pen ? 'L' : 'M') + sx(n - 1).toFixed(1) + ',' + sy(v).toFixed(1)
      }
    }
    return d
  }

  const p21 = useMemo(() => buildPath(p => p.v21), [series, W, H, y0, y1])
  const p63 = useMemo(() => buildPath(p => p.v63), [series, W, H, y0, y1])
  const pEwma = useMemo(() => buildPath(p => p.ewma), [series, W, H, y0, y1])
  const pAct = useMemo(() => (showExtraActive ? buildPath(p => p.active) : ''), [series, showExtraActive, W, H, y0, y1])

  const xTicks = useMemo(() => {
    if (!n) return []
    const count = Math.max(3, Math.min(7, Math.floor(plotW / 86)))
    const out: { i: number; label: string }[] = []
    for (let k = 0; k < count; k++) {
      const i = Math.round((k / (count - 1)) * (n - 1))
      const t = series[i]?.time
      if (t) out.push({ i, label: dBR(t) })
    }
    return out
  }, [series, n, plotW])

  const shown = hoverIdx != null && series[hoverIdx] ? series[hoverIdx] : series[n - 1]

  const indexFromClientX = (clientX: number, rect: DOMRect) => {
    const px = ((clientX - rect.left) / rect.width) * W
    const frac = Math.max(0, Math.min(1, (px - m.l) / (plotW || 1)))
    return Math.round(frac * Math.max(0, n - 1))
  }

  const yP25 = thresholds.p25 != null ? sy(thresholds.p25) : null
  const yP75 = thresholds.p75 != null ? sy(thresholds.p75) : null
  const yP90 = thresholds.p90 != null ? sy(thresholds.p90) : null
  const yTop = m.t
  const yBot = H - m.b

  return (
    <div ref={wrapRef} className="relative w-full h-[260px] lg:h-full lg:min-h-[180px] select-none" style={{ fontFamily: MONO }}>
      <div
        className="absolute top-0 left-0 right-0 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2 py-0.5 text-[10px] pointer-events-none"
        style={{ background: 'rgba(13,13,13,0.82)' }}
      >
        {shown ? (
          <>
            <span style={{ color: C.muted }}>{dBR(shown.time)}</span>
            <span style={{ color: C.white }}>21d {nf(shown.v21, 1)}%</span>
            <span style={{ color: C.amber }}>63d {nf(shown.v63, 1)}%</span>
            <span style={{ color: C.cyan }}>EWMA {nf(shown.ewma, 1)}%</span>
            {showExtraActive && <span style={{ color: C.purple }}>{activeWindow}d {nf(shown.active, 1)}%</span>}
            <span className="font-bold" style={{ color: regimeColor(shown.regime) }}>
              ● {regimeLabel(shown.regime, isPt)}
            </span>
          </>
        ) : null}
      </div>

      <svg
        width={W}
        height={H}
        viewBox={'0 0 ' + W + ' ' + H}
        className="block w-full h-full cursor-crosshair"
        onMouseMove={e => setHoverIdx(indexFromClientX(e.clientX, e.currentTarget.getBoundingClientRect()))}
        onMouseLeave={() => setHoverIdx(null)}
        onTouchMove={e => {
          const t = e.touches[0]
          if (t) setHoverIdx(indexFromClientX(t.clientX, e.currentTarget.getBoundingClientRect()))
        }}
        onTouchEnd={() => setHoverIdx(null)}
      >
        {yP90 != null && yP90 > yTop && (
          <rect x={m.l} y={yTop} width={plotW} height={Math.max(0, yP90 - yTop)} fill={C.down} fillOpacity={0.09} />
        )}
        {yP90 != null && yP75 != null && yP75 > yP90 && (
          <rect x={m.l} y={yP90} width={plotW} height={Math.max(0, yP75 - yP90)} fill={C.amber} fillOpacity={0.08} />
        )}
        {yP25 != null && yBot > yP25 && (
          <rect x={m.l} y={yP25} width={plotW} height={Math.max(0, yBot - yP25)} fill={C.up} fillOpacity={0.07} />
        )}

        {ticks.map((t, i) => {
          const y = sy(t)
          return (
            <g key={i}>
              <line x1={m.l} x2={W - m.r} y1={y} y2={y} stroke={C.line} strokeWidth={0.65} strokeDasharray="2,3" />
              <text x={W - m.r + 5} y={y + 3} fill={C.muted} fontSize={10} fontFamily={MONO}>
                {nf(t, 0)}%
              </text>
            </g>
          )
        })}

        {[
          { y: yP90, label: 'P90', color: C.down },
          { y: yP75, label: 'P75', color: C.amber },
          { y: yP25, label: 'P25', color: C.up },
        ].map(th =>
          th.y != null ? (
            <g key={th.label}>
              <line x1={m.l} x2={W - m.r} y1={th.y} y2={th.y} stroke={th.color} strokeWidth={1} strokeDasharray="4,3" opacity={0.75} />
              <text x={m.l + 4} y={th.y - 3} fill={th.color} fontSize={9} fontWeight={700} fontFamily={MONO} opacity={0.9}>
                {th.label}
              </text>
            </g>
          ) : null,
        )}

        {xTicks.map((xt, k) => (
          <text
            key={k}
            x={sx(xt.i)}
            y={H - 7}
            textAnchor={k === 0 ? 'start' : k === xTicks.length - 1 ? 'end' : 'middle'}
            fill={C.muted}
            fontSize={10}
            fontFamily={MONO}
          >
            {xt.label}
          </text>
        ))}

        <path d={pEwma} fill="none" stroke={C.cyan} strokeWidth={1.3} opacity={0.9} />
        <path d={p63} fill="none" stroke={C.amber} strokeWidth={1.5} />
        <path d={p21} fill="none" stroke={C.white} strokeWidth={1.6} />
        {showExtraActive && <path d={pAct} fill="none" stroke={C.purple} strokeWidth={1.7} />}

        {hoverIdx != null && series[hoverIdx] && (
          <line
            x1={sx(hoverIdx)}
            x2={sx(hoverIdx)}
            y1={yTop}
            y2={yBot}
            stroke={C.muted}
            strokeWidth={0.9}
            strokeDasharray="2,2"
          />
        )}
      </svg>
    </div>
  )
}
