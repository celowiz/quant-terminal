// Lógica pura (testada com node --test) da interação dos gráficos: duplo clique/toque para redefinir a visão,
// limites de zoom e política da roda do mouse. A ligação com o lightweight-charts fica em chartInteract.ts.

/** barras visíveis no máximo de zoom (sem passar do que existe) */
export const MIN_VISIBLE_BARS = 5
/** tolerância (px) em volta do separador de painéis, onde o duplo clique não redefine */
export const SEPARATOR_PX = 5

/**
 * Região sob o ponteiro: eixo de preço (à direita da área de plotagem), eixo de tempo (abaixo dela) ou o painel.
 * x/y relativos ao contêiner do gráfico; plotW/plotH = área de plotagem (sem eixos).
 */
export function regionAt(x, y, plotW, plotH) {
  if (x > plotW) return 'price'
  if (y > plotH) return 'time'
  return 'pane'
}

/** y perto da fronteira entre dois painéis (alturas dos painéis em px, de cima para baixo)? */
export function nearSeparator(y, paneHeights, tol = SEPARATOR_PX) {
  let edge = 0
  for (let i = 0; i < paneHeights.length - 1; i++) {
    edge += paneHeights[i]
    if (Math.abs(y - edge) <= tol) return true
  }
  return false
}

/**
 * Limites de espaçamento entre barras (px): o mínimo é o da visão padrão (não dá para afastar além dos dados, sem
 * deixar um vazio enorme) e o máximo deixa pelo menos MIN_VISIBLE_BARS barras na tela (ou todas, se houver menos).
 * `fitBars` = barras da visão padrão (largura da área ÷ espaçamento padrão).
 */
export function spacingLimits(plotW, fitBars, minBars = MIN_VISIBLE_BARS) {
  if (!(plotW > 0) || !(fitBars > 0)) return null
  const min = plotW / fitBars
  const max = Math.max(min, plotW / Math.min(minBars, fitBars))
  return { min, max }
}

/**
 * Intervalo lógico que deixa de passar da borda direita padrão (`maxTo`): devolve o intervalo deslocado (mesma largura,
 * mesmo zoom) ou null quando já está dentro do limite. `eps` evita laços por erro de arredondamento.
 */
export function clampRight(range, maxTo, eps = 0.5) {
  if (!range || !(maxTo >= 0)) return null
  const over = range.to - maxTo
  if (over <= eps) return null
  return { from: range.from - over, to: maxTo }
}

/**
 * Roda do mouse: 'lib' deixa o gráfico tratar (zoom no cursor; horizontal = rolar); 'page' deixa a página rolar.
 * Na tela de desktop (≥1024 px, sem rolagem da página) a roda sempre vai para o gráfico. Abaixo disso a página rola
 * e o zoom pede Ctrl/⌘ (o pinça do trackpad chega como roda com Ctrl).
 */
export function wheelAction({ desktop, ctrlKey, metaKey, deltaX = 0, deltaY = 0 }) {
  if (desktop || ctrlKey || metaKey) return 'lib'
  return Math.abs(deltaX) > Math.abs(deltaY) ? 'lib' : 'page'
}

/**
 * Detector de duplo toque: dois toques curtos e parados, no mesmo lugar, com um dedo só. Um segundo dedo em qualquer
 * momento (pinça) invalida a sequência. Tempos em ms; devolve true no `up` que completa o duplo toque.
 */
export function createTapDetector({ maxTapMs = 300, maxGapMs = 350, maxMove = 10, maxDist = 28 } = {}) {
  let active = new Map()      // pointerId -> { x, y, t }
  let spoiled = false
  let last = null             // { x, y, t } do último toque válido
  return {
    down(id, x, y, t) {
      if (active.size > 0) spoiled = true
      active.set(id, { x, y, t })
    },
    move(id, x, y) {
      const a = active.get(id)
      if (a && Math.hypot(x - a.x, y - a.y) > maxMove) { spoiled = true; last = null }
    },
    up(id, x, y, t) {
      const a = active.get(id)
      active.delete(id)
      const multi = spoiled
      if (active.size === 0) spoiled = false
      if (!a || multi) { last = null; return false }
      if (t - a.t > maxTapMs || Math.hypot(x - a.x, y - a.y) > maxMove) { last = null; return false }
      if (last && t - last.t <= maxGapMs && Math.hypot(x - last.x, y - last.y) <= maxDist) { last = null; return true }
      last = { x, y, t }
      return false
    },
    cancel(id) { active.delete(id); if (active.size === 0) spoiled = false; last = null },
  }
}

/** segundo clique de um duplo clique (mesmo lugar, logo após o anterior)? Usado para não duplicar a escolha de pontos da régua. */
export function isSecondClick(prev, cur, maxMs = 350, maxDist = 6) {
  return !!prev && cur.t - prev.t <= maxMs && Math.hypot(cur.x - prev.x, cur.y - prev.y) <= maxDist
}

/** vários resets em sequência (dblclick + duplo toque sintetizado pelo navegador) contam como um só */
export function shouldReset(lastAt, now, gap = 200) {
  return lastAt == null || now - lastAt > gap
}
