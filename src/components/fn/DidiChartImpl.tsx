'use client'
import { tc } from '../../lib/themeRuntime'
import { numLocale, lang } from '../../lib/settings'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  TrackingModeExitMode,
  createChart,
  LineSeries,
  CandlestickSeries,
  BaselineSeries,
  LineStyle,
  CrosshairMode,
} from 'lightweight-charts'
import { C, MONO, useFit, useFitH } from './kit'
import { attachChartInteractions } from '../../lib/chartInteract'
import { priceDecimals } from '../../lib/studies.mjs'
import type { DidiBundle } from '../../lib/didi'

const COLORS = {
  ma200: '#F5D033',
  ma100: '#FFA028',
  ma50: '#FF4D4D',
  trix: '#FFA028',
  trixSig: '#E8E8E8',
  rsi: '#E8E8E8',
  curta: '#3DDC84',
  longa: '#FF4D4D',
  zero: '#FFFFFF',
  ddLine: '#E8E8E8',
} as const

type HoverVals = {
  time: string
  close: number | null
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

export default function DidiChartImpl({
  bundle,
  tickerLabel,
  shortP,
  midP,
  longP,
  trixP = 15,
  trixSig = 9,
  rsiP = 14,
  height = 680,
}: {
  bundle: DidiBundle
  tickerLabel: string
  shortP: number
  midP: number
  longP: number
  trixP?: number
  trixSig?: number
  rsiP?: number
  height?: number
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const fitH = useFitH(height, 340)
  const { active } = useFit()
  // mobile (<1024px): altura generosa para os 5 painéis; desktop: encaixa na viewport sem scroll
  const h = active ? fitH : 760
  const isPt = lang() === 'pt'
  const loc = numLocale()
  const pDec = useMemo(() => priceDecimals(bundle.candles), [bundle.candles])

  const defaultVals: HoverVals = useMemo(
    () => ({
      time: bundle.last.time,
      close: bundle.last.close,
      ma50: bundle.last.ma50,
      ma100: bundle.last.ma100,
      ma200: bundle.last.ma200,
      trix: bundle.last.trix,
      trixSignal: bundle.last.trixSignal,
      rsi: bundle.last.rsi,
      curta: bundle.last.curta,
      longa: bundle.last.longa,
      drawdown: bundle.last.drawdown,
    }),
    [bundle],
  )
  const [vals, setVals] = useState<HoverVals>(defaultVals)
  const [paneTops, setPaneTops] = useState<number[]>([0, 0, 0, 0, 0])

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
        attributionLogo: false,
        panes: { separatorColor: tc('#3a3a3a'), separatorHoverColor: tc('#666'), enableResize: true },
      },
      grid: {
        vertLines: { color: tc('#242424'), style: LineStyle.Dotted },
        horzLines: { color: tc('#242424'), style: LineStyle.Dotted },
      },
      rightPriceScale: { borderColor: tc('#3a3a3a') },
      timeScale: { borderColor: tc('#3a3a3a'), rightOffset: 3, fixLeftEdge: true, timeVisible: false, secondsVisible: false },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: tc('#777'), style: LineStyle.Dashed, labelBackgroundColor: C.amber },
        horzLine: { color: tc('#777'), style: LineStyle.Dashed, labelBackgroundColor: C.amber },
      },
      localization: { locale: loc },
      handleScroll: { vertTouchDrag: false },
      trackingMode: { exitMode: TrackingModeExitMode.OnTouchEnd },
    })

    // Pane 0: Candles + MA200 (amarela mais espessa), MA100 (laranja tracejada), MA50 (vermelha tracejada)
    const sCandle = chart.addSeries(
      CandlestickSeries,
      {
        upColor: C.white,
        borderUpColor: C.white,
        wickUpColor: C.white,
        downColor: C.blue,
        borderDownColor: C.blue,
        wickDownColor: C.blue,
        priceFormat: priceFmt(pDec, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
      },
      0,
    )
    sCandle.setData(bundle.candles as any)

    const sMa200 = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.ma200),
        lineWidth: 2 as any,
        lineStyle: LineStyle.Solid,
        priceFormat: priceFmt(pDec, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: false,
      },
      0,
    )
    sMa200.setData(bundle.ma200 as any)

    const sMa100 = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.ma100),
        lineWidth: 1 as any,
        lineStyle: LineStyle.Dashed,
        priceFormat: priceFmt(pDec, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: false,
      },
      0,
    )
    sMa100.setData(bundle.ma100 as any)

    const sMa50 = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.ma50),
        lineWidth: 1 as any,
        lineStyle: LineStyle.Dashed,
        priceFormat: priceFmt(pDec, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: false,
      },
      0,
    )
    sMa50.setData(bundle.ma50 as any)

    // Pane 1: TRIX (laranja) + MME/EMA (branco)
    const sTrix = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.trix),
        lineWidth: 2 as any,
        lineStyle: LineStyle.Solid,
        priceFormat: priceFmt(4, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      },
      1,
    )
    sTrix.setData(bundle.trix as any)
    sTrix.createPriceLine({
      price: 0,
      color: tc('#555'),
      lineWidth: 1,
      lineStyle: LineStyle.SparseDotted,
      axisLabelVisible: false,
      title: '',
    })

    const sTrixSig = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.trixSig),
        lineWidth: 1 as any,
        lineStyle: LineStyle.Solid,
        priceFormat: priceFmt(4, false, loc),
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: true,
      },
      1,
    )
    sTrixSig.setData(bundle.trixSignal as any)

    // Pane 2: RSI (branco) com tracejados em 30 e 70
    const sRsi = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.rsi),
        lineWidth: 1 as any,
        lineStyle: LineStyle.Solid,
        priceFormat: priceFmt(2, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      },
      2,
    )
    sRsi.setData(bundle.rsi as any)
    sRsi.createPriceLine({
      price: 70,
      color: tc('#9a9a9a'),
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '',
    })
    sRsi.createPriceLine({
      price: 30,
      color: tc('#9a9a9a'),
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '',
    })

    // Pane 3: Agulhada do Didi — Curta (verde), Longa (vermelha), Zero absoluto (branca tracejada em destaque)
    const sCurta = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.curta),
        lineWidth: 2 as any,
        lineStyle: LineStyle.Solid,
        priceFormat: priceFmt(4, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      },
      3,
    )
    sCurta.setData(bundle.curta as any)
    sCurta.createPriceLine({
      price: 0,
      color: tc(COLORS.zero),
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '',
    })

    const sLonga = chart.addSeries(
      LineSeries,
      {
        color: tc(COLORS.longa),
        lineWidth: 2 as any,
        lineStyle: LineStyle.Solid,
        priceFormat: priceFmt(4, false, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      },
      3,
    )
    sLonga.setData(bundle.longa as any)

    // Pane 4: Drawdown (%) — área preenchida em vermelho abaixo de zero
    const sDd = chart.addSeries(
      BaselineSeries,
      {
        baseValue: { type: 'price', price: 0 },
        topLineColor: 'transparent',
        topFillColor1: 'transparent',
        topFillColor2: 'transparent',
        bottomLineColor: tc(COLORS.ddLine),
        bottomFillColor1: tc('rgba(235,45,45,0.72)'),
        bottomFillColor2: tc('rgba(160,20,30,0.22)'),
        lineWidth: 1 as any,
        priceFormat: priceFmt(2, true, loc),
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      },
      4,
    )
    sDd.setData(bundle.drawdown as any)
    sDd.createPriceLine({
      price: 0,
      color: tc('#777'),
      lineWidth: 1,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title: '',
    })

    const stretches = [0.42, 0.145, 0.145, 0.145, 0.145]
    const ps = chart.panes()
    stretches.forEach((st, i) => {
      if (ps[i]) ps[i].setStretchFactor(st)
    })

    chart.timeScale().fitContent()
    const detach = attachChartInteractions(chart, el, { onReset: () => chart.timeScale().fitContent() })

    // Atualiza a posição vertical das legendas de cada painel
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

    // Atualiza legendas ao mover o crosshair (volta ao último valor ao sair)
    const readVal = (param: any, ser: any) => {
      const d = param.seriesData.get(ser)
      if (!d) return null
      if (typeof d.close === 'number') return d.close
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
        close: readVal(param, sCandle),
        ma50: readVal(param, sMa50),
        ma100: readVal(param, sMa100),
        ma200: readVal(param, sMa200),
        trix: readVal(param, sTrix),
        trixSignal: readVal(param, sTrixSig),
        rsi: readVal(param, sRsi),
        curta: readVal(param, sCurta),
        longa: readVal(param, sLonga),
        drawdown: readVal(param, sDd),
      })
    })

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      el.removeEventListener('pointerup', onPointerUp)
      detach()
      chart.remove()
    }
  }, [bundle, loc, pDec, defaultVals])

  const badgeStyle = (top: number): React.CSSProperties => ({
    position: 'absolute',
    top: top + 3,
    left: active ? 6 : 4,
    right: active ? 68 : 54,
    zIndex: 3,
    pointerEvents: 'none',
    fontFamily: MONO,
    fontSize: active ? 10.5 : 9.5,
    lineHeight: active ? '14px' : '13px',
    display: 'flex',
    flexWrap: 'wrap',
    gap: active ? '2px 10px' : '1px 6px',
    padding: active ? '1px 5px' : '1px 4px',
    background: tc('rgba(16,16,16,0.72)'),
    borderRadius: 2,
    whiteSpace: 'nowrap',
  })

  const trixSigLbl = (isPt ? 'MME' : 'EMA') + '(' + trixSig + ')'
  const rsiLbl = (isPt ? 'IFR' : 'RSI') + '(' + rsiP + ')'

  return (
    <div style={{ height: h, position: 'relative' }} data-didi-chart>
      <div ref={ref} style={{ width: '100%', height: '100%' }} />

      {/* Legenda Painel 0: Preço + Médias Móveis */}
      <div style={badgeStyle(paneTops[0] ?? 0)} data-didi-legend="price">
        <span style={{ color: C.white, fontWeight: 700 }}>
          {tickerLabel} {fmtNum(vals.close, pDec, loc)}
        </span>
        <span style={{ color: tc(COLORS.ma50) }}>MA50 {fmtNum(vals.ma50, pDec, loc)}</span>
        <span style={{ color: tc(COLORS.ma100) }}>MA100 {fmtNum(vals.ma100, pDec, loc)}</span>
        <span style={{ color: tc(COLORS.ma200) }}>MA200 {fmtNum(vals.ma200, pDec, loc)}</span>
      </div>

      {/* Legenda Painel 1: TRIX + MME */}
      {paneTops[1] > 0 && (
        <div style={badgeStyle(paneTops[1])} data-didi-legend="trix">
          <span style={{ color: tc(COLORS.trix) }}>
            TRIX({trixP}) {fmtNum(vals.trix, 4, loc)}
          </span>
          <span style={{ color: tc(COLORS.trixSig) }}>
            {trixSigLbl} {fmtNum(vals.trixSignal, 4, loc)}
          </span>
        </div>
      )}

      {/* Legenda Painel 2: RSI */}
      {paneTops[2] > 0 && (
        <div style={badgeStyle(paneTops[2])} data-didi-legend="rsi">
          <span style={{ color: tc(COLORS.rsi) }}>
            {rsiLbl} {fmtNum(vals.rsi, 2, loc)}
          </span>
          <span style={{ color: C.muted }}>30 / 70</span>
        </div>
      )}

      {/* Legenda Painel 3: Agulhada do Didi */}
      {paneTops[3] > 0 && (
        <div style={badgeStyle(paneTops[3])} data-didi-legend="didi">
          <span style={{ color: C.muted }}>
            {isPt ? 'Agulhada' : 'Didi'} ({shortP}/{midP}/{longP})
          </span>
          <span style={{ color: tc(COLORS.curta) }}>
            {isPt ? 'Curta' : 'Short'} {fmtNum(vals.curta, 4, loc)}
          </span>
          <span style={{ color: tc(COLORS.longa) }}>
            {isPt ? 'Longa' : 'Long'} {fmtNum(vals.longa, 4, loc)}
          </span>
          <span style={{ color: tc(COLORS.zero) }}>Zero 0</span>
        </div>
      )}

      {/* Legenda Painel 4: Drawdown (%) */}
      {paneTops[4] > 0 && (
        <div style={badgeStyle(paneTops[4])} data-didi-legend="drawdown">
          <span style={{ color: tc(COLORS.ma50) }}>
            Drawdown (%) {fmtNum(vals.drawdown, 2, loc, '%')}
          </span>
          <span style={{ color: C.muted }}>
            {isPt ? 'Máx' : 'Max'} {fmtNum(bundle.maxDrawdown, 2, loc, '%')}
          </span>
        </div>
      )}
    </div>
  )
}
