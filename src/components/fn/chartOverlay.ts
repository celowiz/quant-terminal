import type { IChartApi } from 'lightweight-charts'

/** Sobreposição sobre o gráfico: recebe o gráfico, a série principal e o contêiner; devolve a limpeza. */
export type ChartOverlay = (chart: IChartApi, main: any, el: HTMLElement) => (() => void) | void

export type MarginLine = { price: number; color: string; text: string; strong?: boolean }
export type MarginPath = { from: { i: number; p: number }; to: { i: number; p: number }; color: string; label: string }

const NS = 'http://www.w3.org/2000/svg'

/**
 * Projeções na margem direita (EWAVE): linhas horizontais só entre o último candle e o eixo de preço, com o texto
 * dentro da área do gráfico, e o caminho pontilhado até a próxima onda. Nada é escrito no eixo de preço.
 * Acompanha zoom, rolagem, arrasto e redimensionamento.
 */
export function marginOverlay(lastIndex: number, lines: MarginLine[], path: MarginPath | null): ChartOverlay {
  return (chart, main, el) => {
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('data-ew-margin', '')
    svg.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:3;overflow:hidden'
    el.appendChild(svg)
    const ts = chart.timeScale()
    const draw = () => {
      const w = ts.width(), h = chart.panes()[0]?.getHeight() ?? 0
      svg.setAttribute('width', String(w)); svg.setAttribute('height', String(h))
      svg.replaceChildren()
      const xl = ts.logicalToCoordinate(lastIndex as any)
      if (xl == null || !(w > 0) || !(h > 0)) return
      const x0 = Math.max(0, xl + 4), x1 = w - 2
      if (x1 - x0 < 8) return
      const add = (tag: string, attrs: Record<string, string | number>, text?: string) => {
        const n = document.createElementNS(NS, tag)
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v))
        if (text != null) n.textContent = text
        svg.appendChild(n)
        return n
      }
      // caminho projetado (fica dentro da margem: começa no último pivô, que pode estar antes do último candle)
      if (path) {
        const xa = ts.logicalToCoordinate(path.from.i as any), xb = ts.logicalToCoordinate(path.to.i as any)
        const ya = main.priceToCoordinate(path.from.p), yb = main.priceToCoordinate(path.to.p)
        if (xa != null && xb != null && ya != null && yb != null) {
          const cx1 = Math.min(xb, x1)
          add('line', { x1: xa, y1: ya, x2: cx1, y2: yb, stroke: path.color, 'stroke-width': 1.5, 'stroke-dasharray': '2 3' })
          const up = path.to.p >= path.from.p
          add('path', { d: up ? `M${cx1 - 4},${yb + 7} L${cx1},${yb} L${cx1 + 4},${yb + 7}` : `M${cx1 - 4},${yb - 7} L${cx1},${yb} L${cx1 + 4},${yb - 7}`, stroke: path.color, fill: 'none', 'stroke-width': 1.5 })
        }
      }
      // níveis: linha da última barra até o eixo + rótulo; rótulos próximos são afastados na vertical
      const items = lines.map(l => ({ ...l, y: main.priceToCoordinate(l.price) as number | null }))
        .filter((l): l is MarginLine & { y: number } => l.y != null && l.y >= 0 && l.y <= h)
        .sort((a, b) => a.y - b.y)
      const GAP = 12
      const ly = items.map(l => l.y)
      for (let k = 1; k < ly.length; k++) if (ly[k] - ly[k - 1] < GAP) ly[k] = ly[k - 1] + GAP
      const over = ly.length ? ly[ly.length - 1] - (h - 4) : 0
      if (over > 0) for (let k = 0; k < ly.length; k++) ly[k] -= over
      const narrow = w < 560
      const placed: { x0: number; x1: number; y: number }[] = []
      const hit = (x0: number, x1: number, y: number) => placed.some(q => Math.abs(q.y - y) < 11 && x0 < q.x1 + 3 && x1 > q.x0 - 3)
      items.forEach((l, k) => {
        add('line', { x1: Math.max(0, xl), y1: l.y, x2: x1, y2: l.y, stroke: l.color, 'stroke-width': l.strong ? 1.5 : 1, 'stroke-dasharray': '4 3', 'data-ew-level': '' })
        const price = l.text.split(' ').pop() || ''
        // tela estreita: só o preço, se o texto inteiro não couber na margem
        const cands = narrow ? [l.text, price] : [l.text]
        let done = false
        for (const txt of cands) {
          const t = add('text', { x: x1 - 2, y: Math.max(9, ly[k]) + 3.5, fill: l.color, 'font-size': narrow ? 9.5 : 10.5, 'font-family': 'inherit', 'text-anchor': 'end', 'paint-order': 'stroke', stroke: 'rgba(0,0,0,0.75)', 'stroke-width': 3, 'data-ew-mlabel': '' }, txt) as SVGTextElement
          const bb = t.getBBox()
          if (bb.x >= Math.max(0, xl) - 2 && !hit(bb.x, bb.x + bb.width, ly[k])) { placed.push({ x0: bb.x, x1: bb.x + bb.width, y: ly[k] }); done = true; break }
          t.remove()
        }
        if (done) return
        // não cabe à direita: tenta à esquerda da última barra, só se não cobrir candle nenhum
        const t = add('text', { x: Math.max(0, xl) - 6, y: l.y - 3, fill: l.color, 'font-size': narrow ? 9.5 : 10.5, 'font-family': 'inherit', 'text-anchor': 'end', 'paint-order': 'stroke', stroke: 'rgba(0,0,0,0.75)', 'stroke-width': 3, 'data-ew-mlabel': '' }, narrow ? price : l.text) as SVGTextElement
        const bb = t.getBBox()
        let clear = bb.x > 0
        if (clear) {
          try {
            const la = ts.coordinateToLogical(bb.x), lb = ts.coordinateToLogical(bb.x + bb.width)
            const data = main.data() as any[]
            const i0 = Math.max(0, Math.floor(la ?? 0)), i1 = Math.min(lastIndex, Math.ceil(lb ?? 0))
            for (let i = i0; i <= i1 && clear; i++) {
              const d = data[i]; if (!d) continue
              const hi = main.priceToCoordinate(d.high ?? d.value), lo = main.priceToCoordinate(d.low ?? d.value)
              if (hi == null || lo == null) continue
              if (Math.min(hi, lo) <= bb.y + bb.height + 1 && Math.max(hi, lo) >= bb.y - 1) clear = false
            }
          } catch { clear = false }
        }
        if (clear && !hit(bb.x, bb.x + bb.width, l.y - 6)) placed.push({ x0: bb.x, x1: bb.x + bb.width, y: l.y - 6 })
        else t.remove()
      })
    }
    const raf = () => requestAnimationFrame(draw)
    draw(); raf()
    ts.subscribeVisibleLogicalRangeChange(draw)
    ts.subscribeSizeChange(raf)
    const ro = new ResizeObserver(raf); ro.observe(el)
    // escala de preço: a biblioteca não avisa quando ela muda (arrasto/roda no eixo de preço, autoescala, escala
    // logarítmica, duplo clique que redefine). Um laço leve por quadro compara as coordenadas de alguns preços de
    // referência e redesenha só quando alguma mudou, então as linhas ficam presas aos seus níveis.
    let loop = 0, sig = ''
    const probe = () => {
      try {
        const h = chart.panes()[0]?.getHeight() ?? 0
        const ys = lines.map(l => main.priceToCoordinate(l.price))
        if (path) ys.push(main.priceToCoordinate(path.from.p), main.priceToCoordinate(path.to.p))
        // dois preços fixos detectam mudança de escala mesmo sem níveis
        const d0 = (main.data() as any[])
        const ref = d0.length ? (d0[d0.length - 1].close ?? d0[d0.length - 1].value) : null
        if (ref != null) ys.push(main.priceToCoordinate(ref), main.priceToCoordinate(ref * 1.01))
        return h + '|' + ys.map(y => (y == null ? 'n' : Math.round(y * 100) / 100)).join(',') + '|' + ts.width()
      } catch { return '' }
    }
    sig = probe()
    const tick = () => { const s = probe(); if (s !== sig) { sig = s; draw() } loop = requestAnimationFrame(tick) }
    loop = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(loop)
      try { ts.unsubscribeVisibleLogicalRangeChange(draw); ts.unsubscribeSizeChange(raf) } catch { /* removido */ }
      ro.disconnect(); svg.remove()
    }
  }
}
