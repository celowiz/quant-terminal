// EWAVE: "Imagem para compartilhar" — exportação dedicada em proporção de celular (4:5, 1:1, 16:9).
// O gráfico é redesenhado fora da tela, mais alto (~1,4:1) e sem o painel lateral; a imagem recebe cabeçalho
// (ticker, nome, atalho/período, data, último preço, onda atual, pontuação), legenda e rodapé (URL exata da página).
// Tudo no navegador, sem serviço externo.
import { lang } from './settings'

export type ShareFormat = '4x5' | '1x1' | '16x9'
export const SHARE_FORMATS: { id: ShareFormat; w: number; h: number; label: string }[] = [
  { id: '4x5', w: 1080, h: 1350, label: '4:5' },
  { id: '1x1', w: 1080, h: 1080, label: '1:1' },
  { id: '16x9', w: 1920, h: 1080, label: '16:9' },
]
const SCALE = 2

const TXT = {
  en: { fn: 'Elliott Wave · EWAVE', preset: 'Preset', period: 'Period', window: 'Window', last: 'Last', score: 'Score', count: 'Current count', note: 'Educational use, not a recommendation' },
  pt: { fn: 'Ondas de Elliott · EWAVE', preset: 'Atalho', period: 'Período', window: 'Janela', last: 'Último', score: 'Pontuação', count: 'Contagem atual', note: 'Uso educacional, não é recomendação' },
}

const BG = '#0b0c10', PANEL = '#101010', AMBER = '#FFA028', TEXT = '#e2e8f0', MUTED = '#9a9a9a', LINE = '#303030', WHITE = '#ffffff'
const FONT = "'IBM Plex Mono','Roboto Mono','SFMono-Regular',Menlo,Consolas,'DejaVu Sans Mono',ui-monospace,monospace"

export const isEwaveRoute = () => typeof window !== 'undefined' && /\/ewave\/[^/]+\/?$/.test(window.location.pathname)

type Info = {
  ticker: string; name: string; date: string; last: string; state: string; score: string; analyzed: string
  tag: string; legend: { t: string; c: string }[]; rows: { lab: string; c: string; d: string; p: string }[]
  next: string; url: string
}

const txt = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()

function readInfo(): Info {
  const pt = lang() === 'pt'
  const T = pt ? TXT.pt : TXT.en
  const parts = window.location.pathname.split('/').filter(Boolean)
  const ticker = decodeURIComponent(parts[parts.length - 1] || '').toUpperCase()
  const head = document.querySelector('[data-ew-head]')
  const spans = head ? Array.from(head.children) : []
  const date = txt(spans[0])
  const last = txt(spans[1]?.querySelector('b'))
  const state = txt(document.querySelector('[data-ew-state]'))
  const score = txt(document.querySelector('[data-ew-score]'))
  // "Analisado: … · diário" sem os sufixos de modo
  const analyzed = txt(document.querySelector('[data-ew-window]'))
  const name = (document.querySelector('.ticker-name-label') as HTMLElement | null)?.title?.trim() || ''
  const presetBtn = document.querySelector('[data-ew-preset][aria-pressed="true"]')
  const q = new URLSearchParams(window.location.search)
  let tag: string
  if (presetBtn) tag = T.preset + ' ' + txt(presetBtn)
  else if (q.has('w')) tag = T.window + ' ' + (q.get('w') || '').replace('..', ' → ')
  else {
    const bars = txt(document.querySelector('[data-ew-window]')).split('·')[1]?.trim() || ''
    const per = (q.get('p') || '').toUpperCase()
    const perLab = per ? per.replace(/^(\d+)A$/, pt ? '$1A' : '$1Y').replace(/^(\d+)S$/, pt ? '$1S' : '$1W').replace('MAX', pt ? 'Máx' : 'Max') : ''
    tag = T.period + (perLab ? ' ' + perLab : '') + (bars ? ' · ' + bars : '')
  }
  const legend = Array.from(document.querySelectorAll('[data-fn-legend] > span')).map(s => ({
    t: txt(s.querySelector('span')) || txt(s).replace(/^■\s*/, ''),
    c: (s as HTMLElement).style.color || WHITE,
  }))
  const rows = Array.from(document.querySelectorAll('[data-ew-count] tbody tr')).map(tr => {
    const td = tr.querySelectorAll('td')
    return { lab: txt(td[0]), c: (td[0] as HTMLElement | undefined)?.style.color || AMBER, d: txt(td[1]), p: txt(td[2]) }
  })
  const nx = txt(document.querySelector('[data-ew-next]'))
  const next = nx ? nx.split(' · ')[0] : ''
  const url = (window.location.host + window.location.pathname + window.location.search).replace(/^www\./, '')
  return { ticker, name, date, last, state, score, analyzed, tag, legend, rows, next, url }
}

const nextFrames = (n = 2) => new Promise<void>(r => { const step = (k: number) => k <= 0 ? r() : requestAnimationFrame(() => step(k - 1)); step(n) })

/** redesenha o gráfico fora da tela num quadro mais alto (sem painel lateral) e devolve o PNG */
async function captureChart(cssW: number, cssH: number): Promise<HTMLImageElement> {
  const chart = document.querySelector('[data-qt-chart]') as HTMLElement | null
  const grid = chart?.closest('.fn-grid') as HTMLElement | null
  if (!chart || !grid) throw new Error('chart not found')
  const { domToBlob } = await import('modern-screenshot')
  let cover: HTMLDivElement | null = null
  const side = grid.querySelector('[data-ew-side]') as HTMLElement | null
  const par = chart.parentElement as HTMLElement | null
  const prevMin = par?.style.minWidth ?? ''
  const prev = { pos: grid.style.position, left: grid.style.left, top: grid.style.top, w: grid.style.width, z: grid.style.zIndex, cols: grid.style.gridTemplateColumns, pe: grid.style.pointerEvents, h: chart.style.height, side: side?.style.display ?? '' }
  try {
    // na própria tela, atrás de uma cobertura opaca (fora da tela a captura sai cortada)
    grid.style.position = 'fixed'; grid.style.left = '0px'; grid.style.top = '0px'; grid.style.zIndex = '80'
    cover = document.createElement('div')
    cover.setAttribute('data-capture-hide', '')
    cover.style.cssText = 'position:fixed;inset:0;z-index:85;background:#0b0c10'
    document.body.appendChild(cover)
    grid.style.pointerEvents = 'none'
    grid.style.width = cssW + 'px'
    grid.style.gridTemplateColumns = '1fr'
    if (side) side.style.display = 'none'
    chart.style.setProperty('height', cssH + 'px', 'important')
    await nextFrames(3)
    await new Promise(r => setTimeout(r, 250))
    await nextFrames(2)
    // o FitArea pode reagir à mudança de layout e reescrever a altura do gráfico: fixa de novo antes de capturar
    chart.style.setProperty('height', cssH + 'px', 'important')
    await nextFrames(3)
    await new Promise(r => setTimeout(r, 200))
    chart.style.setProperty('height', cssH + 'px', 'important')
    await nextFrames(2)
    const blob = await domToBlob(chart, { scale: SCALE, backgroundColor: PANEL })
    if (!blob) throw new Error('empty chart')
    const img = new Image()
    img.src = URL.createObjectURL(blob)
    await img.decode()
    return img
  } finally {
    cover?.remove()
    grid.style.position = prev.pos; grid.style.left = prev.left; grid.style.top = prev.top; grid.style.zIndex = prev.z
    grid.style.width = prev.w; grid.style.gridTemplateColumns = prev.cols; grid.style.pointerEvents = prev.pe
    chart.style.removeProperty('height'); chart.style.height = prev.h
    if (side) side.style.display = prev.side
    // o canvas do gráfico mantém a largura da exportação e, com min-width:auto, impediria a coluna de voltar:
    // libera o encolhimento até o gráfico se remediar, depois devolve o estilo original
    if (par) {
      par.style.minWidth = '0'
      const w0 = chart.getBoundingClientRect().width
      for (let k = 0; k < 30; k++) {
        await nextFrames(1)
        const cv = chart.querySelector('canvas')
        if (k > 2 && cv && Math.abs(cv.getBoundingClientRect().width - (chart.getBoundingClientRect().width - (cv.getBoundingClientRect().width < chart.getBoundingClientRect().width ? 54 : 0))) < 3 && chart.getBoundingClientRect().width < w0 - 1) break
      }
      await new Promise(r => setTimeout(r, 150))
      par.style.minWidth = prevMin
    }
    await nextFrames(2)
  }
}

function fitText(ctx: CanvasRenderingContext2D, s: string, maxW: number) {
  if (ctx.measureText(s).width <= maxW) return s
  let t = s
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t + '…'
}

/** monta a imagem final (2x) */
export async function buildShareImage(fmt: ShareFormat): Promise<Blob> {
  const F = SHARE_FORMATS.find(f => f.id === fmt) || SHARE_FORMATS[0]
  const pt = lang() === 'pt'
  const T = pt ? TXT.pt : TXT.en
  const info = readInfo()
  try { await (document as any).fonts?.ready } catch { /* sem Font Loading API */ }
  const wide = fmt === '16x9'
  // quadro do gráfico fora da tela: ~1,4:1 no 4:5 e no 1:1; mais largo no 16:9
  const img = await captureChart(wide ? 1700 : 1500, wide ? 860 : 1060)

  const W = F.w, H = F.h, S = SCALE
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

  // topo
  text('TERMINAL QUANT', P, wide ? 26 : 30, 26, AMBER, true)
  text(T.fn, W - P, wide ? 26 : 30, 26, MUTED, false, 'right')
  const ruleY = wide ? 66 : 74
  ctx.fillStyle = AMBER; ctx.fillRect(P, ruleY, W - 2 * P, 2)

  let legendY: number, chartTop: number
  if (wide) {
    // 16:9: cabeçalho compacto em duas linhas
    text(info.ticker, P, 80, 56, WHITE, true)
    font(56, true); const wtk = ctx.measureText(info.ticker).width
    font(26); const dateW = ctx.measureText(info.date + '  ·  ' + T.last + ' ' + info.last).width
    font(28); text(fitText(ctx, info.name, W - P - dateW - 30 - (P + wtk + 22)), P + wtk + 22, 104, 28, TEXT)
    text(info.tag, W - P, 84, 30, AMBER, true, 'right')
    text(info.date + '  ·  ' + T.last + ' ' + info.last, W - P, 122, 26, TEXT, false, 'right')
    text(info.state, P, 150, 30, WHITE, true)
    font(30, true); const ws = ctx.measureText(info.state).width
    const scoreX = P + ws + 36
    text(T.score + ' ', scoreX, 150, 30, TEXT)
    font(30); const wl = ctx.measureText(T.score + ' ').width
    text(info.score, scoreX + wl, 150, 30, AMBER, true)
    text(info.analyzed, W - P, 153, 24, MUTED, false, 'right')
    legendY = 196
    chartTop = 232
  } else {
    text(info.ticker, P, 92, 66, WHITE, true)
    font(66, true); const wtk = ctx.measureText(info.ticker).width
    font(28); const dateW = ctx.measureText(info.date + '  ·  ' + T.last + ' ' + info.last).width
    // nome do ativo: reduz a fonte antes de cortar com reticências (evita "US Dollar …" no 4:5 e no 1:1)
    const nameAvail = W - P - dateW - 30 - (P + wtk + 22)
    let nsz = 30; font(nsz)
    while (nsz > 20 && ctx.measureText(info.name).width > nameAvail) { nsz -= 1; font(nsz) }
    text(fitText(ctx, info.name, nameAvail), P + wtk + 22, 126 + (30 - nsz) * 0.6, nsz, TEXT)
    text(info.tag, W - P, 96, 30, AMBER, true, 'right')
    text(info.date + '  ·  ' + T.last + ' ' + info.last, W - P, 138, 28, TEXT, false, 'right')
    text(fitText(ctx, info.state, W - 2 * P), P, 184, 32, WHITE, true)
    text(T.score + ' ', P, 232, 30, TEXT)
    font(30); const wl = ctx.measureText(T.score + ' ').width
    text(info.score, P + wl, 232, 30, AMBER, true)
    font(30, true); const scoreEnd = P + wl + ctx.measureText(info.score).width
    font(22); text(fitText(ctx, info.analyzed, W - P - scoreEnd - 30), W - P, 237, 22, MUTED, false, 'right')
    legendY = 276
    chartTop = 318
  }
  // legenda
  let lsz = 24
  const legW = (sz: number) => { font(sz); return info.legend.reduce((a, l) => a + 23 + ctx.measureText(l.t).width + 28, 0) }
  while (lsz > 16 && legW(lsz) - 28 > W - 2 * P) lsz -= 1
  let x = P
  for (const l of info.legend) {
    ctx.fillStyle = l.c; ctx.fillRect(x, legendY + 7, 15, 15)
    text(l.t, x + 23, legendY + (24 - lsz) / 2, lsz, TEXT)
    font(lsz); x += 23 + ctx.measureText(l.t).width + 28
  }

  const footH = wide ? 56 : 64
  const fy = H - footH
  const table = fmt === '4x5' && info.rows.length > 0
  const bottomH = table ? 250 : 0
  const cb = fy - 20 - bottomH
  const cw = W - 2 * P, ch = cb - chartTop
  const r = Math.min(cw / (img.width / S), ch / (img.height / S))
  const nw = (img.width / S) * r, nh = (img.height / S) * r
  const cx = (W - nw) / 2, cy = chartTop + (ch - nh) / 2
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, cx, cy, nw, nh)
  URL.revokeObjectURL(img.src)
  ctx.strokeStyle = LINE; ctx.lineWidth = 1; ctx.strokeRect(cx + 0.5, cy + 0.5, nw - 1, nh - 1)

  if (table) {
    const by = cb + 14, bh = fy - 16 - by
    ctx.fillStyle = PANEL; ctx.fillRect(P, by, W - 2 * P, bh)
    ctx.strokeStyle = LINE; ctx.strokeRect(P + 0.5, by + 0.5, W - 2 * P - 1, bh - 1)
    text(T.count, P + 20, by + 10, 27, AMBER, true)
    if (info.next) text(info.next, W - P - 20, by + 12, 24, TEXT, false, 'right')
    const per = 4, ncol = Math.max(2, Math.ceil(info.rows.length / per))
    const colw = (W - 2 * P - 40) / ncol
    info.rows.forEach((rw, i) => {
      const c = Math.floor(i / per), k = i % per
      const x0 = P + 20 + c * colw, yy = by + 56 + k * 40
      text(rw.lab, x0, yy, 27, rw.c, true)
      text(rw.d, x0 + 124, yy, 26, MUTED)
      text(rw.p, x0 + colw - 50, yy, 27, TEXT, false, 'right')
    })
  }
  ctx.fillStyle = LINE; ctx.fillRect(P, fy, W - 2 * P, 1)
  font(21); const noteW = ctx.measureText(T.note).width
  let usz = wide ? 22 : 23
  while (usz > 15) { font(usz); if (ctx.measureText(info.url).width <= W - 2 * P - noteW - 30) break; usz -= 1 }
  font(usz); text(fitText(ctx, info.url, W - 2 * P - noteW - 30), P, fy + 18, usz, AMBER)
  text(T.note, W - P, fy + 19, 21, MUTED, false, 'right')

  return await new Promise<Blob>((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('toBlob')), 'image/png'))
}

export function shareFileName(fmt: ShareFormat) {
  const parts = window.location.pathname.split('/').filter(Boolean)
  const tk = decodeURIComponent(parts[parts.length - 1] || '').replace(/[^A-Z0-9.^-]/gi, '')
  const d = new Date()
  const ymd = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  return ['quant-terminal', 'EWAVE', tk, fmt, ymd].filter(Boolean).join('_') + '.png'
}
