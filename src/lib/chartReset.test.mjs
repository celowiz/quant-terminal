import test from 'node:test'
import assert from 'node:assert/strict'
import { regionAt, nearSeparator, spacingLimits, clampRight, wheelAction, createTapDetector, isSecondClick, shouldReset, MIN_VISIBLE_BARS } from './chartReset.mjs'

test('regionAt: painel, eixo de preço (direita) e eixo de tempo (embaixo)', () => {
  assert.equal(regionAt(100, 100, 800, 500), 'pane')
  assert.equal(regionAt(801, 100, 800, 500), 'price')
  assert.equal(regionAt(100, 501, 800, 500), 'time')
  assert.equal(regionAt(900, 520, 800, 500), 'price')
})

test('nearSeparator: só nas fronteiras entre painéis', () => {
  assert.equal(nearSeparator(300, [300, 100]), true)
  assert.equal(nearSeparator(303, [300, 100]), true)
  assert.equal(nearSeparator(100, [300, 100]), false)
  assert.equal(nearSeparator(0, [400]), false)
  assert.equal(nearSeparator(400, [400]), false)
})

test('spacingLimits: mínimo = visão padrão; máximo deixa ≥ 5 barras', () => {
  const l = spacingLimits(800, 250)
  assert.equal(l.min, 800 / 250)
  assert.equal(l.max, 800 / MIN_VISIBLE_BARS)
  const few = spacingLimits(800, 3)
  assert.equal(few.max, 800 / 3)      // menos de 5 barras: todas
  assert.equal(spacingLimits(0, 100), null)
  assert.equal(spacingLimits(800, 0), null)
})

test('clampRight: desloca sem mudar a largura; ignora dentro do limite', () => {
  assert.equal(clampRight({ from: 10, to: 100 }, 100), null)
  assert.equal(clampRight({ from: 10, to: 100.4 }, 100), null)
  const r = clampRight({ from: 50, to: 160 }, 100)
  assert.deepEqual(r, { from: -10, to: 100 })
  assert.equal(r.to - r.from, 110)
  assert.equal(clampRight(null, 100), null)
})

test('wheelAction: desktop sempre no gráfico; abaixo disso a página rola (Ctrl/⌘ = zoom)', () => {
  assert.equal(wheelAction({ desktop: true, deltaY: 100 }), 'lib')
  assert.equal(wheelAction({ desktop: false, deltaY: 100 }), 'page')
  assert.equal(wheelAction({ desktop: false, deltaY: 100, ctrlKey: true }), 'lib')
  assert.equal(wheelAction({ desktop: false, deltaY: 100, metaKey: true }), 'lib')
  assert.equal(wheelAction({ desktop: false, deltaX: 80, deltaY: 5 }), 'lib')
})

test('createTapDetector: duplo toque, lento, longe, arrasto e pinça', () => {
  const d = createTapDetector()
  // dois toques rápidos no mesmo lugar
  d.down(1, 100, 100, 0); assert.equal(d.up(1, 100, 100, 60), false)
  d.down(1, 102, 101, 200); assert.equal(d.up(1, 102, 101, 260), true)
  // o 3º toque não reaproveita o anterior
  d.down(1, 102, 101, 300); assert.equal(d.up(1, 102, 101, 350), false)
  // intervalo grande demais
  const e = createTapDetector()
  e.down(1, 10, 10, 0); e.up(1, 10, 10, 50)
  e.down(1, 10, 10, 700); assert.equal(e.up(1, 10, 10, 750), false)
  // lugares distantes
  const f = createTapDetector()
  f.down(1, 10, 10, 0); f.up(1, 10, 10, 50)
  f.down(1, 200, 10, 150); assert.equal(f.up(1, 200, 10, 200), false)
  // arrasto não é toque
  const g = createTapDetector()
  g.down(1, 10, 10, 0); g.move(1, 60, 10); assert.equal(g.up(1, 60, 10, 50), false)
  g.down(1, 60, 10, 100); assert.equal(g.up(1, 60, 10, 150), false)
  // toque longo (mira) não conta
  const h = createTapDetector()
  h.down(1, 10, 10, 0); assert.equal(h.up(1, 10, 10, 600), false)
  // pinça (2 dedos) invalida
  const p = createTapDetector()
  p.down(1, 10, 10, 0); p.down(2, 40, 10, 5)
  assert.equal(p.up(2, 40, 10, 50), false)
  assert.equal(p.up(1, 10, 10, 55), false)
  p.down(1, 10, 10, 120); assert.equal(p.up(1, 10, 10, 170), false)
})

test('isSecondClick / shouldReset', () => {
  assert.equal(isSecondClick(null, { x: 1, y: 1, t: 0 }), false)
  assert.equal(isSecondClick({ x: 1, y: 1, t: 0 }, { x: 2, y: 1, t: 200 }), true)
  assert.equal(isSecondClick({ x: 1, y: 1, t: 0 }, { x: 2, y: 1, t: 800 }), false)
  assert.equal(isSecondClick({ x: 1, y: 1, t: 0 }, { x: 40, y: 1, t: 100 }), false)
  assert.equal(shouldReset(null, 1000), true)
  assert.equal(shouldReset(1000, 1150), false)
  assert.equal(shouldReset(1000, 1300), true)
})
