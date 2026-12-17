'use client'
/** EWAVE — Ondas de Elliott (contagem automática, determinística). Lógica em lib/ewave.mjs; gráfico = FnChart (candles +
 *  rótulos por grau + trajetórias + níveis projetados), com o duplo clique/roda de lib/chartInteract.ts. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { tc } from '../../lib/themeRuntime'
import { getPrices, type Price } from '../../lib/static'
import { lang } from '../../lib/settings'
import { FnScreen, Panel, Btns, Field, Loading, C, nf, dBR, short, isoMinus, useFitH, useDesktop } from '../../components/fn/kit'
import FnChart, { type PaneDef, type SeriesDef } from '../../components/fn/FnChart'
import { analyzeAuto, channel, projPath, rsiDivergence, waveSizes, visibleBars, viewDiffers, MIN_SCORE, type Analysis, type Count, type LPivot, type Proj, type Sub } from '../../lib/ewave.mjs'
import { rsi } from '../../lib/quant'
import type { IChartApi } from 'lightweight-charts'
import { regionAt } from '../../lib/chartReset.mjs'
import { marginOverlay, type ChartOverlay, type MarginLine, type MarginPath } from '../../components/fn/chartOverlay'
import { writeUrlParams, useIsoLayoutEffect } from '../../hooks/useUrlState'
import { decodeParam, oneOf, bool, range, type Win } from '../../lib/urlState.mjs'

const L = (en: string, pt: string) => (lang() === 'pt' ? pt : en)
type Sens = 'fine' | 'normal' | 'coarse'
type TF = 'd' | 'w' | 'm'
const AUTO_KEY = 'qt.ewave.auto'
/** atalhos: tempo gráfico + período; cada um recalcula a contagem nessa janela */
const PRESETS: { tf: TF; p: string; en: string; pt: string; tip: [string, string] }[] = [
  { tf: 'd', p: '2A', en: '2Y D', pt: '2A D', tip: ['2 years, daily bars', '2 anos, barras diárias'] },
  { tf: 'd', p: '5A', en: '5Y D', pt: '5A D', tip: ['5 years, daily bars', '5 anos, barras diárias'] },
  { tf: 'w', p: '2A', en: '2Y W', pt: '2A S', tip: ['2 years, weekly bars', '2 anos, barras semanais'] },
  { tf: 'w', p: '5A', en: '5Y W', pt: '5A S', tip: ['5 years, weekly bars', '5 anos, barras semanais'] },
  { tf: 'm', p: '10A', en: '10Y M', pt: '10A M', tip: ['10 years, monthly bars', '10 anos, barras mensais'] },
]
const PERIODS = [{ v: '1A', l: '1Y' }, { v: '2A', l: '2Y' }, { v: '5A', l: '5Y' }, { v: '10A', l: '10Y' }, { v: 'MAX', l: 'Max' }]
/** período padrão por tipo de barra (parâmetro p omitido quando igual) */
const DEF_P: Record<TF, string> = { d: '2A', w: '5A', m: '10A' }
/** índices [lo, hi] das barras dentro da janela de datas (null se a janela não cobre ao menos 30 barras) */
function winIdx(rows: { time: string }[], w: Win | null): { lo: number; hi: number } | null {
  if (!w || !rows.length) return null
  const lo = rows.findIndex(r => r.time >= w.a)
  let hi = -1
  for (let k = rows.length - 1; k >= 0; k--) if (rows[k].time <= w.b) { hi = k; break }
  return lo >= 0 && hi - lo + 1 >= 30 ? { lo, hi } : null
}
const since = (last: string, p: string) => p === '1A' ? isoMinus(last, 0, 0, 1) : p === '2A' ? isoMinus(last, 0, 0, 2) : p === '5A' ? isoMinus(last, 0, 0, 5) : p === '10A' ? isoMinus(last, 0, 0, 10) : '0000'

// notação por grau: maior ① Ⓐ · intermediário (1) (A) · menor i a
const CIRC: Record<string, string> = { '1': '①', '2': '②', '3': '③', '4': '④', '5': '⑤', A: 'Ⓐ', B: 'Ⓑ', C: 'Ⓒ' }
const ROMAN: Record<string, string> = { '1': 'i', '2': 'ii', '3': 'iii', '4': 'iv', '5': 'v', A: 'a', B: 'b', C: 'c' }
export const waveText = (lab: string, deg: 0 | 1 | 2) => lab === '0' ? '' : deg === 0 ? CIRC[lab] || lab : deg === 1 ? `(${lab})` : ROMAN[lab] || lab.toLowerCase()
// cores por grau: maior vermelho, intermediário ciano, menor laranja
const DEG_COLOR = [tc('#FF5252'), tc('#26E0D0'), tc('#FFA028')]
const DEG_NAME: [string, string][] = [['Major', 'Maior'], ['Intermediate', 'Intermediário'], ['Minor', 'Menor']]
const DIV_COLOR = tc('#FFE14D')
/** datas futuras (dias úteis no diário, +7 dias no semanal) para canais e projeções */
const PROJ_COLOR: Record<Proj['kind'], string> = { target: tc('#3DDC84'), retr: tc('#4FC3F7'), invalid: tc('#FF4D4D'), zone: tc('#9a9a9a'), cap: tc('#C77DFF') }

function useBars(ticker: string, tf: TF) {
  const [rows, setRows] = useState<Price[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setRows(null)
    getPrices(ticker, undefined, undefined, tf).then(r => { if (alive) { setRows(r.filter(x => x.high != null && x.low != null && x.close != null)); setErr(null) } })
      .catch(e => alive && setErr(String(e?.message || e)))
    return () => { alive = false }
  }, [ticker, tf])
  return { rows, err }
}

const stateText = (c: Count | null, a: Analysis | null) => {
  if (!c || !a?.current) return '—'
  const nx = a.current.label
  const last = c.pts[c.pts.length - 1]
  const prov = last.prov ? L(' (last pivot still forming)', ' (último pivô ainda em formação)') : ''
  if (!nx) return L('A-B-C correction complete: new cycle may be starting', 'Correção A-B-C completa: novo ciclo pode estar começando') + prov
  const corr = nx === '2' || nx === '4' || nx === 'B' || nx === 'A' || nx === 'C'
  return `${L('In wave', 'Em onda')} ${waveText(nx, 0)} — ${corr && nx !== 'C' && nx !== 'A' ? L('corrective', 'corretiva') : nx === 'A' || nx === 'C' ? L('corrective (A-B-C)', 'corretiva (A-B-C)') : L('impulsive', 'impulsiva')}` + prov
}
const conf = (s: number) => s >= 70 ? L('high', 'alta') : s >= 50 ? L('medium', 'média') : L('low', 'baixa')
const RULE_TXT: Record<string, [string, string]> = {
  w2: ['Wave 2 retraces less than 100% of wave 1', 'Onda 2 retrai menos de 100% da onda 1'],
  w3beyond: ['Wave 3 goes beyond the end of wave 1', 'Onda 3 passa do fim da onda 1'],
  w4: ['Wave 4 does not enter wave 1 territory', 'Onda 4 não entra no território da onda 1'],
  w3short: ['Wave 3 is not the shortest of 1, 3, 5', 'Onda 3 não é a mais curta entre 1, 3 e 5'],
  b: ['Wave B ≤ 138.2% of wave A', 'Onda B ≤ 138,2% da onda A'],
  abcin: ['A-B-C stays within the impulse it corrects', 'A-B-C fica dentro do impulso que corrige'],
  dev2: ['Current wave 2 has not broken the start of wave 1', 'Onda 2 em curso não rompeu o início da onda 1'],
  dev4: ['Current wave 4 has not entered wave 1 territory', 'Onda 4 em curso não entrou no território da onda 1'],
  devB: ['Current wave B ≤ 138.2% of wave A', 'Onda B em curso ≤ 138,2% da onda A'],
  devABC: ['Current correction has not broken the start of wave 1', 'Correção em curso não rompeu o início da onda 1'],
}
const GUIDE_TXT: Record<string, [string, string]> = {
  w2fib: ['Wave 2 ≈ 0.5–0.618 of wave 1', 'Onda 2 ≈ 0,5–0,618 da onda 1'],
  w3fib: ['Wave 3 ≈ 1.618 × wave 1', 'Onda 3 ≈ 1,618 × onda 1'],
  w4fib: ['Wave 4 ≈ 0.236–0.382 of wave 3', 'Onda 4 ≈ 0,236–0,382 da onda 3'],
  w5fib: ['Wave 5 ≈ wave 1 or 0.618 × (0→3)', 'Onda 5 ≈ onda 1 ou 0,618 × (0→3)'],
  alt: ['Alternation between waves 2 and 4', 'Alternância entre as ondas 2 e 4'],
  prop: ['Proportion (durations)', 'Proporção (durações)'],
  afib: ['Wave A ≈ 0.382–0.618 of the impulse', 'Onda A ≈ 0,382–0,618 do impulso'],
  bfib: ['Wave B ≈ 0.5–0.786 of wave A', 'Onda B ≈ 0,5–0,786 da onda A'],
  cfib: ['Wave C ≈ A or 1.618 × A', 'Onda C ≈ A ou 1,618 × A'],
}
const projText = (p: Proj) => {
  const w = waveText(p.wave, 0)
  const r = p.ratio == null ? '' : nf(p.ratio, 3)
  if (p.kind === 'invalid') return `${w} ${L('invalidation', 'invalidação')}${p.ratio ? ` ${r}×${p.base.slice(1)}` : ` (${p.base.slice(1)})`}`
  if (p.kind === 'zone') return `${w} ${L('wave 4 zone', 'zona da onda 4')}`
  if (p.kind === 'cap') return `${w} ${L('max (3 not shortest)', 'máx. (3 não é a menor)')}`
  if (p.kind === 'retr') return `${w} ${L('retr.', 'retr.')} ${r} ${p.base.slice(1)}`
  return `${w} ${r} × ${p.base.slice(1)}`
}

/** desloca os índices de uma análise feita num recorte de volta para os índices das barras do período */
function shiftAnalysis(a: Analysis, off: number): Analysis {
  if (!off) return a
  const P = <T extends { i: number }>(p: T): T => ({ ...p, i: p.i + off })
  const C = (c: Count | null) => (c ? { ...c, pts: c.pts.map(P) } : null)
  const S = <T extends Sub>(x: T): T => ({ ...x, pts: x.pts.map(P) })
  return {
    ...a, pivots: a.pivots.map(P), best: C(a.best), alt: C(a.alt), subs: a.subs.map(S), minors: a.minors.map(S),
    current: a.current ? { ...a.current, from: P(a.current.from) } : null,
  }
}

export function EWAVEView({ ticker }: { ticker: string }) {
  // período por tipo de barra: diário começa em 2A; semanal em 5A (2A semanal tem poucas barras e quase nunca dá contagem);
  // mensal em 10A
  const [periods, setPeriods] = useState<Record<TF, string>>(DEF_P)
  const [tf, setTf] = useState<TF>('d')
  const period = periods[tf]
  const resetWin = () => { setWin(null); setDiffers(false); setMoved(false) }
  const setPeriod = (v: string) => { setPeriods(p => ({ ...p, [tf]: v })); resetWin() }
  const pickTf = (v: TF) => { setTf(v); resetWin() }
  const pickSens = (v: Sens) => { setSens(v); resetWin() }
  // janela de análise FIXA (índices nas barras do período carregado); null = período inteiro.
  // Zoom/arrasto só mudam a visão; a contagem só muda com "Recalcular nesta janela", preset/período/barras/grau ou modo Auto.
  // Guardada em datas (início..fim) para caber na URL (?w=AAAA-MM-DD..AAAA-MM-DD).
  const [win, setWin] = useState<Win | null>(null)
  const winRef = useRef(win); winRef.current = win
  // modo Auto (antigo comportamento): recalcula na faixa visível ~350 ms depois que o zoom/arrasto para. Padrão desligado.
  const [auto, setAuto] = useState(false)
  const autoRef = useRef(auto); autoRef.current = auto
  const toggleAuto = () => setAuto(v => { const n = !v; try { localStorage.setItem(AUTO_KEY, n ? '1' : '0') } catch { /* sem armazenamento */ } return n })
  const [sens, setSens] = useState<Sens>('normal')
  const [showSubs, setShowSubs] = useState(true)
  const [showAlt, setShowAlt] = useState(false)
  const { rows: all, err } = useBars(ticker, tf)
  const desk = useDesktop()
  const cache = useRef(new Map<string, AutoAnalysis>())
  type AutoAnalysis = (Analysis & { auto?: { sens: string; k: number } | null }) | null
  // visão atual (faixa lógica) e comparação com a janela analisada
  const rowsLenRef = useRef(0)
  const rowsRef = useRef<{ time: string }[]>([])
  const toWin = (lo: number, hi: number): Win | null => { const r = rowsRef.current; return r[lo] && r[hi] ? { a: r[lo].time, b: r[hi].time } : null }
  // estado compartilhável na URL: lido uma vez antes da 1ª pintura; depois cada mudança regrava (replaceState)
  const [loaded, setLoaded] = useState(false)
  const loadedRef = useRef(false)
  const urlView = useRef<Win | null>(null)   // ?v= ainda não aplicada ao gráfico
  const vTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastRange = useRef<{ from: number; to: number } | null>(null)
  const [differs, setDiffers] = useState(false)   // visão difere materialmente da janela analisada → oferece "Recalcular"
  const [moved, setMoved] = useState(false)       // visão saiu da janela analisada (mesmo pouco) → oferece "Voltar"
  const chartRef = useRef<IChartApi | null>(null)
  const defaultRange = useRef<{ from: number; to: number } | null>(null)  // faixa lógica da visão padrão (período inteiro + margem)
  const analyzedRef = useRef<{ lo: number; hi: number }>({ lo: 0, hi: 0 })
  const checkView = useCallback(() => {
    const r = lastRange.current, n = rowsLenRef.current
    if (!r || !n) return
    const vis = visibleBars(r, n), aw = analyzedRef.current
    const d = viewDiffers(vis, aw)
    const m = !!vis && (vis.lo > aw.lo + 1 || vis.hi < aw.hi - 1 || vis.lo < aw.lo - 1 || vis.hi > aw.hi + 1)
    setDiffers(p => (p === d ? p : d))
    setMoved(p => (p === (m || d) ? p : m || d))
    // ?v= (zoom visível): só depois de aplicar a visão vinda do link; omitida quando a visão é a janela analisada
    if (loadedRef.current && !urlView.current && vis) {
      if (vTimer.current) clearTimeout(vTimer.current)
      const vw = m || d ? { a: rowsRef.current[vis.lo]?.time, b: rowsRef.current[vis.hi]?.time } : null
      vTimer.current = setTimeout(() => writeUrlParams({ v: vw && vw.a && vw.b ? range.enc(vw) : null }), 300)
    }
  }, [])
  // modo Auto: aplica a faixa visível como nova janela (comportamento antigo)
  const applyRange = useCallback(() => {
    const r = lastRange.current
    if (!autoRef.current || !r) return
    const n = rowsLenRef.current
    if (!n) return
    const v = visibleBars(r, n)
    if (!v) return
    const { lo, hi } = v
    const full = lo <= 1 && hi >= n - 2
    const cur = winRef.current, aw = analyzedRef.current
    if (full) { if (cur) setWin(null); return }
    if (hi - lo + 1 < 30) return
    if (cur && Math.abs(aw.lo - lo) <= 1 && Math.abs(aw.hi - hi) <= 1) return
    setWin(toWin(lo, hi))
  }, [])
  const onRange = useCallback((r: { from: number; to: number } | null) => {
    if (r) lastRange.current = { from: r.from, to: r.to }
    checkView()
    if (!autoRef.current) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(applyRange, 350)
  }, [applyRange, checkView])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); if (vTimer.current) clearTimeout(vTimer.current) }, [])
  // leva a visão de volta à janela analisada (sem recalcular)
  const pendingView = useRef<'analyzed' | null>(null)
  const showBars = useCallback((aw: { lo: number; hi: number }) => {
    const chart = chartRef.current, n = rowsLenRef.current
    if (!chart || !n) return
    const ts = chart.timeScale(), def = defaultRange.current
    try {
      if (aw.lo <= 0 && aw.hi >= n - 1) { ts.fitContent(); return }
      const to = aw.hi >= n - 2 && def ? def.to : aw.hi + 0.45
      // o limite de afastamento (minBarSpacing) vem da visão padrão; se a janela analisada for maior que a visão atual,
      // solta o limite antes, senão a faixa pedida seria cortada
      const span = to - (aw.lo - 0.5), w = ts.width()
      if (span > 0 && w > 0 && w / span < ts.options().minBarSpacing) ts.applyOptions({ minBarSpacing: (w / span) * 0.999 })
      ts.setVisibleLogicalRange({ from: aw.lo - 0.5, to })
    } catch { /* gráfico removido */ }
  }, [])
  const showAnalyzed = useCallback(() => showBars(analyzedRef.current), [showBars])
  // "Recalcular nesta janela": a faixa visível vira a janela analisada
  const recalcHere = () => {
    const n = rowsLenRef.current, v = lastRange.current ? visibleBars(lastRange.current, n) : null
    if (!v || !n) return
    if (v.hi - v.lo + 1 < 30) { setTooShort(true); return }
    setTooShort(false)
    // visão (quase) igual à janela analisada: mantém a contagem atual (vem do cache), sem mudar a janela
    const aw = analyzedRef.current
    if (Math.abs(v.lo - aw.lo) <= 1 && Math.abs(v.hi - aw.hi) <= 1) { setDiffers(false); return }
    const full = v.lo <= 1 && v.hi >= n - 2
    setWin(full ? null : toWin(v.lo, v.hi))
    setDiffers(false)
  }
  const [tooShort, setTooShort] = useState(false)
  // volta à análise do período inteiro (padrão) e à visão dele
  // muda a viewKey: o gráfico remonta na visão padrão do período (sem restaurar o zoom anterior)
  const [viewNonce, setViewNonce] = useState(0)
  const backToPeriod = () => { pendingView.current = null; setWin(null); setDiffers(false); setViewNonce(n => n + 1) }
  const applyPreset = (p: typeof PRESETS[number]) => { setTf(p.tf); setPeriods(s => ({ ...s, [p.tf]: p.p })); setWin(null); setDiffers(false); setMoved(false) }
  // link compartilhável: ?b=d|w|m &p=1A|2A|5A|10A|MAX &g=fine|normal|coarse &sub=0 &alt=1 &auto=1 &w=início..fim &v=início..fim
  useIsoLayoutEffect(() => {
    const q = window.location.search
    const tf0 = decodeParam(q, 'b', oneOf<TF>(['d', 'w', 'm']), 'd')
    setTf(tf0)
    setPeriods(x => ({ ...x, [tf0]: decodeParam(q, 'p', oneOf(PERIODS.map(o => o.v)), DEF_P[tf0]) }))
    setSens(decodeParam(q, 'g', oneOf<Sens>(['fine', 'normal', 'coarse']), 'normal'))
    setShowSubs(decodeParam(q, 'sub', bool, true))
    setShowAlt(decodeParam(q, 'alt', bool, false))
    let au = false
    try { au = localStorage.getItem(AUTO_KEY) === '1' } catch { /* sem armazenamento */ }
    setAuto(decodeParam(q, 'auto', bool, au))
    const w0 = decodeParam(q, 'w', range, null), v0 = decodeParam(q, 'v', range, null)
    setWin(w0)
    urlView.current = v0
    if (w0 && !v0) pendingView.current = 'analyzed'
    loadedRef.current = true
    setLoaded(true)
  }, [])
  useEffect(() => {
    if (!loaded) return
    writeUrlParams({ b: tf === 'd' ? null : tf, p: period === DEF_P[tf] ? null : period, g: sens === 'normal' ? null : sens,
      sub: showSubs ? null : '0', alt: showAlt ? '1' : null, auto: auto ? '1' : null, w: win ? range.enc(win) : null })
  }, [loaded, tf, period, sens, showSubs, showAlt, auto, win])
  const noCountMsg = L(
    'No Elliott count passes the rules in this window, even with finer degrees. Try another preset or period above, or zoom/drag to a smaller range and click "Recalculate for this window".',
    'Nenhuma contagem de Elliott passa nas regras nesta janela, mesmo com graus mais finos. Tente outro atalho ou período acima, ou dê zoom/arraste até uma faixa menor e clique em "Recalcular nesta janela".')
  const calc = useMemo(() => {
    if (!all?.length) return null
    const from = since(all[all.length - 1].time, period)
    const off = all.findIndex(r => r.time >= from)
    let rows = all.slice(Math.max(0, off))
    const rsiAll = rsi(all.map(r => r.close), 14)
    let rs = rsiAll.slice(all.length - rows.length)
    // histórico mais curto que o período pedido: usa tudo o que existe (e avisa)
    let shortHist = period !== 'MAX' && rows.length === all.length && all[0].time > from
    let usedMax = false
    // barras analisadas: a janela fixa escolhida ou o período inteiro
    const wi = winIdx(rows, win)
    const lo = wi ? wi.lo : 0
    const hi = wi ? wi.hi : rows.length - 1
    const sub = wi ? rows.slice(lo, hi + 1) : rows
    const ck = [ticker, tf, sens, period, rows.length, rows[rows.length - 1]?.time, lo, hi].join('|')
    let a: Analysis | null
    if (cache.current.has(ck)) a = cache.current.get(ck)!
    else {
      a = sub.length >= 30 ? analyzeAuto(sub, sens) : null
      if (a && wi) a = shiftAnalysis(a, lo)
      cache.current.set(ck, a)
      if (cache.current.size > 80) cache.current.delete(cache.current.keys().next().value as string)
    }
    // semanal 5A / mensal 10A sem contagem no período escolhido: tenta o histórico completo
    if (!wi && ((tf === 'w' && period === '5A') || (tf === 'm' && period === '10A')) && !a?.best && rows.length < all.length) {
      const fk = [ticker, tf, sens, 'MAX', all.length, all[all.length - 1]?.time, 0, all.length - 1].join('|')
      let full: AutoAnalysis
      if (cache.current.has(fk)) full = cache.current.get(fk)!
      else { full = analyzeAuto(all, sens); cache.current.set(fk, full) }
      if (full?.best) { rows = all; rs = rsiAll; a = full; usedMax = true; shortHist = false }
    }
    const b = a?.best ?? null
    const pp = projPath(b)
    // nada é desenhado além do último candle nas séries: canal e caminho projetado vão para a sobreposição da margem direita
    const T = (i: number) => rows[Math.min(i, rows.length - 1)].time
    const markers: NonNullable<SeriesDef['markers']> = []
    const mk = (pts: LPivot[], deg: 0 | 1 | 2) => pts.forEach(p => {
      const text = waveText(p.label, deg)
      if (!text) return
      markers.push({ time: T(p.i), text, color: DEG_COLOR[deg], position: p.t === 'H' ? 'aboveBar' : 'belowBar', shape: p.t === 'H' ? 'arrowDown' : 'arrowUp', size: deg === 0 ? 1 : deg === 1 ? 0.6 : 0.4 })
    })
    const line = (pts: { i: number; p: number }[], color: string, width: number, o: Partial<SeriesDef> = {}): SeriesDef =>
      ({ kind: 'line', data: pts.map(p => ({ time: T(p.i), value: p.p })), color, width, lastValue: false, title: '', ...o })
    const degTitle = (deg: 0 | 1 | 2, pts: LPivot[]) => { const l = pts[pts.length - 1]; return [L(...DEG_NAME[deg]), waveText(l.label, deg) || '', nf(l.p)].join(' ') }
    const series: SeriesDef[] = [{ kind: 'candle', data: rows.map(r => ({ time: r.time, open: r.open, high: r.high, low: r.low, close: r.close })), title: short(ticker), lastValue: true }]
    const extra: SeriesDef[] = []
    let div: ReturnType<typeof rsiDivergence> = null
    if (b) {
      mk(b.pts, 0)
      extra.push(line(b.pts, DEG_COLOR[0], 2, { title: degTitle(0, b.pts), lastValue: true }))
      if (showSubs) {
        const subs = a!.subs
        subs.forEach((sb: Sub, k) => { mk(sb.pts, 1); extra.push(line(sb.pts, DEG_COLOR[1], 1, k === subs.length - 1 ? { title: degTitle(1, sb.pts), lastValue: true } : {})) })
        a!.minors.forEach((mn, k) => { mk(mn.pts, 2); extra.push(line(mn.pts, DEG_COLOR[2], 1, k === a!.minors.length - 1 ? { title: degTitle(2, mn.pts), lastValue: true } : {})) })
      }
      if (showAlt && a!.alt) extra.push(line(a!.alt.pts, tc('#9a9a9a'), 1, { dashed: true, title: L('Alternate', 'Alternativa') }))
      // canal do impulso (só até o último candle; a continuação fica na margem direita)
      const ch = channel(b)
      if (ch) {
        const end = rows.length - 1
        extra.push(line([{ i: ch.from, p: ch.base(ch.from) }, { i: end, p: ch.base(end) }].filter(q => q.p > 0), tc('rgba(255,82,82,0.55)'), 1, { dashed: true }))
        extra.push(line([{ i: ch.from, p: ch.top(ch.from) }, { i: end, p: ch.top(end) }].filter(q => q.p > 0), tc('rgba(255,82,82,0.55)'), 1, { dashed: true }))
      }
      // pivôs-chave do grau maior (início, 1, 3, 5, A, C): linha pontilhada, sem etiqueta no eixo (o eixo fica só com
      // o último preço e um valor por grau)
      const key = b.pts.filter(p => ['0', '1', '3', '5', 'A', 'C'].includes(p.label))
      series[0].lines = key.map(p => ({ price: p.p, color: tc('rgba(255,82,82,0.45)'), title: '', dotted: true, axisLabel: false }))
      div = rsiDivergence(b, rows, rs)
      if (div?.divergence) extra.push(line([{ i: div.i3, p: div.p3 }, { i: div.i5, p: div.p5 }], DIV_COLOR, 1, { dashed: true }))
    }
    series[0].markers = markers
    const rsiS: SeriesDef[] = [{ kind: 'line', data: rows.map((r, i) => ({ time: r.time, value: rs[i] })).filter(p => p.value != null), color: tc('#d9d9d9'), title: 'RSI 14', decimals: 1,
      lines: [{ price: 70, color: tc('#555'), title: '' }, { price: 30, color: tc('#555'), title: '' }] }]
    if (div?.divergence) rsiS.push(line([{ i: div.i3, p: div.r3 }, { i: div.i5, p: div.r5 }], DIV_COLOR, 2, { dashed: true, decimals: 1,
      markers: [{ time: T(div.i5), text: L('div.', 'div.'), color: DIV_COLOR, position: 'aboveBar', shape: 'arrowDown', size: 0.6 }] }))
    const panes: PaneDef[] = [{ stretch: 0.74, series: [...series, ...extra] }, { stretch: 0.26, series: rsiS }]
    // margem direita: níveis projetados (linhas + texto dentro do gráfico) e caminho até a próxima onda
    const lv: MarginLine[] = a ? a.proj.slice(0, 6).map(p => ({ price: p.price, color: PROJ_COLOR[p.kind], text: projText(p) + ' ' + nf(p.price), strong: p.kind === 'target' })) : []
    const last = rows.length - 1
    // caminho pontilhado: do último candle (fechamento) até o alvo da próxima onda, dentro da margem direita
    const mp: MarginPath | null = pp ? { from: { i: last, p: rows[last].close }, to: { i: Math.max(pp.to.i, last + 3), p: pp.to.p }, color: DEG_COLOR[0], label: waveText(pp.wave, 0) } : null
    const margin = marginOverlay(last, lv, mp)
    const nRows = rows.length
    // sobreposição: margem direita, aviso quando não há contagem, sombreado fora da janela analisada e controles da janela
    const overlay: ChartOverlay = (chart, main, el) => {
      const off = margin(chart, main, el)
      const ts = chart.timeScale()
      chartRef.current = chart
      ts.subscribeVisibleLogicalRangeChange(onRange)
      // faixa padrão depois do fitContent e da remedição (alguns quadros)
      let rafs = 0
      const grab = (k: number) => { rafs = requestAnimationFrame(() => { if (k > 0) grab(k - 1); else { try { const r = ts.getVisibleLogicalRange(); if (r && !defaultRange.current) defaultRange.current = { from: r.from, to: r.to } } catch { /* removido */ } if (urlView.current) { const uv = winIdx(rows, urlView.current) || (() => { const a = rows.findIndex(r => r.time >= urlView.current!.a); let b = -1; for (let q = rows.length - 1; q >= 0; q--) if (rows[q].time <= urlView.current!.b) { b = q; break } return a >= 0 && b >= a ? { lo: a, hi: b } : null })(); urlView.current = null; pendingView.current = null; if (uv) showBars(uv) } else if (pendingView.current) { pendingView.current = null; showAnalyzed() } try { const r = ts.getVisibleLogicalRange(); if (r) lastRange.current = { from: r.from, to: r.to } } catch { /* removido */ } checkView() } }) }
      defaultRange.current = null
      grab(4)
      const notes: HTMLElement[] = []
      const note = (text: string, top: string, attr: string) => {
        const d = document.createElement('div')
        d.setAttribute(attr, '')
        d.textContent = text
        d.style.cssText = 'position:absolute;left:8px;top:' + top + ';z-index:4;pointer-events:none;max-width:70%;font-size:11px;line-height:15px;padding:3px 6px;border:1px solid rgba(255,160,40,0.6);background:rgba(0,0,0,0.72);color:#FFA028'
        el.appendChild(d); notes.push(d)
      }
      if (!b) note(noCountMsg, '8px', 'data-ew-nocount')
      // fora da janela analisada: leve sombreado, para mostrar a que trecho a contagem pertence
      const shades: HTMLDivElement[] = []
      if (wi) {
        for (const side of ['l', 'r'] as const) {
          const d = document.createElement('div')
          d.setAttribute('data-ew-shade', side)
          d.style.cssText = 'position:absolute;top:0;z-index:2;pointer-events:none;background:rgba(0,0,0,0.38);border-' + (side === 'l' ? 'right' : 'left') + ':1px dashed rgba(255,160,40,0.35)'
          el.appendChild(d); shades.push(d)
        }
        const place = () => {
          try {
            const w = ts.width(), h = el.clientHeight - ts.height()
            const xl = ts.logicalToCoordinate((lo - 0.5) as never), xr = ts.logicalToCoordinate((hi + 0.5) as never)
            const [L0, R0] = shades
            if (xl == null) { L0.style.display = 'none' } else { L0.style.display = ''; L0.style.left = '0px'; L0.style.width = Math.max(0, Math.min(w, xl)) + 'px'; L0.style.height = h + 'px' }
            if (xr == null) { R0.style.display = 'none' } else { R0.style.display = ''; R0.style.left = Math.max(0, xr) + 'px'; R0.style.width = Math.max(0, w - xr) + 'px'; R0.style.height = h + 'px' }
          } catch { /* removido */ }
        }
        place()
        ts.subscribeVisibleLogicalRangeChange(place)
        ts.subscribeSizeChange(place)
        const pr = requestAnimationFrame(() => requestAnimationFrame(place))
        notes.push(...shades)
        ;(shades as (HTMLDivElement & { off?: () => void })[]).push()
        notes.push({ remove: () => { cancelAnimationFrame(pr); try { ts.unsubscribeVisibleLogicalRangeChange(place); ts.unsubscribeSizeChange(place) } catch { /* removido */ } } } as unknown as HTMLElement)
      }
      // duplo clique/toque no eixo do tempo: volta a visão para a janela analisada (não para o período inteiro)
      const onDbl = (e: MouseEvent) => {
        const bb = el.getBoundingClientRect(), x = e.clientX - bb.left, y = e.clientY - bb.top
        if (regionAt(x, y, ts.width(), el.clientHeight - ts.height()) !== 'time') return
        if (analyzedRef.current.lo <= 0 && analyzedRef.current.hi >= nRows - 1) return // janela = período: redefinição padrão
        e.stopImmediatePropagation(); e.preventDefault()
        showAnalyzed()
      }
      el.addEventListener('dblclick', onDbl, true)
      return () => {
        cancelAnimationFrame(rafs)
        el.removeEventListener('dblclick', onDbl, true)
        try { ts.unsubscribeVisibleLogicalRangeChange(onRange) } catch { /* removido */ }
        notes.forEach(n => n.remove()); off?.()
        if (chartRef.current === chart) chartRef.current = null
      }
    }
    return { rows, a, panes, div, pp, overlay, lo, hi, shortHist, usedMax, autoDeg: (a as AutoAnalysis)?.auto ?? null }
  }, [all, period, sens, showSubs, showAlt, ticker, tf, win, onRange, noCountMsg, checkView, showAnalyzed, showBars])

  const note = useMemo(() => L(
    'Automatic, rule-based wave count on daily, weekly or monthly bars of the selected period. Educational and subjective: not a recommendation.',
    'Contagem automática de ondas, baseada em regras, nas barras diárias, semanais ou mensais do período. Educacional e subjetiva: não é recomendação.'), [])
  rowsLenRef.current = calc?.rows.length ?? 0
  rowsRef.current = calc?.rows ?? []
  if (calc) analyzedRef.current = { lo: calc.lo, hi: calc.hi }
  useEffect(() => { checkView() }, [calc, checkView])
  if (!calc) return <FnScreen code="EWAVE" ticker={ticker} note={note}><Loading err={err} /></FnScreen>
  const { a, rows } = calc
  const b = a?.best ?? null
  const last = rows[rows.length - 1]
  // nenhuma data de pivô pode passar da última barra (defensivo)
  const dt = (i: number) => { const t = rows[Math.max(0, Math.min(rows.length - 1, i))]?.time ?? last.time; return dBR(t > last.time ? last.time : t) }
  const tog = (on: boolean, set: (v: boolean) => void, en: string, pt: string, k: string, tip?: string) => (
    <button data-ew-toggle={k} aria-pressed={on} onClick={() => set(!on)} title={tip} className="px-2 py-[1px] text-[12px] border"
      style={{ borderColor: C.line, background: on ? C.amber : 'transparent', color: on ? tc('#000') : C.amber }}>{L(en, pt)}</button>)
  const presetOn = (p: typeof PRESETS[number]) => p.tf === tf && p.p === period && !win
  const tfName = tf === 'd' ? L('daily', 'diário') : tf === 'w' ? L('weekly', 'semanal') : L('monthly', 'mensal')
  const smallBtn = 'px-2 py-[1px] text-[11px] border'
  return (
    <FnScreen code="EWAVE" ticker={ticker} title={L('Elliott Wave', 'Ondas de Elliott')} ownTitle note={note} deskWrap
      right={<>
        <Field label={L('Bars', 'Barras')}><Btns opts={[{ v: 'd', l: L('Daily', 'Diário') }, { v: 'w', l: L('Weekly', 'Semanal') }, { v: 'm', l: L('Monthly', 'Mensal') }]} value={tf} onChange={pickTf} /></Field>
        <Field label={L('Degree', 'Grau')}><Btns opts={[{ v: 'fine', l: L('Fine', 'Fino') }, { v: 'normal', l: L('Normal', 'Normal') }, { v: 'coarse', l: L('Large', 'Amplo') }]} value={sens} onChange={pickSens} /></Field>
        {tog(showSubs, setShowSubs, 'Sub-waves', 'Subondas', 'subs')}
        {tog(showAlt, setShowAlt, 'Alternate', 'Alternativa', 'alt')}
        {tog(auto, toggleAuto, 'Auto', 'Auto', 'auto', L('Auto: recount on the visible range after zooming or dragging', 'Auto: recontar na faixa visível depois de zoom ou arrasto'))}
        <Btns opts={PERIODS} value={period} onChange={setPeriod} />
      </>} wrap>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 pb-1 text-[12px]" data-ew-head>
        <span style={{ color: C.muted }}>{dBR(last.time)}</span>
        <span>{L('Last', 'Último')} <b style={{ color: C.amber }}>{nf(last.close)}</b></span>
        <span data-ew-state style={{ color: C.white }}>{stateText(b, a)}</span>
        <span>{L('Score', 'Pontuação')} <b data-ew-score style={{ color: b ? C.amber : C.muted }}>{b ? b.score + '/100 · ' + conf(b.score) : '—'}</b></span>
        <span data-ew-window data-ew-win-lo={calc.lo} data-ew-win-hi={calc.hi} style={{ color: C.muted }}
          title={L('Bars used for the count. Zooming and dragging only change the view.', 'Barras usadas na contagem. Zoom e arrasto só mudam a visão.')}>
          {L('Analyzed', 'Analisado')}: {dt(calc.lo)} → {dt(calc.hi)} · {tfName}
          {calc.usedMax ? L(' · Max (no count in the period)', ' · Máx (sem contagem no período)') : calc.shortHist ? L(' · Max available', ' · Máx disponível') : ''}
          {auto ? L(' · auto', ' · auto') : ''}
          {calc.autoDeg ? ' · ' + L('degree', 'grau') + ' ' + (calc.autoDeg.sens === 'finer' ? L('finer', 'mais fino') : calc.autoDeg.sens === 'fine' ? L('Fine', 'Fino') : calc.autoDeg.sens === 'normal' ? 'Normal' : L('Large', 'Amplo')) + ' ' + L('(auto)', '(automático)') : ''}
        </span>
        <span className="flex items-center gap-1" data-ew-presets-wrap><span style={{ color: C.muted }}>{L('Presets', 'Atalhos')}</span>
          <div className="flex gap-0 border" style={{ borderColor: C.line }} data-ew-presets>
            {PRESETS.map(p => { const on = presetOn(p); return (
              <button key={p.tf + p.p} data-ew-preset={p.tf + p.p} aria-pressed={on} onClick={() => applyPreset(p)}
                title={L(p.tip[0], p.tip[1])} className="px-2 py-[1px] text-[12px] border-r last:border-r-0 whitespace-nowrap"
                style={{ borderColor: C.line, background: on ? C.amber : 'transparent', color: on ? tc('#000') : C.amber }}>{L(p.en, p.pt)}</button>) })}
          </div>
        </span>
        <span className="flex items-center gap-1" data-ew-actions>
          {<button data-ew-recalc onClick={recalcHere} className={smallBtn} style={{ borderColor: C.amber, color: C.amber, background: tc('rgba(255,160,40,0.10)') }}
            title={differs ? L('Recount the waves using only the bars visible now', 'Recontar as ondas usando só as barras visíveis agora') : L('Recount on the bars visible now. Zoom or drag first to choose another window; if the view is the analyzed window, the current count is kept.', 'Recontar nas barras visíveis agora. Dê zoom ou arraste antes para escolher outra janela; se a visão é a janela analisada, a contagem atual é mantida.')}>{L('Recalculate for this window', 'Recalcular nesta janela')}</button>}
          {(moved || differs) && <button data-ew-back onClick={showAnalyzed} className={smallBtn} style={{ borderColor: C.line, color: C.muted }}
            title={L('Show the analyzed window again (or double-click the time axis)', 'Mostrar de novo a janela analisada (ou dê duplo clique no eixo do tempo)')}>{L('Back to analyzed window', 'Voltar à janela analisada')}</button>}
          {win && <button data-ew-period onClick={backToPeriod} className={smallBtn} style={{ borderColor: C.line, color: C.muted }}
            title={L('Analyze the whole loaded period again', 'Analisar de novo o período carregado inteiro')}>{L('Whole period', 'Período inteiro')}</button>}
          {tooShort && differs && <span data-ew-tooshort style={{ color: C.amber }}>{L('Zoom out a little: at least 30 bars are needed.', 'Afaste um pouco: são necessárias pelo menos 30 barras.')}</span>}
        </span>
      </div>
      <div className="grid gap-2 fn-grid" style={{ gridTemplateColumns: '1fr 300px' }}>
        <FnChart panes={calc.panes} height={600} minFit={300} alwaysLegend rightMargin={desk ? 0.18 : 0.3} rightSlack={Math.round(calc.rows.length * 0.6)} overlay={calc.overlay} viewKey={[ticker, tf, period, viewNonce].join('|')} />
        <EwSide>
          {b && <W35 b={b} div={calc.div} pp={calc.pp} />}
          <Panel title={L('Current count', 'Contagem atual')}>
            {!b ? <div className="px-2 py-2" data-ew-nocount-panel style={{ color: C.amber }}>{noCountMsg}</div> : (
              <table className="w-full" data-ew-count><tbody>
                {b.pts.map(p => <tr key={p.i + p.label} className="border-b" style={{ borderColor: C.line }}>
                  <td className="px-2" style={{ color: DEG_COLOR[0] }}>{waveText(p.label, 0) || L('start', 'início')}</td>
                  <td className="px-1" style={{ color: C.muted }}>{dt(p.i)}{p.prov ? ' *' : ''}</td>
                  <td className="px-2 text-right">{nf(p.p)}</td></tr>)}
              </tbody></table>)}
            {b?.diagonal && <div className="px-2 py-1" style={{ color: C.muted }}>{L('Ending/leading diagonal (overlap allowed).', 'Diagonal (sobreposição permitida).')}</div>}
          </Panel>
          {b && <Panel title={L('Rules (must hold)', 'Regras (obrigatórias)')}>
            <ul className="px-2 py-1" data-ew-rules>{b.rules.map(r => <li key={r.id}><span style={{ color: r.ok ? C.up : C.down }}>{r.ok ? '✓' : '✗'}</span> {L(...(RULE_TXT[r.id] || [r.id, r.id]))}{r.diagonal ? L(' (diagonal)', ' (diagonal)') : ''}</li>)}</ul>
          </Panel>}
          {b && <Panel title={L('Guidelines (score)', 'Diretrizes (pontuação)')}>
            <ul className="px-2 py-1">{b.guides.map(g => <li key={g.id} className="flex justify-between gap-2"><span>{L(...(GUIDE_TXT[g.id] || [g.id, g.id]))}</span><span style={{ color: g.s >= 0.6 ? C.up : g.s >= 0.3 ? C.amber : C.muted }}>{Math.round(g.s * 100)}%</span></li>)}</ul>
          </Panel>}
          {b && <Panel title={L('Wave sizes', 'Tamanho das ondas')}>
            <table className="w-full" data-ew-sizes><thead><tr style={{ color: C.muted }}><th className="px-1 text-left">{L('Wave', 'Onda')}</th><th className="text-right">Δ</th><th className="text-right">Δ%</th><th className="text-right">{L('Bars', 'Barras')}</th><th className="px-1 text-right">{L('Ratio', 'Razão')}</th></tr></thead>
              <tbody>{[...waveSizes(b.pts).map(w => ({ ...w, deg: 0 as const })), ...(showSubs ? (a!.subs[a!.subs.length - 1] ? waveSizes(a!.subs[a!.subs.length - 1].pts).map(w => ({ ...w, deg: 1 as const })) : []) : [])].map((w, k) =>
                <tr key={k} className="border-b" style={{ borderColor: C.line }} title={`${L(...DEG_NAME[w.deg])} · ${dt(w.from.i)} → ${dt(w.to.i)} · ${nf(w.from.p)} → ${nf(w.to.p)}`}>
                  <td className="px-1" style={{ color: DEG_COLOR[w.deg] }}>{waveText(w.label, w.deg)}</td>
                  <td className="text-right">{w.abs > 0 ? '+' : ''}{nf(w.abs)}</td>
                  <td className="text-right" style={{ color: (w.pct ?? 0) >= 0 ? C.up : C.down }}>{w.pct == null ? '—' : `${w.pct > 0 ? '+' : ''}${nf(w.pct * 100, 1)}%`}</td>
                  <td className="text-right" style={{ color: C.muted }}>{w.bars}</td>
                  <td className="px-1 text-right">{w.ratio == null ? '—' : `${nf(w.ratio, 3)}${w.ref === 'retr' ? ' r' : w.ref === 'W1' ? '×1' : w.ref === 'WA' ? '×A' : ' 0-5'}`}</td></tr>)}</tbody></table>
            <div className="px-1 text-[11px]" style={{ color: C.muted }}>{L('r = retracement of the previous wave; ×1 = multiple of wave 1; ×A = multiple of wave A.', 'r = retração da onda anterior; ×1 = múltiplo da onda 1; ×A = múltiplo da onda A.')}</div>
          </Panel>}
          <Panel title={L('Projected levels', 'Níveis projetados')}>
            {!a?.proj.length ? <div className="px-2 py-1" style={{ color: C.muted }}>—</div> : (
              <table className="w-full" data-ew-proj><tbody>{a.proj.map((p, k) => <tr key={k} className="border-b" style={{ borderColor: C.line }}>
                <td className="px-2" style={{ color: PROJ_COLOR[p.kind] }}>{projText(p)}</td>
                <td className="px-1 text-right">{nf(p.price)}</td>
                <td className="px-2 text-right" style={{ color: C.muted }}>{p.dist == null ? '—' : `${p.dist > 0 ? '+' : ''}${nf(p.dist * 100, 1)}%`}</td></tr>)}</tbody></table>)}
          </Panel>
          <Panel title={L('Alternate count', 'Contagem alternativa')}>
            <div className="px-2 py-1" data-ew-alt>{a?.alt ? <>
              <div>{a.alt.pts.filter(p => p.label !== '0').map(p => waveText(p.label, 0)).join(' ')} · {L('score', 'pontuação')} {a.alt.score}/100</div>
              <div style={{ color: C.muted }}>{L('Ends', 'Termina')} {dt(a.alt.pts[a.alt.pts.length - 1].i)} · {L('next', 'próxima')}: {a.alt.m < 8 ? waveText(['0', '1', '2', '3', '4', '5', 'A', 'B', 'C'][a.alt.m + 1], 0) : '—'}</div>
            </> : '—'}</div>
          </Panel>
          {showSubs && <Panel title={L('Sub-waves', 'Subondas')}>
            <div className="px-2 py-1" style={{ color: DEG_COLOR[1] }}>{a?.subs.length ? a.subs.map(s => `${waveText(s.wave, 0)}: ${s.pts.filter(p => p.label !== '0').map(p => waveText(p.label, 1)).join(' ')}${s.developing ? L(' (in progress)', ' (em curso)') : ''}`).map((t, i) => <div key={i}>{t}</div>) : '—'}
              {a?.minors.map((mn, i) => <div key={'m' + i} style={{ color: DEG_COLOR[2] }}>{L('Inside', 'Dentro de')} {waveText(mn.wave, 1)}: {mn.pts.filter(p => p.label !== '0').map(p => waveText(p.label, 2)).join(' ')}{mn.developing ? L(' (in progress)', ' (em curso)') : ''}</div>)}</div>
          </Panel>}
          <div className="px-1 text-[11px]" style={{ color: C.muted }}>{L('* pivot still forming. Subjective and educational; not a recommendation.', '* pivô ainda em formação. Subjetivo e educacional; não é recomendação.')}</div>
        </EwSide>
      </div>
    </FnScreen>
  )
}

/** painel lateral: dentro do FitArea, então acompanha a escala do encaixe (antes o useFitH era chamado fora do
 *  provedor e o painel ficava fixo em 600 px; em telas baixas o gráfico era esmagado até a escala mínima) */
function EwSide({ children }: { children: React.ReactNode }) {
  const sideH = useFitH(600, 300)
  return <div className="overflow-y-auto space-y-2 text-[12px]" style={{ maxHeight: sideH }} data-ew-side>{children}</div>
}

/** destaque das ondas 3 e 5 (os impulsos principais): tamanho, razão à onda 1, alvos de Fibonacci e divergência no RSI */
function W35({ b, div, pp }: { b: Count; div: ReturnType<typeof rsiDivergence>; pp: ReturnType<typeof projPath> }) {
  const P = b.pts, d = b.dir
  const len = (k: number) => (P[k] && P[k - 1] ? Math.abs(P[k].p - P[k - 1].p) : null)
  const w1 = len(1), w3 = len(3), w5 = len(5)
  const t3 = P[2] && w1 ? [1, 1.618, 2.618].map(r => ({ r, p: P[2].p + d * r * w1 })) : []
  const t5 = P[4] && w1 && P[3] ? [{ r: 1, k: '×1', p: P[4].p + d * w1 }, { r: 0.618, k: '0-3', p: P[4].p + d * 0.618 * Math.abs(P[3].p - P[0].p) }, { r: 1.618, k: '×1', p: P[4].p + d * 1.618 * w1 }] : []
  const row = (lab: string, w: number | null, tg: { r: number; p: number; k?: string }[], live: boolean) => (
    <div className="px-2 py-1 border-b" style={{ borderColor: C.line }}>
      <div><b style={{ color: DEG_COLOR[0] }}>{waveText(lab, 0)}</b> {w != null && w1 ? <>{nf(w)} · <b>{nf(w / w1, 3)}×</b> {L('wave 1', 'onda 1')}{lab === '3' && w3 != null && w1 && w5 != null ? (w3 >= Math.max(w1, w5) ? L(' · longest', ' · a mais longa') : '') : ''}{lab === '5' && w != null && w3 != null && w > w3 ? L(' · extended', ' · estendida') : ''}</> : live ? L('in progress', 'em curso') : '—'}</div>
      <div style={{ color: C.muted }}>{tg.length ? tg.map(t => `${nf(t.r, 3)}${t.k === '0-3' ? '×(0→3)' : '×W1'} ${nf(t.p)}`).join(' · ') : '—'}</div>
    </div>)
  return (
    <Panel title={L('Waves 3 and 5 (main impulses)', 'Ondas 3 e 5 (impulsos principais)')}>
      <div data-ew-w35>
        {row('3', w3, t3, b.m === 2)}
        {row('5', w5, t5, b.m === 4)}
        <div className="px-2 py-1" style={{ color: div?.divergence ? DIV_COLOR : C.muted }} data-ew-div>
          RSI 14: {div ? <>{waveText('3', 0)} {nf(div.r3, 1)} → {waveText('5', 0)}{div.prov ? '*' : ''} {nf(div.r5, 1)} · {div.divergence ? L('divergence (price beyond wave 3, RSI below)', 'divergência (preço além da onda 3, RSI abaixo)') : L('no divergence', 'sem divergência')}</> : '—'}
        </div>
        {pp && <div className="px-2 pb-1" style={{ color: C.muted }} data-ew-next>{L('Next expected', 'Próxima esperada')}: {waveText(pp.wave, 0)} ≈ {nf(pp.to.p)} ({nf(pp.ratio, 3)}×{pp.base.slice(1)}) · {L('time ≈ reference wave, approximate', 'tempo ≈ onda de referência, aproximado')}</div>}
      </div>
    </Panel>
  )
}
