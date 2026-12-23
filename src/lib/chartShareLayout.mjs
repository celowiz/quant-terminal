// "Imagem para compartilhar" dos gráficos: funções puras de layout do cartão (testáveis sem navegador).
// O cartão é desenhado em unidades lógicas (1080×1350, 1080×1080, 1920×1080) e exportado em 2× (2160×2700, 2160×2160, 3840×2160).

export const SHARE_SCALE = 2
export const SHARE_FORMATS = [
  { id: '4x5', w: 1080, h: 1350, label: '4:5' },
  { id: '1x1', w: 1080, h: 1080, label: '1:1' },
  { id: '16x9', w: 1920, h: 1080, label: '16:9' },
]

/** funções com cartão de compartilhamento (EWAVE mantém o gerador próprio) */
export const CHART_SHARE_CODES = ['DIDI', 'GPC', 'RRG', 'HMOV', 'MACD', 'RSI', 'SEAG', 'SEAH']

/** código da função com cartão genérico a partir das partes do caminho (sem basePath), ou null */
export function chartShareCode(parts) {
  if (!parts || !parts.length) return null
  const code = String(parts[0]).toUpperCase()
  if (!CHART_SHARE_CODES.includes(code)) return null
  if (code === 'RRG' || code === 'HMOV') return parts.length === 1 ? code : null
  return parts.length === 2 && parts[1] ? code : null
}

export const isWide = fmt => fmt === '16x9'

/** quadro fora da tela em que o gráfico é redesenhado antes de entrar no cartão */
export function stageSize(code, fmt) {
  if (isWide(fmt)) {
    if (code === 'HMOV') return { w: 1800, h: 900 }
    if (code === 'SEAH') return { w: 1900, h: 860 }
    return { w: 1700, h: 860 }
  }
  // retrato: proporção do quadro próxima da área útil do cartão, para o gráfico ocupar a largura
  if (fmt === '4x5') {
    if (code === 'DIDI' || code === 'GPC') return { w: 1250, h: 1180 }
    if (code === 'HMOV' || code === 'SEAH' || code === 'RRG') return { w: 1500, h: 1060 }
    return { w: 1500, h: 1060 }
  }
  // 1:1
  if (code === 'DIDI' || code === 'GPC') return { w: 1700, h: 1080 }
  if (code === 'HMOV') return { w: 1500, h: 1000 }
  return { w: 1400, h: 1150 }
}

/**
 * Posiciona o gráfico (e, se houver, o painel lateral já capturado) na área útil do cartão.
 * chart/side: tamanhos em px da imagem capturada ({w, h}); area: {x, y, w, h}.
 * 4:5: painel lateral embaixo do gráfico, largura total. 1:1 e 16:9: painel à direita (16:9 mais estreito).
 * Devolve retângulos {x, y, w, h} e o modo usado.
 */
export function placeChart(fmt, area, chart, side, gap = 18) {
  const fit = (box, img) => {
    const r = Math.min(box.w / img.w, box.h / img.h)
    const w = img.w * r, h = img.h * r
    return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }
  }
  if (!side || !(side.w > 0) || !(side.h > 0)) return { chart: fit(area, chart), side: null, mode: 'single' }
  if (fmt === '4x5') {
    // altura do painel: proporcional à sua razão, limitada para o gráfico ficar com a maior parte
    let sh = area.w * (side.h / side.w)
    sh = Math.min(sh, area.h * 0.34)
    const sw = Math.min(area.w, sh * (side.w / side.h))
    const sideBox = { x: area.x + (area.w - sw) / 2, y: area.y + area.h - sh, w: sw, h: sh }
    const chartBox = { x: area.x, y: area.y, w: area.w, h: area.h - sh - gap }
    return { chart: fit(chartBox, chart), side: fit(sideBox, side), mode: 'below' }
  }
  const frac = fmt === '16x9' ? 0.24 : 0.27
  let sw = area.w * frac
  let sh = sw * (side.h / side.w)
  if (sh > area.h) { sh = area.h; sw = sh * (side.w / side.h) }
  const sideBox = { x: area.x + area.w - sw, y: area.y + (area.h - sh) / 2, w: sw, h: sh }
  const chartBox = { x: area.x, y: area.y, w: area.w - sw - gap, h: area.h }
  return { chart: fit(chartBox, chart), side: fit(sideBox, side), mode: 'right' }
}

/** divide itens em colunas equilibradas (para tabelas redesenhadas no cartão) */
export function splitColumns(n, perCol) {
  if (n <= 0) return []
  const cols = Math.max(1, Math.ceil(n / Math.max(1, perCol)))
  const size = Math.ceil(n / cols)
  const out = []
  for (let i = 0; i < n; i += size) out.push([i, Math.min(n, i + size)])
  return out
}

/** nome de arquivo: quant-terminal_DIDI_PETR4.SA_4x5_2026-12-23.png */
export function shareFileNameFor(code, subject, fmt, date) {
  const d = date || new Date()
  const ymd = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  const s = String(subject || '').replace(/[^A-Z0-9.^-]/gi, '')
  return ['quant-terminal', code, s, fmt, ymd].filter(Boolean).join('_') + '.png'
}

/** dimensões finais do PNG exportado */
export function exportSize(fmt) {
  const f = SHARE_FORMATS.find(x => x.id === fmt) || SHARE_FORMATS[0]
  return { w: f.w * SHARE_SCALE, h: f.h * SHARE_SCALE }
}
