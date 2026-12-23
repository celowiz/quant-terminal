'use client'
import { tc } from '../../lib/themeRuntime'
import { numLocale, lang } from '../../lib/settings'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  TrackingModeExitMode,
  createChart,
  LineSeries,
  BaselineSeries,
  LineStyle,
  CrosshairMode,
} from 'lightweight-charts'
import { C, MONO, useFit, useFitH } from './kit'
import { attachChartInteractions } from '../../lib/chartInteract'
import type { BtstResult } from '../../lib/btst'

const COLORS = {
  strat: '#FFA028',
  bh: '#9AA4B2',
  ddLine: '#E8E8E8',
  bhDd: '#788292',
} as const

type HoverVals = {
  time: string
  strategy: number | null
  bh: number | null
  drawdown: number | null
  bhDrawdown: number | null
}

const fmtNum = (v: number | null | undefined, d: number, loc: string, suffix = '') =>
  v == null || !Number.isFinite(v)
    ? '—'
    : v.toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d }) + suffix

const priceFmt = (d: number, pct: boolean, loc: string) =>
  ({
    type: 'custom',
    minMove: 1 / 10 ** d,
    formatter: (v: number) =>
      v.toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d }) + (pct ? '%' : ''),
  }) as any

export default function BtstChartImpl({
  result,
  tickerLabel,
  strategyLabel,
  height = 560,
}: {
  result: BtstResult
  tickerLabel: string
  strategyLabel: string
  height?: number
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const fitH = useFitH(height, 260)
  const { active } = useFit()
  const h = active ? fitH : 440
  const isPt = lang() === 'pt'
  const loc = numLocale()

  const defaultVals: HoverVals = useMemo(
    () => ({
      time: result.last.time,
      strategy: result.last.strategy,
      bh: result.last.bh,
      drawdown: result.last.drawdown,
      bhDrawdown: result.last.bhDrawdown,
    }),
    [result],
  )
  const [vals, setVals] = useState<HoverVals>(defaultVals)
  const [paneTops, setPaneTops] = useState<number[]>([0, 0])

  useEffect(() => {
    setVals(defaultVals)
  }, [defaultVals])

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { color: tc('#101010') },
        textColor: tc('#8a8a8a'),
        fontFamily: MONO,
        fontSize: 11,
        panes: {
          separatorColor: tc('#2a2a2a'),
          separatorHoverColor: tc('#FFA028'),
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: tc('#1b1b1b') },
        horzLines: { color: tc('#1b1b1b') },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: tc('#2a2a2a') },
      timeScale: { borderColor: tc('#2a2a2a'), timeVisible: false },
      trackingMode: { exitMode: TrackingModeExitMode.OnTouchEnd },
    })

    // Pane 0: Curva de Capital (base 100) — Estratégia vs Buy & Hold
    const sStrat = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.strat),
        lineWidth: 2 as any,
        lineStyle: LineStyle.Solid,
        priceFormat: priceFmt(2, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      },
      0,
    )
    sStrat.setData(result.equityCurve as any)
    sStrat.createPriceLine({
      price: 100,
      color: tc('#444'),
      lineWidth: 1,
      lineStyle: LineStyle.SparseDotted,
      axisLabelVisible: false,
      title: '',
    })

    const sBh = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.bh),
        lineWidth: 1 as any,
        lineStyle: LineStyle.Dashed,
        priceFormat: priceFmt(2, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      },
      0,
    )
    sBh.setData(result.bhCurve as any)

    // Pane 1: Drawdown (%) — Estratégia (área vermelha) vs Buy & Hold (tracejado cinza)
    const sDd = chart.addSeries(
      BaselineSeries,
      {
        baseValue: { type: 'price', price: 0 },
        topLineColor: 'transparent',
        topFillColor1: 'transparent',
        topFillColor2: 'transparent',
        bottomLineColor: tc(COLORS.ddLine),
        bottomFillColor1: tc('rgba(235,45,45,0.68)'),
        bottomFillColor2: tc('rgba(160,20,30,0.20)'),
        lineWidth: 1 as any,
        priceFormat: priceFmt(2, true, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      },
      1,
    )
    sDd.setData(result.drawdownCurve as any)
    sDd.createPriceLine({
      price: 0,
      color: tc('#666'),
      lineWidth: 1,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title: '',
    })

    const sBhDd = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.bhDd),
        lineWidth: 1 as any,
        lineStyle: LineStyle.Dashed,
        priceFormat: priceFmt(2, true, loc),
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: true,
      },
      1,
    )
    sBhDd.setData(result.bhDrawdownCurve as any)

    const ps = chart.panes()
    if (ps[0]) ps[0].setStretchFactor(0.68)
    if (ps[1]) ps[1].setStretchFactor(0.32)

    chart.timeScale().fitContent()
    const detach = attachChartInteractions(chart, el, { onReset: () => chart.timeScale().fitContent() })

    const syncTops = () => {
      const curPanes = chart.panes()
      const tops: number[] = []
      let acc = 0
      for (let i = 0; i < curPanes.length; i++) {
        tops.push(acc)
        acc += curPanes[i].getHeight()
      }
      setPaneTops(prev => (prev.length === tops.length && prev.every((v, i) => Math.abs(v - tops[i]) < 1) ? prev : tops))
    }
    const raf = requestAnimationFrame(syncTops)
    const ro = new ResizeObserver(() => requestAnimationFrame(syncTops))
    ro.observe(el)
    const onPointerUp = () => requestAnimationFrame(syncTops)
    el.addEventListener('pointerup', onPointerUp)

    const readVal = (param: any, ser: any) => {
      const d = param.seriesData.get(ser)
      if (!d) return null
      if (typeof d.value === 'number') return d.value
      return null
    }
    chart.subscribeCrosshairMove(param => {
      if (!param.time || !param.point) {
        setVals(defaultVals)
        return
      }
      setVals({
        time: String(param.time),
        strategy: readVal(param, sStrat),
        bh: readVal(param, sBh),
        drawdown: readVal(param, sDd),
        bhDrawdown: readVal(param, sBhDd),
      })
    })

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      el.removeEventListener('pointerup', onPointerUp)
      detach()
      chart.remove()
    }
  }, [result, loc, defaultVals])

  const badgeStyle = (top: number): React.CSSProperties => ({
    position: 'absolute',
    top: top + 3,
    left: 6,
    right: 68,
    zIndex: 3,
    pointerEvents: 'none',
    fontFamily: MONO,
    fontSize: 10.5,
    lineHeight: '14px',
    display: 'flex',
    flexWrap: 'wrap',
    gap: '2px 10px',
    padding: '1px 5px',
    background: tc('rgba(16,16,16,0.78)'),
    borderRadius: 2,
  })

  return (
    <div style={{ height: h, position: 'relative' }} data-btst-chart>
      <div ref={ref} style={{ width: '100%', height: '100%' }} />

      {/* Legenda Painel 0: Curva de Capital (Base 100) */}
      <div style={badgeStyle(paneTops[0] ?? 0)} data-btst-legend="equity">
        <span style={{ color: tc(COLORS.strat), fontWeight: 700 }}>
          {strategyLabel} {fmtNum(vals.strategy, 2, loc)}
        </span>
        <span style={{ color: tc(COLORS.bh) }}>
          Buy &amp; Hold ({tickerLabel}) {fmtNum(vals.bh, 2, loc)}
        </span>
        <span style={{ color: C.muted }}>Base 100</span>
      </div>

      {/* Legenda Painel 1: Drawdown (%) */}
      {paneTops[1] > 0 && (
        <div style={badgeStyle(paneTops[1])} data-btst-legend="drawdown">
          <span style={{ color: C.down }}>
            DD {fmtNum(vals.drawdown, 2, loc, '%')}
          </span>
          <span style={{ color: tc(COLORS.bhDd) }}>
            B&amp;H DD {fmtNum(vals.bhDrawdown, 2, loc, '%')}
          </span>
          <span style={{ color: C.muted }}>
            {isPt ? 'Máx' : 'Max'} {fmtNum(result.metrics.maxDrawdown, 2, loc, '%')}
          </span>
        </div>
      )}
    </div>
  )
}
