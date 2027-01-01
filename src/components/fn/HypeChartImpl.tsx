'use client'
/** HYPE intraday & historical chart (lightweight-charts v5): area/candles, dashed previous-close line, volume pane. */
import { useEffect, useRef, useState } from 'react'
import {
  TrackingModeExitMode,
  createChart,
  AreaSeries,
  CandlestickSeries,
  HistogramSeries,
  LineStyle,
  CrosshairMode,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import { numLocale, lang } from '../../lib/settings'
import { tc } from '../../lib/themeRuntime'
import { T } from '../terminal/chartTheme'
import { C, MONO, big } from './kit'
import { attachChartInteractions } from '../../lib/chartInteract'
import type { HypeCandle } from '../../lib/hype.mjs'

const L = (en: string, pt: string) => (lang() === 'pt' ? pt : en)

const fmtTimeBRT = (sec: number, showDate: boolean) => {
  const d = new Date(sec * 1000)
  return new Intl.DateTimeFormat(lang() === 'pt' ? 'pt-BR' : 'en-US', {
    timeZone: 'America/Sao_Paulo',
    ...(showDate ? { day: '2-digit', month: '2-digit' } : {}),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

const fmtDateBRT = (sec: number) =>
  new Intl.DateTimeFormat(lang() === 'pt' ? 'pt-BR' : 'en-US', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).format(new Date(sec * 1000))

export type HypeChartProps = {
  bars: HypeCandle[]
  kind: 'area' | 'candle'
  prevClose: number | null
  decimals: number
  isDaily: boolean
  showVolume?: boolean
  height?: number
}

export default function HypeChartImpl({
  bars,
  kind,
  prevClose,
  decimals,
  isDaily,
  showVolume = true,
  height,
}: HypeChartProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [hov, setHov] = useState<HypeCandle | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || !bars.length) return

    const loc = numLocale()
    const fmtPx = (v: number) =>
      v.toLocaleString(loc, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

    const chart: IChartApi = createChart(el, {
      autoSize: true,
      layout: {
        background: { color: T.bg },
        textColor: T.axis,
        fontFamily: MONO,
        fontSize: 11,
        attributionLogo: false,
        panes: { separatorColor: tc('#2a2a2a'), separatorHoverColor: tc('#555'), enableResize: true },
      },
      grid: {
        vertLines: { color: T.grid, style: LineStyle.Dotted },
        horzLines: { color: T.grid, style: LineStyle.Dotted },
      },
      rightPriceScale: { borderColor: tc('#2f2f2f') },
      timeScale: {
        borderColor: tc('#2f2f2f'),
        rightOffset: 4,
        fixLeftEdge: true,
        timeVisible: !isDaily,
        secondsVisible: false,
        tickMarkFormatter: (time: UTCTimestamp) =>
          isDaily ? fmtDateBRT(Number(time)) : fmtTimeBRT(Number(time), false),
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: tc('#777'), style: LineStyle.Dashed, labelBackgroundColor: C.amber },
        horzLine: { color: tc('#777'), style: LineStyle.Dashed, labelBackgroundColor: C.amber },
      },
      localization: {
        locale: loc,
        timeFormatter: (time: UTCTimestamp) =>
          isDaily ? fmtDateBRT(Number(time)) : fmtTimeBRT(Number(time), true),
      },
      handleScroll: { vertTouchDrag: false },
      trackingMode: { exitMode: TrackingModeExitMode.OnTouchEnd },
    })

    const autoscaleInfoProvider = (orig: () => any) => {
      const r = orig()
      if (!r?.priceRange || prevClose == null || !Number.isFinite(prevClose)) return r
      return {
        ...r,
        priceRange: {
          minValue: Math.min(r.priceRange.minValue, prevClose),
          maxValue: Math.max(r.priceRange.maxValue, prevClose),
        },
      }
    }

    const priceFormat = {
      type: 'custom' as const,
      minMove: 1 / 10 ** decimals,
      formatter: fmtPx,
    }

    const mainSeries =
      kind === 'candle'
        ? chart.addSeries(CandlestickSeries, {
            upColor: tc('#FFFFFF'),
            downColor: tc('#007ffe'),
            borderUpColor: tc('#FFFFFF'),
            borderDownColor: tc('#007ffe'),
            wickUpColor: tc('#FFFFFF'),
            wickDownColor: tc('#007ffe'),
            priceFormat,
            priceLineColor: C.amber,
            priceLineWidth: 1,
            priceLineStyle: LineStyle.Solid,
            lastValueVisible: true,
            autoscaleInfoProvider,
          })
        : chart.addSeries(AreaSeries, {
            lineColor: tc('#FFFFFF'),
            lineWidth: 2,
            topColor: 'rgba(28, 78, 158, 0.50)',
            bottomColor: 'rgba(10, 26, 56, 0.10)',
            priceFormat,
            priceLineColor: C.amber,
            priceLineWidth: 1,
            priceLineStyle: LineStyle.Solid,
            lastValueVisible: true,
            autoscaleInfoProvider,
          })

    if (kind === 'candle') {
      mainSeries.setData(
        bars.map(b => ({ time: b.t as UTCTimestamp, open: b.o, high: b.h, low: b.l, close: b.c }))
      )
    } else {
      mainSeries.setData(bars.map(b => ({ time: b.t as UTCTimestamp, value: b.c })))
    }

    if (prevClose != null && Number.isFinite(prevClose)) {
      mainSeries.createPriceLine({
        price: prevClose,
        color: C.amber,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: '',
      })
    }

    if (showVolume && bars.some(b => b.v > 0)) {
      const vol = chart.addSeries(
        HistogramSeries,
        {
          color: tc('#7189aa'),
          priceFormat: { type: 'volume' },
          priceLineVisible: false,
          lastValueVisible: false,
        },
        1,
      )
      vol.setData(bars.map(b => ({ time: b.t as UTCTimestamp, value: b.v, color: tc('#7189aa') })))
      try {
        chart.panes()[1]?.setStretchFactor(0.2)
      } catch { /* ignore */ }
    }

    const byT = new Map(bars.map(b => [b.t, b]))
    chart.subscribeCrosshairMove(param => {
      if (!param.time) { setHov(null); return }
      const b = byT.get(Number(param.time)) || null
      setHov(b)
    })

    chart.timeScale().fitContent()
    const detach = attachChartInteractions(chart, el)
    return () => {
      detach()
      chart.remove()
    }
  }, [bars, kind, prevClose, decimals, isDaily, showVolume])

  const loc = numLocale()
  const fp = (v: number) =>
    v.toLocaleString(loc, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

  return (
    <div className="relative w-full h-full min-h-[220px]" style={height ? { height } : undefined}>
      {hov && (
        <div
          className="absolute top-1 left-2 z-10 pointer-events-none px-1.5 py-0.5 text-[11px] flex flex-wrap gap-x-2.5 gap-y-0.5"
          style={{ background: 'rgba(10,10,10,0.86)', border: `1px solid ${C.line}`, fontFamily: MONO }}
        >
          <span style={{ color: C.amber }}>{isDaily ? fmtDateBRT(hov.t) : fmtTimeBRT(hov.t, true)}</span>
          <span><span style={{ color: C.muted }}>O</span> <span style={{ color: C.white }}>{fp(hov.o)}</span></span>
          <span><span style={{ color: C.muted }}>H</span> <span style={{ color: C.white }}>{fp(hov.h)}</span></span>
          <span><span style={{ color: C.muted }}>L</span> <span style={{ color: C.white }}>{fp(hov.l)}</span></span>
          <span><span style={{ color: C.muted }}>C</span> <span style={{ color: C.white }}>{fp(hov.c)}</span></span>
          <span><span style={{ color: C.muted }}>{L('Vol', 'Vol')}</span> <span style={{ color: C.text }}>{big(hov.v, 1)}</span></span>
        </div>
      )}
      <div ref={ref} className="w-full h-full" />
    </div>
  )
}
