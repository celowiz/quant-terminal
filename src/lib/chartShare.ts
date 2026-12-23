// "Imagem para compartilhar" genérica para as funções de gráfico (DIDI, GPC, RRG, HMOV, MACD, RSI, SEAG, SEAH).
// O gráfico é redesenhado fora da vista, num quadro maior e com a proporção do cartão; o cartão recebe cabeçalho
// (função, ticker, nome, período/parâmetros, data, último preço, métricas), o painel lateral quando existe
// (embaixo no 4:5, à direita no 1:1 e no 16:9) e rodapé com a URL exata da página.
// Tudo no navegador, sem serviço externo. A EWAVE continua com o gerador próprio (ewaveShare.ts).
import { lang } from './settings'
import { pathParts } from './static'
import {
  SHARE_SCALE, chartShareCode, stageSize, placeChart, shareFileNameFor,
} from './chartShareLayout.mjs'
import { SHARE_FORMATS, type ShareFormat } from './ewaveShare'

export { SHARE_FORMATS }
export type { ShareFormat }

type Code = 'DIDI' | 'GPC' | 'RRG' | 'HMOV' | 'MACD' | 'RSI' | 'SEAG' | 'SEAH'
type RGB = [number, number, number]
type Metric = { label?: string; value: string; color?: string }
type Cell = { t: string; c: string; align?: 'l' | 'r' | 'c' }
type Table = { title: string; cols: number; rows: Cell[][]; colSizes?: number[] }
type Shot = { img: HTMLImageElement; w: number; h: number; px: number }
type Info = {
  code: Code; subject: string; name: string; tag: string; line2: string
  metrics: Metric[]; legend: { t: string; c: string }[]; table: Table | null; url: string
}

const TXT = {
  en: {
    fn: { DIDI: 'Didi Index (Agulhada)', GPC: 'Candle Chart', RRG: 'Relative Rotation Graph', HMOV: 'Index Movers (history)', MACD: 'MACD Indicator', RSI: 'RSI Indicator', SEAG: 'Seasonality Graph', SEAH: 'Seasonality Heatmap' } as Record<Code, string>,
    period: 'Period', last: 'Last', note: 'Educational use, not a recommendation',
    fast: 'Fast', slow: 'Slow', signal: 'Signal', periods: 'Periods', overbought: 'Overbought', oversold: 'Oversold',
    didiParams: 'Didi', short: 'Short', mid: 'Mid', long: 'Long', years: 'Years', modeLines: 'Lines', modeHla: 'Max/Min/Avg',
    daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly',
    date: 'Date', open: 'O', high: 'H', low: 'L', close: 'C', vol: 'Vol',
    heikin: 'Heikin-Ashi', boll: 'Bollinger', vp: 'Volume profile', volume: 'Volume', sma: 'SMAVG',
    weekOf: 'Week of', tail: 'tail', wk: 'wk', vs: 'vs',
    crosses: 'Recent crossovers', buy: 'buy', sell: 'sell', stats: 'Period statistics', byYear: 'Return by year',
    year: 'Year', yearRet: 'Year ret.', max: 'Max', min: 'Min', assets: 'Assets', ratio: 'Ratio', mom: 'Mom', quad: 'Quadrant',
    monthlyTab: 'Monthly', weeklyTab: 'Weekly', dowTab: 'Day of week',
  },
  pt: {
    fn: { DIDI: 'Agulhada do Didi (Didi Index)', GPC: 'Gráfico de candles', RRG: 'Gráfico de rotação relativa', HMOV: 'Contribuição por ação no índice (histórico)', MACD: 'Indicador MACD', RSI: 'Indicador RSI', SEAG: 'Gráfico de sazonalidade', SEAH: 'Mapa de calor de sazonalidade' } as Record<Code, string>,
    period: 'Período', last: 'Último', note: 'Uso educacional, não é recomendação',
    fast: 'Rápida', slow: 'Lenta', signal: 'Sinal', periods: 'Períodos', overbought: 'Sobrecomprado', oversold: 'Sobrevendido',
    didiParams: 'Agulhada', short: 'Curta', mid: 'Média', long: 'Longa', years: 'Anos', modeLines: 'Linhas', modeHla: 'Máx/Mín/Méd',
    daily: 'Diário', weekly: 'Semanal', monthly: 'Mensal', quarterly: 'Trimestral', yearly: 'Anual',
    date: 'Data', open: 'O', high: 'H', low: 'L', close: 'C', vol: 'Vol',
    heikin: 'Heikin-Ashi', boll: 'Bollinger', vp: 'Perfil de volume', volume: 'Volume', sma: 'SMAVG',
    weekOf: 'Semana de', tail: 'rastro', wk: 'sem', vs: 'vs',
    crosses: 'Cruzamentos recentes', buy: 'compra', sell: 'venda', stats: 'Estatísticas do período', byYear: 'Retorno por ano',
    year: 'Ano', yearRet: 'Ret. ano', max: 'Máx', min: 'Mín', assets: 'Ativos', ratio: 'Ratio', mom: 'Mom', quad: 'Quadr.',
    monthlyTab: 'Mensal', weeklyTab: 'Semanal', dowTab: 'Dia da semana',
  },
}
type T = typeof TXT.en

const BG = '#0b0c10', PANEL = '#101010', AMBER = '#FFA028', TEXT = '#e2e8f0', MUTED = '#9a9a9a', LINE = '#303030', WHITE = '#ffffff'
const UP = '#3DDC84', DOWN = '#FF4D4D'
const FONT = "'IBM Plex Mono','Roboto Mono','SFMono-Regular',Menlo,Consolas,'DejaVu Sans Mono',ui-monospace,monospace"

export const chartShareRoute = (): Code | null => (typeof window === 'undefined' ? null : (chartShareCode(pathParts()) as Code | null))

const txt = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
const q = (sel: string, root: ParentNode = document) => root.querySelector(sel) as HTMLElement | null
const qa = (sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll(sel)) as HTMLElement[]

/** cor computada -> rgb; null se transparente */
function rgbOf(c: string): RGB | null {
  const m = c.match(/rgba?\(([^)]+)\)/)
  if (!m) return null
  const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number)
  if (p.length >= 4 && p[3] === 0) return null
  return [p[0], p[1], p[2]]
}
const hex = (c: RGB) => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
const colorOf = (el: Element | null | undefined, fallback = TEXT) => { const c = el ? rgbOf(getComputedStyle(el).color) : null; return c ? hex(c) : fallback }

/** botão ativo de um grupo: aria-pressed, senão fundo âmbar */
function activeBtn(btns: HTMLElement[]): HTMLElement | null {
  const byAria = btns.find(b => b.getAttribute('aria-pressed') === 'true')
  if (byAria) return byAria
  return btns.find(b => { const c = rgbOf(getComputedStyle(b).backgroundColor); return !!c && c[0] > 200 && c[1] > 110 && c[1] < 210 && c[2] < 100 }) || null
}
const pressedText = (root: ParentNode, sel = 'button') => txt(activeBtn(qa(sel, root)))

const tickerName = () => (q('.ticker-name-label') as HTMLElement | null)?.title?.trim() || ''
const asOf = () => txt(q('[data-asof]')).replace(/^(Ref\.|As of)\s*/i, '')
const shortTk = (tk: string) => tk.replace(/\.SA$/i, '')

/** linha de controles da função (onde ficam período e parâmetros) */
const controls = () => q('main .fn-strip')

function inputValues(): { label: string; value: string }[] {
  const cs = qa('main .fn-strip'); if (!cs.length) return []
  return cs.flatMap(c => qa('label', c)).map(l => ({ label: txt(l.querySelector('span')) || txt(l).replace(/[\d.,-]+$/, '').trim(), value: (l.querySelector('input') as HTMLInputElement | null)?.value ?? '' })).filter(x => x.value !== '')
}

/** grupos de botões com aria-pressed */
function buttonGroups(root: ParentNode | null): HTMLElement[] {
  if (!root) return []
  return qa('div.border', root).filter(g => g.querySelector('button[aria-pressed]'))
}

function legendFrom(sel: string): { t: string; c: string }[] {
  return qa(sel + ' > span').map(s => ({ t: txt(s.querySelector('span')) || txt(s).replace(/^■\s*/, ''), c: (s.style.color || colorOf(s) || WHITE) }))
}

function readTable(panel: HTMLElement | null): { head: string[]; rows: { t: string; c: string }[][] } | null {
  const tb = panel?.querySelector('table')
  if (!tb) return null
  const head = Array.from(tb.querySelectorAll('thead th')).map(th => txt(th))
  const rows = Array.from(tb.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).map(td => ({ t: txt(td), c: colorOf(td) })))
  return { head, rows }
}
const sidePanel = () => q('main .fn-grid > .border')

function readInfo(code: Code): Info {
  const pt = lang() === 'pt'
  const T: T = pt ? TXT.pt : TXT.en
  const parts = pathParts()
  const url = (window.location.host + window.location.pathname + window.location.search).replace(/^www\./, '')
  const base: Info = { code, subject: '', name: '', tag: '', line2: '', metrics: [], legend: [], table: null, url }
  const tk = (parts[1] || '').toUpperCase()
  const groups = buttonGroups(controls())
  const per = () => groups.length ? pressedText(groups[groups.length - 1]) : ''

  if (code === 'DIDI') {
    const p = groups[0] ? pressedText(groups[0]) : '', tf = groups[1] ? pressedText(groups[1]) : ''
    const iv = inputValues()
    const params = iv.length === 3 ? T.didiParams + ' ' + iv.map(x => x.value).join('/') : ''
    const lg = (k: string) => qa('[data-didi-legend="' + k + '"] > span').map(s => ({ t: txt(s), c: colorOf(s) }))
    const price = lg('price')
    const lastV = price[0]?.t.split(' ').slice(1).join(' ') || ''
    return { ...base, subject: tk, name: tickerName(), tag: [p && T.period + ' ' + p, tf, params].filter(Boolean).join(' · '),
      line2: [asOf(), lastV ? T.last + ' ' + lastV : ''].filter(Boolean).join('  ·  '),
      metrics: [...lg('trix'), ...lg('rsi').filter(x => !/^30 \/ 70$/.test(x.t)), ...lg('didi').filter(x => !/^(Agulhada|Didi) \(/.test(x.t) && !/^Zero/.test(x.t)), ...lg('drawdown')].map(x => ({ value: x.t, color: x.c })),
      legend: price.slice(1) }
  }
  if (code === 'GPC') {
    const titleEl = qa('main span').find(s => /^GPC · /.test(txt(s)))
    const bar = titleEl?.parentElement as HTMLElement | null
    const spans = bar ? Array.from(bar.children) as HTMLElement[] : []
    const val = (s: HTMLElement | undefined) => txt(s?.querySelector('b'))
    const price = txt(spans[0]), chg = txt(spans[1]), pct = txt(spans[2])
    const date = txt(spans.find(s => !s.querySelector('b') && /\d/.test(txt(s)) && /(\d{2}\/\d{2}\/\d{4}|\d{1,2} \w{3} \d{4})/.test(txt(s))))
    const find = (re: RegExp) => val(spans.find(s => re.test(txt(s))))
    const ohlc = { o: find(/^O\s/), h: find(/^H\s/), l: find(/^L\s/), c: find(/^C\s/), v: find(/^Vol\s/) }
    const perLab = pressedText(q('[data-gp-periods]') || document)
    const dates = qa('[data-gp-dates] input').map(i => (i as HTMLInputElement).value)
    const sel = q('main select') as HTMLSelectElement | null
    const tfLab = sel ? txt(sel.options[sel.selectedIndex]) : ''
    const fmtD = (iso: string) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(2, 4) : ''
    const studies: string[] = []
    const volBtn = qa('main button').find(b => /^Volume$/.test(txt(b)))
    if (volBtn && activeBtn([volBtn])) studies.push(T.volume)
    qa('main button').filter(b => /^SMAVG/.test(txt(b)) && activeBtn([b])).forEach(b => studies.push(txt(b)))
    if (q('[data-gpc-ha]')?.getAttribute('aria-pressed') === 'true') studies.push(T.heikin)
    if (q('[data-gpc-boll]')?.getAttribute('aria-pressed') === 'true') studies.push(T.boll)
    if (q('[data-gpc-vp-btn]')?.getAttribute('aria-pressed') === 'true') studies.push(T.vp)
    const range = !perLab && dates[0] && dates[1] ? fmtD(dates[0]) + ' → ' + fmtD(dates[1]) : ''
    const chgColor = /^[-−]/.test(chg) ? DOWN : UP
    return { ...base, subject: tk, name: tickerName(),
      tag: [perLab ? T.period + ' ' + perLab : range, tfLab].filter(Boolean).join(' · '),
      line2: date,
      metrics: [
        { value: price, color: AMBER },
        { value: [chg, pct].filter(Boolean).join('  '), color: chgColor },
        { label: T.open, value: ohlc.o }, { label: T.high, value: ohlc.h }, { label: T.low, value: ohlc.l }, { label: T.close, value: ohlc.c },
        ...(ohlc.v && ohlc.v !== '—' ? [{ label: T.vol, value: ohlc.v }] : []),
        ...(studies.length ? [{ value: studies.join(' · '), color: MUTED }] : []),
      ] }
  }
  if (code === 'RRG') {
    const hdr = q('main > div > div')
    const htxt = txt(hdr)
    const wk = htxt.match(/(?:Week of|Semana de)\s*([^·]+?)\s*·\s*(?:tail|rastro)\s*(\d+)\s*(?:wk|sem)/i)
    const bench = txt(q('[data-testid="rrg-bench"]')).replace(/[▾▼]/g, '').trim()
    const on = qa('main button[aria-pressed="true"]').map(b => txt(b))
    const mktBtn = on.filter(s => /^(BR|EUA|US)$/.test(s))[0] || ''
    const uni = on.filter(s => /^(Setores|Sectors|Ações|Stocks)$/.test(s))[0] || ''
    const ema = on.find(s => /^(EMA|SMA)$/.test(s)) || ''
    const iv = inputValues()
    const rs = iv.find(x => /^RS/.test(x.label))?.value || ''
    const mom = iv.find(x => /^Mom/.test(x.label))?.value || ''
    const tailBtn = on.find(s => /^\d+[SW]$/.test(s)) || (wk ? wk[2] + (pt ? 'S' : 'W') : '')
    const mkt = mktBtn === 'BR' ? (pt ? 'Brasil' : 'Brazil') : mktBtn ? (pt ? 'EUA' : 'US') : ''
    const tbl = qa('main table')[0]
    let table: Table | null = null
    if (tbl) {
      const rows: Cell[][] = Array.from(tbl.querySelectorAll('tbody tr')).map(tr => {
        const td = Array.from(tr.querySelectorAll('td')) as HTMLElement[]
        const sw = td[0]?.querySelector('span') as HTMLElement | null
        const bc = sw ? rgbOf(getComputedStyle(sw).borderTopColor) : null
        const c = bc ? hex(bc) : WHITE
        const label = (td[1]?.childNodes[0]?.textContent || txt(td[1])).trim()
        return [{ t: label, c, align: 'l' as const }, { t: txt(td[2]), c: TEXT, align: 'r' as const }, { t: txt(td[3]), c: TEXT, align: 'r' as const }, { t: txt(td[4]), c: colorOf(td[4]), align: 'r' as const }]
      }).filter(r => r[0].t)
      if (rows.length) table = { title: T.assets + (bench ? ' · ' + T.vs + ' ' + bench : ''), cols: rows.length > 8 ? 3 : 2, rows, colSizes: [2.2, 1, 1, 1] }
    }
    return { ...base, subject: '', name: '',
      tag: [mkt, uni].filter(Boolean).join(' · '),
      line2: [bench && T.vs + ' ' + bench, wk ? T.weekOf + ' ' + wk[1].trim() : ''].filter(Boolean).join('  ·  '),
      metrics: [
        ...(tailBtn ? [{ label: pt ? 'Rastro' : 'Tail', value: tailBtn, color: AMBER }] : []),
        ...(ema || rs ? [{ label: 'RS', value: [ema, rs].filter(Boolean).join(' ') }] : []),
        ...(mom ? [{ label: pt ? 'Mom. (janela)' : 'Mom. lb', value: mom }] : []),
        { value: pt ? 'semanal (sexta)' : 'weekly (Friday)', color: MUTED },
      ], table }
  }
  if (code === 'HMOV') {
    const fit = q('[data-fit-scale] > div')
    const line = txt(fit?.children[0])
    const idx = line.split(' · ')[0] || ''
    const rest = line.split(' · ').slice(1).join(' · ')
    const idxBtn = groups[0] ? pressedText(groups[0]) : ''
    const perLab = pressedText(q('[data-mov-period]') || document)
    const stats = q('[data-mov-stats]')
    const metrics: Metric[] = stats ? Array.from(stats.children).map(d => { const k = d.children[0], v = d.children[1]; return { label: txt(k), value: txt(v), color: colorOf(v) } }) : []
    return { ...base, subject: idxBtn || '', name: idx, tag: perLab ? T.period + ' ' + perLab : '', line2: rest, metrics }
  }
  if (code === 'MACD') {
    const iv = inputValues()
    const v = (i: number, d: string) => iv[i]?.value || d
    const head = q('main [data-fit-scale] > div > div')
    const hs = head ? Array.from(head.children).map(s => txt(s)) : []
    const date = hs[0] || asOf()
    const last = txt(head?.querySelector('b'))
    const pick = (re: RegExp) => hs.find(s => re.test(s)) || ''
    const histEl = head ? (Array.from(head.children) as HTMLElement[]).find(s => /^Hist/.test(txt(s))) : null
    const tb = readTable(sidePanel())
    const table: Table | null = tb && tb.rows.length ? {
      title: T.crosses, cols: 2,
      rows: tb.rows.map(r => [{ t: r[0].t, c: TEXT }, { t: r[1].t.replace(/▲\s*\S+/, '▲ ' + T.buy).replace(/▼\s*\S+/, '▼ ' + T.sell), c: r[1].c, align: 'r' as const }]),
    } : null
    const p = per()
    return { ...base, subject: tk, name: tickerName(), tag: [p && T.period + ' ' + p, v(0, '12') + ', ' + v(1, '26') + ', ' + v(2, '9')].filter(Boolean).join(' · '),
      line2: [date, last && T.last + ' ' + last].filter(Boolean).join('  ·  '),
      metrics: [{ value: pick(/^MACD/), color: WHITE }, { value: pick(/^Signal/), color: AMBER }, { value: pick(/^Hist/), color: colorOf(histEl) }].filter(m => m.value),
      table }
  }
  if (code === 'RSI') {
    const iv = inputValues()
    const n = iv[0]?.value || '14', ob = iv[1]?.value || '70', os = iv[2]?.value || '30'
    const panel = sidePanel()
    const kvs = panel ? qa('.grid > div', panel).map(d => ({ k: txt(d.children[0]), v: txt(d.children[1]), c: colorOf(d.children[1]) })) : []
    const date = kvs[0]?.v || asOf()
    const lab = (k: string) => k.replace(/^(Date|Data)$/, T.date).replace(/^Current RSI/, pt ? 'IFR atual' : 'Current RSI')
      .replace(/^(Maximum|Máximo)$/, pt ? 'Máximo' : 'Maximum').replace(/^(Minimum|Mínimo)$/, pt ? 'Mínimo' : 'Minimum')
      .replace(/^(Average|Média)$/, pt ? 'Média' : 'Average').replace(/^% (days|dias)/, pt ? '% dias' : '% days')
    const table: Table | null = kvs.length ? { title: T.stats + ' · RSI ' + n, cols: 2, rows: kvs.map(r => [{ t: lab(r.k), c: MUTED }, { t: r.v, c: r.c, align: 'r' as const }]) } : null
    const cur = kvs[1]
    const p = per()
    return { ...base, subject: tk, name: tickerName(), tag: [p && T.period + ' ' + p, 'RSI ' + n].filter(Boolean).join(' · '),
      line2: date,
      metrics: [...(cur ? [{ label: 'RSI ' + n, value: cur.v, color: cur.c }] : []), { label: T.overbought, value: ob }, { label: T.oversold, value: os }],
      table }
  }
  if (code === 'SEAG') {
    const yrs = groups[0] ? pressedText(groups[0]) : ''
    const g1 = groups[1]
    const mode = g1 ? activeBtn(qa('button', g1)) : null
    const modeLab = mode && g1 ? (qa('button', g1).indexOf(mode) === 1 ? T.modeHla : T.modeLines) : ''
    const tb = readTable(sidePanel())
    const table: Table | null = tb && tb.rows.length ? {
      title: T.byYear, cols: 2,
      rows: tb.rows.map(r => r.map((x, i) => ({ t: x.t, c: i === 0 ? AMBER : x.c, align: i === 0 ? 'l' as const : 'r' as const }))),
      colSizes: [1, 1.3, 1.2, 1.2],
    } : null
    const cur = tb?.rows[0]
    return { ...base, subject: tk, name: tickerName(), tag: [yrs && yrs + ' ' + (pt ? 'anos' : 'years'), modeLab].filter(Boolean).join(' · '),
      line2: asOf(),
      metrics: cur ? [{ label: cur[0].t, value: cur[1].t, color: cur[1].c }, { label: T.max, value: cur[2].t }, { label: T.min, value: cur[3].t }] : [],
      legend: legendFrom('[data-xy-legend]').map(l => pt ? { ...l, t: l.t.replace(/^Average/, 'Média').replace(/\(current\)$/, '(atual)').replace(/^Max\/min range/, 'Faixa máx/mín') } : l), table }
  }
  // SEAH
  const tabs = qa('[data-fn-tab]')
  const ti = Math.max(0, tabs.findIndex(b => b.getAttribute('aria-pressed') === 'true'))
  const tabLab = [T.monthlyTab, T.weeklyTab, T.dowTab][ti] || ''
  const mtd = pressedText(controls() || document)
  return { ...base, subject: tk, name: tickerName(), tag: [tabLab, mtd].filter(Boolean).join(' · '), line2: asOf() }
}

// ---------------------------------------------------------------- captura
const nextFrames = (n = 2) => new Promise<void>(r => { const step = (k: number) => k <= 0 ? r() : requestAnimationFrame(() => step(k - 1)); step(n) })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

class StyleBag {
  private saved = new Map<HTMLElement, string | null>()
  save(el: HTMLElement | null | undefined) { if (el && !this.saved.has(el)) this.saved.set(el, el.getAttribute('style')) }
  set(el: HTMLElement | null | undefined, props: Record<string, string>) { if (!el) return; this.save(el); for (const [k, v] of Object.entries(props)) el.style.setProperty(k, v, 'important') }
  restore() { this.saved.forEach((st, el) => { if (st == null) el.removeAttribute('style'); else el.setAttribute('style', st) })
    this.saved.clear() }
}

async function toShot(el: HTMLElement, scale: number, bg: string, extra?: { width?: number; height?: number }): Promise<Shot> {
  const { domToBlob } = await import('modern-screenshot')
  const blob = await domToBlob(el, { scale, backgroundColor: bg, ...(extra || {}), filter: (n: Node) => !(n instanceof Element && (n.hasAttribute('data-capture-hide') || n.id === 'qt-share')) })
  if (!blob) throw new Error('empty capture')
  const img = new Image()
  img.src = URL.createObjectURL(blob)
  await img.decode()
  return { img, w: img.naturalWidth, h: img.naturalHeight, px: scale }
}

/** painel lateral em PT: alguns rótulos da tela ainda estão em inglês; no cartão usamos o texto curado */
function translateSidePanel(panel: HTMLElement, code: Code, bag: StyleBag, pt: boolean) {
  if (!pt) return
  const T = TXT.pt
  const map: [RegExp, string][] = [
    [/^Recent crossovers$/, T.crosses], [/^Period statistics$/, T.stats], [/^Return by year$/, T.byYear],
    [/^Date$/, T.date], [/^Signal$/, T.signal], [/^Year$/, T.year], [/^Year ret\.$/, T.yearRet], [/^Max$/, T.max], [/^Min$/, T.min],
    [/^Maximum$/, 'Máximo'], [/^Minimum$/, 'Mínimo'], [/^Average$/, 'Média'], [/^Current RSI/, 'IFR atual'], [/^% days/, '% dias'],
    [/^▲ buy$/, '▲ ' + T.buy], [/^▼ sell$/, '▼ ' + T.sell],
  ]
  const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  for (const n of nodes) {
    const t0 = (n.nodeValue || '').trim()
    if (!t0) continue
    for (const [re, rep] of map) if (re.test(t0)) { const par = n.parentElement; if (par) bag.save(par); n.nodeValue = (n.nodeValue || '').replace(t0, t0.replace(re, rep)); textRestores.push([n, t0]); break }
  }
  void code
}
const textRestores: [Text, string][] = []

type Captured = { chart: Shot; side: Shot | null; release: () => void }

/** espera o layout/FitArea estabilizar (escala e tamanho do quadro) */
async function settle(fit: HTMLElement | null) {
  let prev = ''
  for (let k = 0; k < 14; k++) {
    await nextFrames(2)
    await sleep(90)
    const r = fit ? fit.getBoundingClientRect() : null
    const cur = (fit?.getAttribute('data-fit-scale') || '') + '|' + (r ? Math.round(r.width) + 'x' + Math.round(r.height) : '') + '|' + qa('canvas').map(c => Math.round(c.getBoundingClientRect().height)).join(',')
    if (k >= 3 && cur === prev) return
    prev = cur
  }
}

/** recorta margens uniformes (cor do canto superior esquerdo) em volta do conteúdo, mantendo um respiro */
async function cropShot(s: Shot, padCss = 10): Promise<Shot> {
  try {
    const cv = document.createElement('canvas'); cv.width = s.w; cv.height = s.h
    const c = cv.getContext('2d', { willReadFrequently: true })!
    c.drawImage(s.img, 0, 0)
    const d = c.getImageData(0, 0, s.w, s.h).data
    const bg = [d[0], d[1], d[2]]
    const diff = (i: number) => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 24
    let top = -1, bot = -1, left = s.w, right = -1
    for (let y = 0; y < s.h; y++) {
      let row = false
      for (let x = 0; x < s.w; x += 2) { if (diff((y * s.w + x) * 4)) { row = true; if (x < left) left = x; if (x > right) right = x } }
      if (row) { if (top < 0) top = y; bot = y }
    }
    if (top < 0 || right < 0) return s
    const pad = Math.round(padCss * s.px)
    const x0 = Math.max(0, left - pad), y0 = Math.max(0, top - pad)
    const x1 = Math.min(s.w, right + pad + 1), y1 = Math.min(s.h, bot + pad + 1)
    if (x1 - x0 >= s.w - 2 && y1 - y0 >= s.h - 2) return s
    const out = document.createElement('canvas'); out.width = x1 - x0; out.height = y1 - y0
    const oc = out.getContext('2d')!
    oc.fillStyle = 'rgb(' + bg.join(',') + ')'; oc.fillRect(0, 0, out.width, out.height)
    oc.drawImage(s.img, x0, y0, out.width, out.height, 0, 0, out.width, out.height)
    const blob = await new Promise<Blob | null>(r => out.toBlob(r, 'image/png'))
    if (!blob) return s
    const img = new Image(); img.src = URL.createObjectURL(blob); await img.decode()
    URL.revokeObjectURL(s.img.src)
    return { img, w: img.naturalWidth, h: img.naturalHeight, px: s.px }
  } catch { return s }
}

/** captura o painel lateral recortado no conteúdo (sem a área vazia embaixo) */
async function captureSidePanel(panel: HTMLElement, bag: StyleBag): Promise<Shot | null> {
  const pr = panel.getBoundingClientRect()
  let bottom = pr.top
  Array.from(panel.children).forEach(ch => { const r = (ch as HTMLElement).getBoundingClientRect(); if (r.height > 0) bottom = Math.max(bottom, r.bottom) })
  const h = Math.ceil(bottom - pr.top + 1)
  if (!(h > 20) || !(pr.width > 20)) return null
  bag.set(panel, { 'align-self': 'start', height: h + 'px', 'max-height': 'none', overflow: 'hidden' })
  await nextFrames(2)
  return await toShot(panel, 3, '#0d0d0d', { height: h })
}

/** redesenha a função num quadro W×H (px CSS), atrás de uma cobertura opaca, e captura gráfico e painel lateral */
async function capture(code: Code, W: number, H: number): Promise<Captured> {
  const bag = new StyleBag()
  const cover = document.createElement('div')
  cover.setAttribute('data-capture-hide', '')
  cover.style.cssText = 'position:fixed;inset:0;z-index:85;background:#0b0c10'
  const release = () => {
    bag.restore(); cover.remove()
    while (textRestores.length) { const [n, v] = textRestores.pop()!; const cur = n.nodeValue || ''; n.nodeValue = cur.replace(cur.trim(), v) }
  }
  try {
    const fit = q('[data-fit-scale]')
    if (fit) {
      const inner = fit.firstElementChild as HTMLElement
      bag.set(fit, { position: 'fixed', left: '0px', top: '0px', 'z-index': '80', width: W + 'px', height: H + 'px', 'max-height': 'none', overflow: 'hidden', background: BG })
      bag.set(inner, { width: W + 'px' })
      document.body.appendChild(cover)
    }
    let chartEl: HTMLElement | null = null
    let sideEl: HTMLElement | null = null
    let chartBg = PANEL

    if (code === 'GPC') {
      const box = q('[data-qt-chart]')?.parentElement as HTMLElement | null
      if (!box) throw new Error('chart not found')
      bag.set(box, { position: 'fixed', left: '0px', top: '0px', 'z-index': '80', width: W + 'px', height: H + 'px' })
      document.body.appendChild(cover)
      const legBtn = qa('button', box).find(b => /^(Legenda|Legend)/.test(txt(b)))
      const leg = legBtn?.nextElementSibling as HTMLElement | null
      if (legBtn && leg && getComputedStyle(leg).display === 'none') { bag.set(leg, { display: 'block' }); bag.set(legBtn, { display: 'none' }) }
      chartEl = box; chartBg = '#000000'
    } else if (code === 'RRG') {
      const svg = q('main svg.block.select-none')
      const box = svg?.parentElement as HTMLElement | null
      const row = box?.parentElement as HTMLElement | null
      if (!svg || !box || !row) throw new Error('chart not found')
      bag.set(row, { position: 'fixed', left: '0px', top: '0px', 'z-index': '80', width: W + 'px', height: H + 'px', background: '#000000', display: 'flex', 'flex-direction': 'row' })
      bag.set(box, { height: H + 'px', flex: '1 1 0%', width: 'auto', 'min-width': '0' })
      document.body.appendChild(cover)
      chartEl = svg; chartBg = '#000000'
      const side = box.nextElementSibling as HTMLElement | null
      if (side) bag.set(side, { display: 'none' })
      sideEl = side
    } else if (code === 'DIDI') {
      chartEl = q('[data-didi-chart]')
    } else if (code === 'HMOV' || code === 'SEAH') {
      chartEl = (fit?.firstElementChild as HTMLElement | null) || null
      if (code === 'SEAH') {
        const sc = q('[data-seah-scroll]')
        if (sc && fit) {
          const table = sc.querySelector('table') as HTMLElement | null
          const need = Math.ceil(table?.getBoundingClientRect().width || sc.scrollWidth) + 24
          if (need > W) { bag.set(fit, { width: need + 'px' }); bag.set(fit.firstElementChild as HTMLElement, { width: need + 'px' }) }
          bag.set(sc, { overflow: 'visible' })
          bag.set(q('[data-seah-fade]'), { display: 'none' })
          bag.set(q('[data-seah-hint]'), { display: 'none' })
        }
      }
    } else {
      chartEl = q('main [data-qt-chart]') || q('main .fn-grid > div:first-child')
      sideEl = sidePanel()
    }
    if (!chartEl) throw new Error('chart not found')

    // painel lateral: capturado antes de esconder (RRG: a tabela de ativos é redesenhada no cartão)
    let side: Shot | null = null
    if (sideEl && code !== 'RRG') {
      await settle(fit)
      translateSidePanel(sideEl, code, bag, lang() === 'pt')
      side = await captureSidePanel(sideEl, bag)
    }
    const grid = chartEl.closest('.fn-grid') as HTMLElement | null
    if (grid && sideEl && code !== 'RRG') {
      bag.set(grid, { 'grid-template-columns': 'minmax(0,1fr)' })
      Array.from(grid.children).forEach(ch => { if (ch !== chartEl && !ch.contains(chartEl)) bag.set(ch as HTMLElement, { display: 'none' }) })
    }
    await settle(fit)
    let shot = await toShot(chartEl, code === 'SEAH' ? 3 : 2, code === 'HMOV' ? BG : chartBg)
    if (code === 'SEAH' || code === 'HMOV') shot = await cropShot(shot, code === 'SEAH' ? 6 : 8)
    if (side) side = await cropShot(side, 0)
    return { chart: shot, side, release }
  } catch (e) {
    release()
    throw e
  }
}

// ---------------------------------------------------------------- desenho
function fitText(ctx: CanvasRenderingContext2D, s: string, maxW: number) {
  if (ctx.measureText(s).width <= maxW) return s
  let t = s
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t + '…'
}

function drawShot(ctx: CanvasRenderingContext2D, s: Shot, r: { x: number; y: number; w: number; h: number }) {
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(s.img, r.x, r.y, r.w, r.h)
  ctx.strokeStyle = LINE; ctx.lineWidth = 1; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1)
}

function drawTable(ctx: CanvasRenderingContext2D, tb: Table, box: { x: number; y: number; w: number; h: number }, font: (sz: number, bold?: boolean) => void) {
  ctx.fillStyle = PANEL; ctx.fillRect(box.x, box.y, box.w, box.h)
  ctx.strokeStyle = LINE; ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1)
  const pad = 20
  const titleH = 46
  font(26, true); ctx.fillStyle = AMBER; ctx.textAlign = 'left'; ctx.fillText(tb.title, box.x + pad, box.y + 12)
  const ncol = tb.cols
  const per = Math.ceil(tb.rows.length / ncol)
  const groups: Cell[][][] = []
  for (let c = 0; c < ncol; c++) groups.push(tb.rows.slice(c * per, (c + 1) * per))
  const gw = (box.w - 2 * pad) / ncol
  const avail = box.h - titleH - 12
  const rh = Math.min(40, Math.floor(avail / Math.max(1, per)))
  const rsz = Math.max(15, Math.min(25, rh - 11))
  groups.forEach((g, c) => {
    const x0 = box.x + pad + c * gw
    g.forEach((row, k) => {
      const yy = box.y + titleH + k * rh + (rh - rsz) / 2
      const sizes = tb.colSizes || row.map(() => 1)
      const tot = sizes.reduce((a, b) => a + b, 0)
      let cx = x0
      row.forEach((cell, i) => {
        const cw = (gw - 28) * (sizes[i] ?? 1) / tot
        font(rsz, i === 0)
        ctx.fillStyle = cell.c
        const al = cell.align || (i === 0 ? 'l' : 'r')
        if (al === 'l') { ctx.textAlign = 'left'; ctx.fillText(fitText(ctx, cell.t, cw - 6), cx, yy) }
        else { ctx.textAlign = 'right'; ctx.fillText(fitText(ctx, cell.t, cw - 6), cx + cw, yy) }
        cx += cw
      })
    })
  })
  ctx.textAlign = 'left'
}

/**
 * O clique no botão de formato cai sobre o gráfico (o menu fica por cima dele): o lightweight-charts
 * passa a mostrar a barra sob o cursor nas legendas e na barra de cotação. Avisa a saída do cursor
 * antes de ler os valores, para o cartão mostrar sempre a última barra.
 */
async function clearCrosshair() {
  const els = qa('main [data-qt-chart], main [data-didi-chart], main .tv-lightweight-charts, main .tv-lightweight-charts canvas, main svg')
  for (const el of els) {
    try {
      el.dispatchEvent(new MouseEvent('mouseleave'))
      el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointerleave'))
      el.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }))
    } catch { /* PointerEvent indisponível */ }
  }
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(null))))
  await new Promise(r => setTimeout(r, 60))
}

/** monta a imagem final (2x) */
export async function buildChartShareImage(fmt: ShareFormat): Promise<Blob> {
  const code = chartShareRoute()
  if (!code) throw new Error('no chart share route')
  const F = SHARE_FORMATS.find(f => f.id === fmt) || SHARE_FORMATS[0]
  const pt = lang() === 'pt'
  const T: T = pt ? TXT.pt : TXT.en
  await clearCrosshair()
  const info = readInfo(code)
  try { await (document as any).fonts?.ready } catch { /* sem Font Loading API */ }
  const wide = fmt === '16x9'
  const st = stageSize(code, fmt)
  const cap = await capture(code, st.w, st.h)
  try {
    const W = F.w, H = F.h, S = SHARE_SCALE
    const cv = document.createElement('canvas')
    cv.width = W * S; cv.height = H * S
    const ctx = cv.getContext('2d')!
    ctx.scale(S, S)
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H)
    ctx.textBaseline = 'top'
    const font = (sz: number, bold = false) => { ctx.font = (bold ? '700 ' : '400 ') + sz + 'px ' + FONT }
    const text = (s: string, x: number, y: number, sz: number, color: string, bold = false, align: CanvasTextAlign = 'left') => {
      font(sz, bold); ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(s, x, y)
    }
    const P = wide ? 48 : 44

    text('TERMINAL QUANT', P, wide ? 26 : 30, 26, AMBER, true)
    {
      font(26, true); const brandW = ctx.measureText('TERMINAL QUANT').width
      const room = W - 2 * P - brandW - 40
      let lab = T.fn[code] + ' · ' + code
      if (code === 'HMOV' && pt) lab = 'Contribuição por ação · HMOV'
      font(26); if (ctx.measureText(lab).width > room) lab = code === 'HMOV' ? (pt ? 'Contribuição no índice · HMOV' : 'Index movers · HMOV') : lab
      text(lab, W - P, wide ? 26 : 30, 26, MUTED, false, 'right')
    }
    const ruleY = wide ? 66 : 74
    ctx.fillStyle = AMBER; ctx.fillRect(P, ruleY, W - 2 * P, 2)

    const metricsW = (sz: number) => { let w = 0; for (const m of info.metrics) { if (m.label) { font(sz); w += ctx.measureText(m.label + ' ').width } font(sz, true); w += ctx.measureText(m.value).width + 30 } return Math.max(0, w - 30) }
    const drawMetrics = (x: number, y: number, maxW: number, alignRight: boolean, base = 27) => {
      let sz = base
      while (sz > 15 && metricsW(sz) > maxW) sz -= 1
      let cx = alignRight ? x - metricsW(sz) : x
      for (const m of info.metrics) {
        if (m.label) { text(m.label + ' ', cx, y + (base - sz) / 2, sz, MUTED); font(sz); cx += ctx.measureText(m.label + ' ').width }
        text(m.value, cx, y + (base - sz) / 2, sz, m.color || TEXT, true); font(sz, true); cx += ctx.measureText(m.value).width + 30
      }
      ctx.textAlign = 'left'
    }
    // nome do ativo: reduz a fonte antes de cortar com reticências
    const drawName = (x: number, y: number, avail: number, base: number) => {
      let nsz = base; font(nsz)
      while (nsz > 18 && ctx.measureText(info.name).width > avail) { nsz -= 1; font(nsz) }
      text(fitText(ctx, info.name, avail), x, y + (base - nsz) / 2, nsz, TEXT)
    }

    // etiqueta do período: maior tamanho (até `base`, mínimo `min`) que cabe em `avail`; null se não couber
    const tagFit = (avail: number, base: number, min: number) => { for (let z = base; z >= min; z -= 1) { font(z, true); if (ctx.measureText(info.tag).width <= avail) return z } return null }
    let legendY: number, bodyTop: number
    const subject = info.subject ? shortTk(info.subject) : ''
    if (wide) {
      if (code === 'RRG') {
        text('RRG', P, 80, 56, WHITE, true)
        font(56, true); const wr = ctx.measureText('RRG').width
        text(T.fn.RRG, P + wr + 22, 104, 28, TEXT)
        text(info.line2, P, 150, 28, TEXT)
        font(28); const l2 = ctx.measureText(info.line2).width
        if (info.metrics.length) drawMetrics(W - P, 150, W - 2 * P - l2 - 40, true)
      } else {
        const big = code === 'HMOV' ? (info.name || subject) : subject
        const bsz = code === 'HMOV' ? 50 : 56
        text(big, P, 80, bsz, WHITE, true)
        font(bsz, true); const wtk = ctx.measureText(big).width
        font(26); const l2w = ctx.measureText(info.line2).width
        if (code !== 'HMOV') drawName(P + wtk + 22, 104, W - P - l2w - 30 - (P + wtk + 22), 28)
        else if (subject) text(subject, P + wtk + 22, 104, 28, TEXT)
        text(info.line2, W - P, 122, 26, TEXT, false, 'right')
        if (info.metrics.length) drawMetrics(P, 150, W - 2 * P, false, code === 'HMOV' ? 24 : 27)
      }
      text(info.tag, W - P, 84, 30, AMBER, true, 'right')
      legendY = 194
      bodyTop = legendY + (info.legend.length ? 36 : 0)
    } else {
      // retrato (4:5, 1:1): linha 1 = ativo + nome (etiqueta do período à direita); linha 2 = data/último;
      // linha 3 = métricas (em duas linhas se não couberem). Se a etiqueta não couber ao lado do ativo, vai para a linha 2 à direita.
      font(30, true); const tagW = ctx.measureText(info.tag).width
      let tagOnTop = true
      if (code === 'RRG') {
        text('RRG', P, 92, 66, WHITE, true)
        font(66, true); const wr = ctx.measureText('RRG').width
        const tzR = info.tag ? tagFit(W - P - (P + wr + 22 + ctx.measureText(T.fn.RRG).width + 30), 30, 22) : null
        tagOnTop = !info.tag || tzR !== null
        if (tagOnTop && info.tag && tzR) text(info.tag, W - P, 96 + (30 - tzR) / 2, tzR, AMBER, true, 'right')
        font(30); text(fitText(ctx, T.fn.RRG, W - P - (tagOnTop && info.tag ? tagW + 30 : 0) - (P + wr + 22)), P + wr + 22, 126, 30, TEXT)
      } else {
        const big = code === 'HMOV' ? (info.name || subject) : subject
        const bsz = code === 'HMOV' ? 58 : 66
        text(big, P, 92, bsz, WHITE, true)
        font(bsz, true); const wtk = ctx.measureText(big).width
        font(30); const nameW = code !== 'HMOV' ? ctx.measureText(info.name).width : ctx.measureText(subject).width
        const tz = info.tag ? tagFit(W - P - (P + wtk + 22 + nameW + 30), 30, 22) : null
        tagOnTop = !info.tag || tz !== null
        if (tagOnTop && info.tag && tz) text(info.tag, W - P, 96 + (30 - tz) / 2, tz, AMBER, true, 'right')
        const rightRoom = tagOnTop && info.tag ? tagW + 30 : 0
        if (code !== 'HMOV') drawName(P + wtk + 22, 126, W - P - rightRoom - (P + wtk + 22), 30)
        else if (subject) text(subject, P + wtk + 22, 122, 30, TEXT)
      }
      text(info.line2, P, 180, 28, TEXT)
      font(28); const l2w = ctx.measureText(info.line2).width
      if (!tagOnTop && info.tag) {
        let tsz = 30; font(tsz, true)
        while (tsz > 16 && ctx.measureText(info.tag).width > W - 2 * P - l2w - 40) tsz -= 1
        text(fitText(ctx, info.tag, W - 2 * P - l2w - 40), W - P, 180 + (30 - tsz) / 2, tsz, AMBER, true, 'right')
      }
      if (info.metrics.length) {
        const base = code === 'HMOV' ? 23 : 27
        const avail = W - 2 * P
        let sz = base
        while (sz > 17 && metricsW(sz) > avail) sz -= 1
        if (metricsW(sz) <= avail) {
          drawMetrics(P, 226, avail, false, base)
          legendY = 272
        } else {
          // duas linhas equilibradas
          const itemW = (m: Metric, z: number) => { let w = 0; if (m.label) { font(z); w += ctx.measureText(m.label + ' ').width } font(z, true); w += ctx.measureText(m.value).width; return w }
          let z = base
          const linesAt = (zz: number) => {
            const lines: Metric[][] = [[]]
            let w = 0
            for (const m of info.metrics) {
              const iw = itemW(m, zz)
              if (lines[lines.length - 1].length && w + 30 + iw > avail) { lines.push([]); w = 0 }
              w += (lines[lines.length - 1].length ? 30 : 0) + iw
              lines[lines.length - 1].push(m)
            }
            return lines
          }
          while (z > 15 && linesAt(z).length > 2) z -= 1
          const lines = linesAt(z).slice(0, 2)
          lines.forEach((ln, k) => {
            let cx = P
            for (const m of ln) {
              if (m.label) { text(m.label + ' ', cx, 226 + k * 36, z, MUTED); font(z); cx += ctx.measureText(m.label + ' ').width }
              text(m.value, cx, 226 + k * 36, z, m.color || TEXT, true); font(z, true); cx += ctx.measureText(m.value).width + 30
            }
          })
          legendY = 272 + 36
        }
      } else {
        legendY = 232
      }
      bodyTop = legendY + (info.legend.length ? 38 : 0)
    }
    if (info.legend.length) {
      let lsz = 24
      const legW = (sz: number) => { font(sz); return info.legend.reduce((a, l) => a + 23 + ctx.measureText(l.t).width + 28, 0) }
      while (lsz > 15 && legW(lsz) - 28 > W - 2 * P) lsz -= 1
      let x = P
      for (const l of info.legend) {
        font(lsz); const w = 23 + ctx.measureText(l.t).width
        if (x + w > W - P) break
        ctx.fillStyle = l.c; ctx.fillRect(x, legendY + 7, 15, 15)
        text(l.t, x + 23, legendY + (24 - lsz) / 2, lsz, TEXT)
        x += w + 28
      }
    }

    const footH = wide ? 56 : 64
    const fy = H - footH
    const table = fmt === '4x5' && !!info.table && info.table.rows.length > 0
    const bottomH = table ? (info.table!.rows.length > 8 ? 300 : 250) : 0
    const cb = fy - 20 - bottomH
    const area = { x: P, y: bodyTop, w: W - 2 * P, h: cb - bodyTop }
    const sideShot = cap.side
    // no 4:5 o painel lateral vai para a tabela redesenhada embaixo quando existe; senão, a imagem do painel
    const useSide = sideShot && !(table && info.table)
    const pl = placeChart(fmt, area, { w: cap.chart.w, h: cap.chart.h }, useSide ? { w: sideShot!.w, h: sideShot!.h } : null)
    drawShot(ctx, cap.chart, pl.chart)
    if (useSide && pl.side) drawShot(ctx, sideShot!, pl.side)

    if (table) drawTable(ctx, info.table!, { x: P, y: cb + 14, w: W - 2 * P, h: fy - 16 - (cb + 14) }, font)

    ctx.fillStyle = LINE; ctx.fillRect(P, fy, W - 2 * P, 1)
    font(21); const noteW = ctx.measureText(T.note).width
    let usz = wide ? 22 : 23
    while (usz > 15) { font(usz); if (ctx.measureText(info.url).width <= W - 2 * P - noteW - 30) break; usz -= 1 }
    font(usz); text(fitText(ctx, info.url, W - 2 * P - noteW - 30), P, fy + 18, usz, AMBER)
    text(T.note, W - P, fy + 19, 21, MUTED, false, 'right')

    return await new Promise<Blob>((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('toBlob')), 'image/png'))
  } finally {
    cap.release()
    URL.revokeObjectURL(cap.chart.img.src)
    if (cap.side) URL.revokeObjectURL(cap.side.img.src)
    await nextFrames(3)
    await sleep(200)
  }
}

export function chartShareFileName(fmt: ShareFormat) {
  const code = chartShareRoute() || ''
  const parts = pathParts()
  let subject = parts[1] || ''
  if (code === 'HMOV') { const g = buttonGroups(controls()); subject = g[0] ? pressedText(g[0]) : '' }
  if (code === 'RRG') subject = ''
  return shareFileNameFor(code, subject, fmt, new Date())
}
