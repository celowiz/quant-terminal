/**
 * Interação compartilhada de TODOS os gráficos lightweight-charts (GP/GPC/GPL, GIP e os multi-painel COMP, HS, RV…):
 *  - duplo clique (ou duplo toque) redefine a visão padrão: todas as barras do período, autoescala ligada em todos os
 *    eixos de preço, mesmo espaçamento/deslocamento da carga inicial. No eixo de preço só o preço; no eixo de tempo só o tempo;
 *  - limites de zoom: não afasta além dos dados (sem vazio enorme) nem aproxima a menos de 5 barras; não rola para
 *    além da borda direita padrão;
 *  - roda: zoom no cursor; horizontal rola. Abaixo de 1024 px (a página rola) a roda só dá zoom com Ctrl/⌘;
 *  - sem seleção de texto no duplo clique.
 * Uso: depois de montar as séries e do primeiro `fitContent()`: `const off = attachChartInteractions(chart, el)`; chamar `off()` na limpeza.
 */
import type { IChartApi } from 'lightweight-charts'
import { regionAt, nearSeparator, spacingLimits, clampRight, wheelAction, createTapDetector, shouldReset } from './chartReset.mjs'

export type ChartInteractOpts = {
  /** visão padrão específica da função (padrão: fitContent) */
  fit?: () => void
  /** chamado depois de cada redefinição */
  onReset?: () => void
  /** barras além da borda direita padrão até onde o usuário pode arrastar (abrir espaço à direita); padrão 0 */
  rightSlack?: number
  /** recebe o gráfico e a série principal (1ª do 1º painel) para sobreposições */
  onReady?: (chart: IChartApi, main: any) => (() => void) | void
}

const desktop = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches

/** liga a autoescala em todos os eixos de preço (todos os painéis, escalas à direita/esquerda e sobrepostas) */
export function autoScaleAll(chart: IChartApi) {
  const on = { autoScale: true }
  try {
    chart.panes().forEach((p, i) => {
      p.getSeries().forEach(s => { try { s.priceScale().applyOptions(on) } catch { /* escala removida */ } })
      for (const id of ['right', 'left'] as const) { try { chart.priceScale(id, i).applyOptions(on) } catch { /* sem escala */ } }
    })
  } catch { /* gráfico já removido */ }
}

export function attachChartInteractions(chart: IChartApi, el: HTMLElement, opts: ChartInteractOpts = {}): () => void {
  const ts = chart.timeScale()
  const fit = opts.fit ?? (() => ts.fitContent())
  let fitBars = 0          // barras da visão padrão (largura ÷ espaçamento)
  let maxTo = 0            // borda direita lógica da visão padrão
  let atDefault = true     // o usuário não mexeu desde a última redefinição
  let guard = false
  let lastResetAt: number | null = null

  chart.applyOptions({
    handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: false, price: false } },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true },
  })
  el.dataset.qtChart = ''
  el.style.userSelect = 'none'
  el.style.setProperty('-webkit-user-select', 'none')

  let raf = 0
  let dead = false
  const measure = () => {
    if (dead) return
    try {
      const r = ts.getVisibleLogicalRange(), w = ts.width()
      if (!r || !(w > 0) || !(r.to > r.from)) return
      fitBars = r.to - r.from
      maxTo = r.to
      applyLimits()
    } catch { /* gráfico removido */ }
  }
  // fitContent() só vale no próximo quadro desenhado: mede depois dele (2 quadros) e, até lá, sem limites de zoom
  const measureLater = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { raf = requestAnimationFrame(measure) }) }
  const looseLimits = () => { guard = true; try { ts.applyOptions({ minBarSpacing: 0.01, maxBarSpacing: 0 }) } finally { guard = false } }
  const applyLimits = () => {
    const l = spacingLimits(ts.width(), fitBars)
    if (!l) return
    guard = true
    try { ts.applyOptions({ minBarSpacing: l.min * 0.999, maxBarSpacing: l.max }) } finally { guard = false }
  }
  const resetTime = () => { looseLimits(); guard = true; try { fit() } finally { guard = false } measureLater(); atDefault = true }
  const resetAll = (part: 'pane' | 'price' | 'time' = 'pane') => {
    if (part !== 'time') autoScaleAll(chart)
    if (part !== 'price') resetTime()
    opts.onReset?.()
  }
  const doReset = (x: number, y: number) => {
    const now = Date.now()
    if (!shouldReset(lastResetAt, now)) return
    lastResetAt = now
    const plotH = el.clientHeight - ts.height()
    const part = regionAt(x, y, ts.width(), plotH)
    if (part === 'pane') {
      try { if (nearSeparator(y, chart.panes().map(p => p.getHeight()))) return } catch { /* sem painéis */ }
    }
    resetAll(part)
  }

  measureLater()

  const rel = (e: { clientX: number; clientY: number }) => { const b = el.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top } }
  const onDbl = (e: MouseEvent) => { if (e.button !== 0) return; const p = rel(e); e.preventDefault(); doReset(p.x, p.y) }
  // o 2º clique seleciona texto no mousedown: bloqueia só nos cliques repetidos (arrasto/1º clique intactos)
  const onDown = (e: MouseEvent) => { if (e.detail > 1) e.preventDefault(); atDefault = false }
  const onSelect = (e: Event) => e.preventDefault()
  const onWheel = (e: WheelEvent) => {
    if (wheelAction({ desktop: desktop(), ctrlKey: e.ctrlKey, metaKey: e.metaKey, deltaX: e.deltaX, deltaY: e.deltaY }) === 'page') { e.stopImmediatePropagation(); return }
    atDefault = false
  }
  // duplo toque (pointer events; um dedo só, para não atrapalhar a pinça)
  const tap = createTapDetector()
  const onPd = (e: PointerEvent) => { if (e.pointerType !== 'mouse') tap.down(e.pointerId, e.clientX, e.clientY, e.timeStamp) }
  const onPm = (e: PointerEvent) => { if (e.pointerType !== 'mouse') tap.move(e.pointerId, e.clientX, e.clientY) }
  const onPu = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return
    if (tap.up(e.pointerId, e.clientX, e.clientY, e.timeStamp)) { const p = rel(e); doReset(p.x, p.y) }
  }
  const onPc = (e: PointerEvent) => tap.cancel(e.pointerId)

  el.addEventListener('dblclick', onDbl)
  el.addEventListener('mousedown', onDown)
  el.addEventListener('selectstart', onSelect)
  el.addEventListener('wheel', onWheel, { capture: true, passive: true })
  el.addEventListener('pointerdown', onPd)
  el.addEventListener('pointermove', onPm)
  el.addEventListener('pointerup', onPu)
  el.addEventListener('pointercancel', onPc)

  // sem rolar além da borda direita padrão (vazio à direita ao afastar/arrastar)
  const onRange = (r: { from: number; to: number } | null) => {
    if (guard || !r || !(maxTo > 0)) return
    const fix = clampRight(r, maxTo + (opts.rightSlack ?? 0))
    if (!fix) return
    guard = true
    try { ts.setVisibleLogicalRange(fix) } finally { guard = false }
  }
  ts.subscribeVisibleLogicalRangeChange(onRange)
  const onSize = () => { if (atDefault) resetTime(); else applyLimits() }
  ts.subscribeSizeChange(onSize)

  // gancho de teste/diagnóstico (só com ?qtdebug=1)
  let dbg = false
  try { dbg = new URLSearchParams(window.location.search).has('qtdebug') } catch { /* sem window */ }
  if (dbg) { const w = window as any; (w.__qtCharts ||= []).push(chart) }
  let offReady: (() => void) | void
  try { offReady = opts.onReady?.(chart, chart.panes()[0]?.getSeries()[0]) } catch { /* sobreposição opcional */ }

  return () => {
    dead = true; cancelAnimationFrame(raf)
    el.removeEventListener('dblclick', onDbl)
    el.removeEventListener('mousedown', onDown)
    el.removeEventListener('selectstart', onSelect)
    el.removeEventListener('wheel', onWheel, { capture: true } as EventListenerOptions)
    el.removeEventListener('pointerdown', onPd)
    el.removeEventListener('pointermove', onPm)
    el.removeEventListener('pointerup', onPu)
    el.removeEventListener('pointercancel', onPc)
    try { ts.unsubscribeVisibleLogicalRangeChange(onRange); ts.unsubscribeSizeChange(onSize) } catch { /* gráfico já removido */ }
    try { offReady?.() } catch { /* já removido */ }
    if (dbg) { const w = window as any; w.__qtCharts = (w.__qtCharts || []).filter((c: IChartApi) => c !== chart) }
  }
}
