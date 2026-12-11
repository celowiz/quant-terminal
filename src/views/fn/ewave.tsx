'use client'
/** EWAVE — Ondas de Elliott (contagem automática, determinística). Lógica em lib/ewave.mjs; gráfico = FnChart (candles +
 *  rótulos por grau + trajetórias + níveis projetados), com o duplo clique/roda de lib/chartInteract.ts. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { tc } from '../../lib/themeRuntime'
import { getPrices, type Price } from '../../lib/static'
import { lang } from '../../lib/settings'
import { FnScreen, Panel, Btns, Field, Loading, C, nf, dBR, short, isoMinus, useFitH, useDesktop } from '../../components/fn/kit'
import FnChart, { type PaneDef, type SeriesDef } from '../../components/fn/FnChart'
import { analyze, channel, projPath, rsiDivergence, waveSizes, MIN_SCORE, type Analysis, type Count, type LPivot, type Proj, type Sub } from '../../lib/ewave.mjs'
import { rsi } from '../../lib/quant'
import { marginOverlay, type ChartOverlay, type MarginLine, type MarginPath } from '../../components/fn/chartOverlay'

const L = (en: string, pt: string) => (lang() === 'pt' ? pt : en)
type Sens = 'fine' | 'normal' | 'coarse'
const PERIODS = [{ v: '1A', l: '1Y' }, { v: '2A', l: '2Y' }, { v: '5A', l: '5Y' }, { v: 'MAX', l: 'Max' }]
const since = (last: string, p: string) => p === '1A' ? isoMinus(last, 0, 0, 1) : p === '2A' ? isoMinus(last, 0, 0, 2) : p === '5A' ? isoMinus(last, 0, 0, 5) : '0000'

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

function useBars(ticker: string, tf: 'd' | 'w') {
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
  // período por tipo de barra: diário começa em 2A; semanal em 5A (2A semanal tem poucas barras e quase nunca dá contagem)
  const [periods, setPeriods] = useState<{ d: string; w: string }>({ d: '2A', w: '5A' })
  const [tf, setTf] = useState<'d' | 'w'>('d')
  const period = periods[tf]
  const setPeriod = (v: string) => setPeriods(p => ({ ...p, [tf]: v }))
  const [locked, setLocked] = useState(false)
  const lockedRef = useRef(locked); lockedRef.current = locked
  // janela visível escolhida pelo zoom/arrasto (índices nas barras do período); null = período inteiro
  const [win, setWin] = useState<{ lo: number; hi: number } | null>(null)
  const winRef = useRef(win); winRef.current = win
  const [sens, setSens] = useState<Sens>('normal')
  useEffect(() => { setWin(null) }, [period, tf, sens, ticker])
  const [showSubs, setShowSubs] = useState(true)
  const [showAlt, setShowAlt] = useState(false)
  const { rows: all, err } = useBars(ticker, tf)
  const sideH = useFitH(600, 200)
  const desk = useDesktop()
  const cache = useRef(new Map<string, Analysis | null>())
  // zoom/arrasto: depois de ~350 ms parado, recalcula a contagem só com as barras visíveis
  const rowsLenRef = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastRange = useRef<{ from: number; to: number } | null>(null)
  const applyRange = useCallback(() => {
    const r = lastRange.current
    if (lockedRef.current || !r) return
    const n = rowsLenRef.current
      if (!n) return
      const lo = Math.max(0, Math.ceil(r.from - 0.5)), hi = Math.min(n - 1, Math.floor(r.to + 0.5))
      const full = lo <= 1 && hi >= n - 2
      const cur = winRef.current
      if (full) { if (cur) setWin(null); return }
      if (hi - lo + 1 < 30) return
      if (cur && Math.abs(cur.lo - lo) <= 1 && Math.abs(cur.hi - hi) <= 1) return
      setWin({ lo, hi })
  }, [])
  const onRange = useCallback((r: { from: number; to: number } | null) => {
    if (r) lastRange.current = { from: r.from, to: r.to }
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(applyRange, 350)
  }, [applyRange])
  // destravar: aplica a faixa visível atual
  useEffect(() => { if (!locked) applyRange() }, [locked, applyRange])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const noCountMsg = L(
    'No Elliott count passes the rules here. Try a longer period (5Y or Max), a finer degree, or zoom into a smaller range.',
    'Nenhuma contagem de Elliott passa nas regras aqui. Tente um período maior (5A ou Máx), um grau mais fino ou dê zoom numa faixa menor.')
  const calc = useMemo(() => {
    if (!all?.length) return null
    const from = since(all[all.length - 1].time, period)
    const off = all.findIndex(r => r.time >= from)
    let rows = all.slice(Math.max(0, off))
    const rsiAll = rsi(all.map(r => r.close), 14)
    const rs = rsiAll.slice(all.length - rows.length)
    // barras analisadas: a janela visível (zoom/arrasto) ou o período inteiro
    const lo = win ? Math.max(0, Math.min(win.lo, rows.length - 1)) : 0
    const hi = win ? Math.max(lo, Math.min(win.hi, rows.length - 1)) : rows.length - 1
    const sub = win ? rows.slice(lo, hi + 1) : rows
    const ck = `${ticker}|${tf}|${sens}|${period}|${rows.length}|${rows[rows.length - 1]?.time}|${lo}|${hi}`
    let a: Analysis | null
    if (cache.current.has(ck)) a = cache.current.get(ck)!
    else {
      a = sub.length >= 30 ? analyze(sub, sens) : null
      if (a && win) a = shiftAnalysis(a, lo)
      cache.current.set(ck, a)
      if (cache.current.size > 80) cache.current.delete(cache.current.keys().next().value as string)
    }
    // semanal sem contagem no período escolhido (5A): tenta o histórico completo
    if (!win && tf === 'w' && period === '5A' && !a?.best && rows.length < all.length) {
      const full = analyze(all, sens)
      if (full?.best) { rows = all; a = full }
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
    const degTitle = (deg: 0 | 1 | 2, pts: LPivot[]) => { const l = pts[pts.length - 1]; return `${L(...DEG_NAME[deg])} ${waveText(l.label, deg) || ''} ${nf(l.p)}` }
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
    const lv: MarginLine[] = a ? a.proj.slice(0, 6).map(p => ({ price: p.price, color: PROJ_COLOR[p.kind], text: `${projText(p)} ${nf(p.price)}`, strong: p.kind === 'target' })) : []
    const last = rows.length - 1
    // caminho pontilhado: do último candle (fechamento) até o alvo da próxima onda, dentro da margem direita
    const mp: MarginPath | null = pp ? { from: { i: last, p: rows[last].close }, to: { i: Math.max(pp.to.i, last + 3), p: pp.to.p }, color: DEG_COLOR[0], label: waveText(pp.wave, 0) } : null
    const margin = marginOverlay(last, lv, mp)
    // sobreposição da margem + aviso quando não há contagem + aviso da faixa visível analisada
    const overlay: ChartOverlay = (chart, main, el) => {
      const off = margin(chart, main, el)
      const ts = chart.timeScale()
      ts.subscribeVisibleLogicalRangeChange(onRange)
      const notes: HTMLDivElement[] = []
      const note = (text: string, top: string, attr: string) => {
        const d = document.createElement('div')
        d.setAttribute(attr, '')
        d.textContent = text
        d.style.cssText = `position:absolute;left:8px;top:${top};z-index:4;pointer-events:none;max-width:70%;font-size:11px;line-height:15px;padding:3px 6px;border:1px solid rgba(255,160,40,0.6);background:rgba(0,0,0,0.72);color:#FFA028`
        el.appendChild(d); notes.push(d)
      }
      if (!b) note(noCountMsg, '8px', 'data-ew-nocount')
      if (win) note(`${L('Count on visible range', 'Contagem na faixa visível')}: ${dBR(rows[lo].time)} → ${dBR(rows[hi].time)}${locked ? L(' · locked', ' · travada') : ''}`, b ? '8px' : '52px', 'data-ew-window')
      return () => { try { ts.unsubscribeVisibleLogicalRangeChange(onRange) } catch { /* removido */ } ; notes.forEach(n => n.remove()); off?.() }
    }
    return { rows, a, panes, div, pp, overlay, lo, hi }
  }, [all, period, sens, showSubs, showAlt, ticker, tf, win, locked, onRange, noCountMsg])

  const note = useMemo(() => L(
    'Automatic, rule-based wave count on daily or weekly bars of the selected period. Educational and subjective: not a recommendation.',
    'Contagem automática de ondas, baseada em regras, nas barras diárias ou semanais do período. Educacional e subjetiva: não é recomendação.'), [])
  rowsLenRef.current = calc?.rows.length ?? 0
  if (!calc) return <FnScreen code="EWAVE" ticker={ticker} note={note}><Loading err={err} /></FnScreen>
  const { a, rows } = calc
  const b = a?.best ?? null
  const last = rows[rows.length - 1]
  // nenhuma data de pivô pode passar da última barra (defensivo)
  const dt = (i: number) => { const t = rows[Math.max(0, Math.min(rows.length - 1, i))]?.time ?? last.time; return dBR(t > last.time ? last.time : t) }
  const tog = (on: boolean, set: (v: boolean) => void, en: string, pt: string, k: string) => (
    <button data-ew-toggle={k} aria-pressed={on} onClick={() => set(!on)} className="px-2 py-[1px] text-[12px] border"
      style={{ borderColor: C.line, background: on ? C.amber : 'transparent', color: on ? tc('#000') : C.amber }}>{L(en, pt)}</button>)
  return (
    <FnScreen code="EWAVE" ticker={ticker} title={L('Elliott Wave (auto count)', 'Ondas de Elliott (contagem automática)')} ownTitle note={note}
      right={<>
        <Field label={L('Bars', 'Barras')}><Btns opts={[{ v: 'd', l: L('Daily', 'Diário') }, { v: 'w', l: L('Weekly', 'Semanal') }]} value={tf} onChange={setTf} /></Field>
        <Field label={L('Degree', 'Grau')}><Btns opts={[{ v: 'fine', l: L('Fine', 'Fino') }, { v: 'normal', l: L('Normal', 'Normal') }, { v: 'coarse', l: L('Large', 'Amplo') }]} value={sens} onChange={setSens} /></Field>
        {tog(showSubs, setShowSubs, 'Sub-waves', 'Subondas', 'subs')}
        {tog(showAlt, setShowAlt, 'Alternate', 'Alternativa', 'alt')}
        {tog(locked, setLocked, 'Lock count', 'Travar contagem', 'lock')}
        <Btns opts={PERIODS} value={period} onChange={setPeriod} />
      </>} wrap>
      <div className="flex flex-wrap gap-x-4 px-1 pb-1 text-[12px]" data-ew-head>
        <span style={{ color: C.muted }}>{dBR(last.time)}</span>
        <span>{L('Last', 'Último')} <b style={{ color: C.amber }}>{nf(last.close)}</b></span>
        <span data-ew-state style={{ color: C.white }}>{stateText(b, a)}</span>
        <span>{L('Score', 'Pontuação')} <b data-ew-score style={{ color: b ? C.amber : C.muted }}>{b ? `${b.score}/100 · ${conf(b.score)}` : '—'}</b></span>
      </div>
      <div className="grid gap-2 fn-grid" style={{ gridTemplateColumns: '1fr 300px' }}>
        <FnChart panes={calc.panes} height={600} alwaysLegend rightMargin={desk ? 0.18 : 0.3} rightSlack={Math.round(calc.rows.length * 0.6)} overlay={calc.overlay} viewKey={`${ticker}|${tf}|${period}`} />
        <div className="overflow-y-auto space-y-2 text-[12px]" style={{ maxHeight: sideH }} data-ew-side>
          {b && <W35 b={b} div={calc.div} pp={calc.pp} />}
          <Panel title={L('Current count', 'Contagem atual')}>
            {!b ? <div className="px-2 py-2" data-ew-nocount-panel style={{ color: C.amber }}>{noCountMsg}</div> : (
              <table className="w-full"><tbody>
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
        </div>
      </div>
    </FnScreen>
  )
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
        {pp && <div className="px-2 pb-1" style={{ color: C.muted }}>{L('Next expected', 'Próxima esperada')}: {waveText(pp.wave, 0)} ≈ {nf(pp.to.p)} ({nf(pp.ratio, 3)}×{pp.base.slice(1)}) · {L('time ≈ reference wave, approximate', 'tempo ≈ onda de referência, aproximado')}</div>}
      </div>
    </Panel>
  )
}
