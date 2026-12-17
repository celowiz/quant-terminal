'use client'
import { tc } from '../../lib/themeRuntime'
/** Gráfico genérico multi-painel (lightweight-charts v5) no estilo do terminal. */
import { numLocale, lang } from '../../lib/settings'
import { useEffect, useRef, useState } from 'react'
import { TrackingModeExitMode, createChart, LineSeries, HistogramSeries, AreaSeries, CandlestickSeries, BaselineSeries, LineStyle, CrosshairMode, createSeriesMarkers } from 'lightweight-charts'
import { C, MONO, useFit, useFitH } from './kit'
import { attachChartInteractions } from '../../lib/chartInteract'
import type { ChartOverlay } from './chartOverlay'

export type Pt = { time: string; value: number; color?: string }
export type SeriesDef = {
  kind: 'line' | 'hist' | 'area' | 'candle' | 'baseline'
  data: any[]; color?: string; width?: number; title?: string; dashed?: boolean; dotted?: boolean; base?: number
  lines?: { price: number; color?: string; title?: string; dotted?: boolean; axisLabel?: boolean }[]
  markers?: { time: string; text: string; color?: string; position?: 'aboveBar' | 'belowBar' | 'atPriceTop' | 'atPriceBottom'; shape?: 'arrowDown' | 'arrowUp' | 'circle' | 'square'; size?: number; price?: number }[]
  decimals?: number; pct?: boolean; lastValue?: boolean; locale?: string
}
export type PaneDef = { stretch?: number; series: SeriesDef[] }

const fmt = (d = 2, pct = false, loc = numLocale()) => ({ type: 'custom', minMove: 1 / 10 ** d, formatter: (v: number) => v.toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d }) + (pct ? '%' : '') }) as any

export default function FnChartImpl({ panes, height = 420, log = false, intraday = false, alwaysLegend, rightMargin, rightSlack, overlay, viewKey, minFit = 120 }: { panes: PaneDef[]; height?: number; log?: boolean; intraday?: boolean; alwaysLegend?: boolean
  /** margem direita padrão como fração das barras visíveis (ex.: 0,18); sem valor = 3 barras */ rightMargin?: number
  /** barras extras à direita que o arrasto pode abrir */ rightSlack?: number
  /** sobreposição desenhada sobre o gráfico (projeções na margem direita) */ overlay?: ChartOverlay; viewKey?: string
  /** altura mínima do gráfico no desktop com encaixe (padrão 120) */ minFit?: number }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const fitH = useFitH(height, minFit)
  const { active } = useFit()
  // mobile/tablet (<1024px): altura fixa — ~300px no painel de preço + ~110px por painel inferior (volume/indicador)
  const h = active ? fitH : Math.min(height, 300 + 110 * Math.max(0, panes.length - 1))
  // remontagem com a mesma viewKey (ex.: EWAVE recalcula a contagem ao dar zoom): mantém a janela visível em vez de voltar ao padrão
  const keep = useRef<{ key?: string; range: { from: number; to: number } | null; user: boolean; fitSig: string }>({ key: undefined, range: null, user: false, fitSig: '' })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { color: tc('#101010') }, textColor: tc('#8a8a8a'), fontFamily: MONO, fontSize: 11, attributionLogo: false,
        panes: { separatorColor: tc('#3a3a3a'), separatorHoverColor: tc('#555'), enableResize: true } },
      grid: { vertLines: { color: tc('#262626'), style: LineStyle.Dotted }, horzLines: { color: tc('#262626'), style: LineStyle.Dotted } },
      rightPriceScale: { borderColor: tc('#3a3a3a'), mode: log ? 1 : 0 },
      timeScale: { borderColor: tc('#3a3a3a'), rightOffset: 3, fixLeftEdge: true, timeVisible: intraday, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: tc('#777'), style: LineStyle.Dashed, labelBackgroundColor: C.amber }, horzLine: { color: tc('#777'), style: LineStyle.Dashed, labelBackgroundColor: C.amber } },
      localization: { locale: numLocale() },
      // toque: arrastar na vertical rola a página; toque longo ativa a mira (some ao soltar). Sem efeito no mouse/desktop.
      handleScroll: { vertTouchDrag: false },
      trackingMode: { exitMode: TrackingModeExitMode.OnTouchEnd },
    })
    let maxPts = 0
    panes.forEach((p, pi) => {
      p.series.forEach(s => {
        const priceFormat = fmt(s.decimals ?? 2, s.pct, s.locale)
        const common = { priceFormat, priceLineVisible: false, lastValueVisible: s.lastValue ?? true, title: active && !alwaysLegend ? s.title || '' : '' } // mobile: nome da série fica na legenda acima do gráfico, não sobre o plot
        let ser: any
        if (s.kind === 'line') ser = chart.addSeries(LineSeries, { ...common, color: s.color || C.white, lineWidth: (s.width || 1) as any, lineStyle: s.dotted ? LineStyle.Dotted : s.dashed ? LineStyle.Dashed : LineStyle.Solid, crosshairMarkerVisible: true }, pi)
        else if (s.kind === 'hist') ser = chart.addSeries(HistogramSeries, { ...common, color: s.color || C.blue }, pi)
        else if (s.kind === 'area') ser = chart.addSeries(AreaSeries, { ...common, lineColor: s.color || C.white, lineWidth: 2, topColor: tc('rgba(47,123,255,0.28)'), bottomColor: tc('rgba(47,123,255,0.02)') }, pi)
        else if (s.kind === 'baseline') ser = chart.addSeries(BaselineSeries, { ...common, baseValue: { type: 'price', price: s.base ?? 0 }, topLineColor: C.up, bottomLineColor: C.down, topFillColor1: tc('rgba(61,220,132,0.25)'), topFillColor2: tc('rgba(61,220,132,0.02)'), bottomFillColor1: tc('rgba(255,77,77,0.02)'), bottomFillColor2: tc('rgba(255,77,77,0.25)') }, pi)
        else ser = chart.addSeries(CandlestickSeries, { ...common, upColor: C.white, borderUpColor: C.white, wickUpColor: C.white, downColor: C.blue, borderDownColor: C.blue, wickDownColor: C.blue }, pi)
        {
          // dados reais podem vir fora de ordem/duplicados (ex.: SGS mensal+diário) → ordena, remove duplicatas e nulos
          const m = new Map<any, any>()
          for (const d of s.data as any[]) { if (d && d.time != null && (d.value === undefined ? d.close != null : d.value != null && Number.isFinite(d.value))) m.set(d.time, d) }
          const arr = Array.from(m.values()).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
          ser.setData(arr as any)
          maxPts = Math.max(maxPts, arr.length)
        }
        s.lines?.forEach(l => ser.createPriceLine({ price: l.price, color: l.color || tc('#777'), lineWidth: 1, lineStyle: l.dotted ? LineStyle.SparseDotted : LineStyle.Dashed, axisLabelVisible: l.axisLabel ?? true, title: l.title || '' }))
        if (s.markers?.length) createSeriesMarkers(ser, s.markers.map(m => ({ time: m.time, position: m.position || 'aboveBar', color: m.color || C.amber, shape: m.shape || 'arrowDown', text: m.text, ...(m.size != null ? { size: m.size } : {}), ...(m.price != null ? { price: m.price } : {}) })).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0)) as any)
      })
    })
    const ps = chart.panes()
    panes.forEach((p, i) => ps[i] && p.stretch && ps[i].setStretchFactor(p.stretch))
    // séries curtas (ex.: 5 anos de receita): sem a folga à direita de 3 barras, que ocupava ~40% do gráfico
    if (maxPts > 0 && maxPts < 40) chart.timeScale().applyOptions({ rightOffset: 0 })
    // margem direita proporcional (EWAVE): fitContent inclui o rightOffset, então a visão padrão já deixa o espaço
    if (rightMargin && maxPts > 1) chart.timeScale().applyOptions({ rightOffset: Math.max(3, Math.round(maxPts * rightMargin / (1 - rightMargin))) })
    chart.timeScale().fitContent()
    const k = keep.current
    const fitSig = `${maxPts}|${rightMargin ?? ''}`
    let restore = false
    if (viewKey != null && k.key === viewKey && k.user && k.range && k.fitSig === fitSig) restore = true
    if (viewKey == null || k.key !== viewKey || k.fitSig !== fitSig) { k.user = false; k.range = null }
    k.key = viewKey; k.fitSig = fitSig
    const ts0 = chart.timeScale()
    const saveRange = () => { try { const r = ts0.getVisibleLogicalRange(); if (r) k.range = { from: r.from, to: r.to } } catch { /* removido */ } }
    const markUser = () => { k.user = true }
    const markReset = () => { k.user = false }
    el.addEventListener('pointerdown', markUser)
    el.addEventListener('wheel', markUser, { passive: true })
    el.addEventListener('dblclick', markReset)
    ts0.subscribeVisibleLogicalRangeChange(saveRange)
    let restoreRaf = 0
    if (restore && k.range) {
      const r = k.range
      const apply = () => { try { ts0.setVisibleLogicalRange(r) } catch { /* removido */ } }
      apply()
      // fitContent só vale no próximo quadro: reaplica depois dele e depois da remedição do attachChartInteractions
      restoreRaf = requestAnimationFrame(() => { apply(); restoreRaf = requestAnimationFrame(() => { apply(); restoreRaf = requestAnimationFrame(apply) }) })
    }
    const offInteract = attachChartInteractions(chart, el, { rightSlack, onReady: overlay ? (c, main) => overlay(c, main, el) : undefined }) // duplo clique/toque redefine; limites de zoom
    return () => {
      cancelAnimationFrame(restoreRaf)
      el.removeEventListener('pointerdown', markUser); el.removeEventListener('wheel', markUser); el.removeEventListener('dblclick', markReset)
      try { ts0.unsubscribeVisibleLogicalRangeChange(saveRange) } catch { /* removido */ }
      offInteract(); chart.remove()
    }
  }, [panes, log, active, rightMargin, rightSlack, overlay, viewKey])
  const [legOpen, setLegOpen] = useState(false)
  if (active && !alwaysLegend) return <div ref={ref} style={{ height: h, position: 'relative' }} />
  const leg = panes.flatMap(p => p.series).filter(s => s.title).map(s => ({ t: s.title as string, c: s.color || (s.kind === 'hist' ? C.blue : s.kind === 'baseline' ? C.up : C.white) }))
  return (
    <div>
      {!alwaysLegend && leg.length > 3 && <button className="px-1 pb-[2px] text-[11px]" style={{ color: C.amber }} onClick={() => setLegOpen(!legOpen)}>{lang() === 'pt' ? 'Legenda' : 'Legend'} {legOpen ? '▾' : '▸'}</button>}
      {leg.length > 0 && (alwaysLegend || leg.length <= 3 || legOpen) && <div data-fn-legend className="flex flex-wrap gap-x-3 px-1 pb-[2px] text-[11px]">{leg.map(l => <span key={l.t} style={{ color: l.c }}>■ <span style={{ color: C.text }}>{l.t}</span></span>)}</div>}
      <div ref={ref} style={{ height: h, position: 'relative' }} />
    </div>
  )
}
