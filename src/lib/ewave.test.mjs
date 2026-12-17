import test from 'node:test'
import assert from 'node:assert/strict'
import { zigzag, evaluate, analyze, projections, fibFit, subCount, atrPct } from './ewave.mjs'

// série sintética: trechos lineares entre pivôs conhecidos + ruído determinístico pequeno
function lcg(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) }
function synth(pivots, bars, noise = 0.002, seed = 7) {
  const rnd = lcg(seed), rows = []
  let day = Date.UTC(2020, 0, 1)
  for (let k = 1; k < pivots.length; k++) {
    const a = pivots[k - 1], b = pivots[k], n = bars[k - 1]
    for (let j = 0; j < n; j++) {
      const c = a + (b - a) * (j / n)
      const e = c * noise * (rnd() - 0.5)
      const o = c - e, cl = c + e
      rows.push({ time: new Date(day).toISOString().slice(0, 10), open: o, close: cl, high: Math.max(o, cl) * (1 + noise * 0.5), low: Math.min(o, cl) * (1 - noise * 0.5) })
      day += 86400000
    }
  }
  const z = pivots[pivots.length - 1]
  rows.push({ time: new Date(day).toISOString().slice(0, 10), open: z, close: z, high: z, low: z })
  return rows
}
const near = (a, b, tol = 0.02) => Math.abs(a / b - 1) <= tol

test('zigzag encontra os pivôs de uma série em ziguezague', () => {
  const rows = synth([100, 120, 110, 142, 134, 154], [20, 10, 25, 10, 20])
  const z = zigzag(rows, 0.05)
  assert.deepEqual(z.map(p => p.t), ['L', 'H', 'L', 'H', 'L', 'H'])
  ;[100, 120, 110, 142, 134, 154].forEach((v, k) => assert.ok(near(z[k].p, v), `pivô ${k}: ${z[k].p} vs ${v}`))
  assert.equal(z[z.length - 1].prov, true)
})

test('regras rígidas: onda 2 > 100% da 1, onda 3 mais curta, onda 4 sobreposta', () => {
  const t = [0, 10, 20, 30, 40, 50]
  assert.equal(evaluate([100, 120, 110, 142, 134, 154], t).valid, true)
  const r2 = evaluate([100, 120, 98, 142], t.slice(0, 4))
  assert.equal(r2.valid, false); assert.equal(r2.rules.find(r => r.id === 'w2').ok, false)
  const r3 = evaluate([100, 130, 115, 135, 128, 160], t)   // W3=20 < W1=30 e < W5=32
  assert.equal(r3.valid, false); assert.equal(r3.rules.find(r => r.id === 'w3short').ok, false)
  const r4 = evaluate([100, 120, 110, 150, 118, 160], t)   // W4 entra no território da W1, não contrativa
  assert.equal(r4.valid, false); assert.equal(r4.rules.find(r => r.id === 'w4').ok, false)
  // diagonal contrativa: 1 > 3 > 5, 2 > 4, com sobreposição → válida, marcada
  const dg = evaluate([100, 130, 110, 135, 125, 138], t)
  assert.equal(dg.valid, true); assert.equal(dg.diagonal, true)
})

test('fibFit pontua perto das razões de Fibonacci', () => {
  assert.ok(fibFit(1.618, [1.618]) > 0.99)
  assert.ok(fibFit(1.3, [1.618]) < 0.3)
  assert.equal(fibFit(0, [1]), 0)
})

test('contagem completa 1-5 + A-B-C conhecida (melhor ou alternativa)', () => {
  const P = [100, 120, 110, 142, 134, 154, 133.4, 146.1, 125.7]
  const rows = synth(P, [20, 10, 30, 12, 20, 16, 10, 16])
  const a = analyze(rows, 'fine')
  assert.ok(a && a.best, 'sem contagem')
  // impulso 0-5 sempre igual na melhor contagem
  ;[0, 1, 2, 3, 4, 5].forEach(k => assert.ok(near(a.best.pts[k].p, P[k], 0.03), `${a.best.pts[k].label}: ${a.best.pts[k].p} vs ${P[k]}`))
  const full = [a.best, a.alt].find(c => c && c.m === 8)
  assert.ok(full, `nenhuma contagem com A-B-C: ${a.best.m}/${a.alt?.m}`)
  assert.deepEqual(full.pts.map(p => p.label), ['0', '1', '2', '3', '4', '5', 'A', 'B', 'C'])
  full.pts.forEach((p, k) => assert.ok(near(p.p, P[k], 0.03), `${p.label}: ${p.p} vs ${P[k]}`))
  assert.ok(a.best.score >= 35 && full.score >= 35)
  assert.ok(a.proj.length > 0)
})

test('impulso em curso (onda 5): alvos W5 = W1 e 0,618×(0→3), invalidação no topo da 1', () => {
  const P = [100, 120, 110, 142, 134, 140]
  const rows = synth(P, [20, 10, 30, 12, 6])
  const a = analyze(rows, 'fine')
  assert.ok(a && a.best)
  const b = a.best
  assert.equal(b.pts[b.pts.length - 1].label, b.m === 4 ? '4' : b.pts[b.pts.length - 1].label)
  const c = { ...b, pts: [100, 120, 110, 142, 134].map((p, k) => ({ i: k, p, t: k % 2 ? 'H' : 'L', label: String(k) })), m: 4, dir: 1, diagonal: false }
  const pr = projections(c, 140)
  const w5 = pr.filter(x => x.wave === '5' && x.kind === 'target').map(x => +x.price.toFixed(2))
  assert.deepEqual(w5, [154, +(134 + 0.618 * 42).toFixed(2)])
  assert.equal(pr.find(x => x.kind === 'invalid').price, 120)
})

test('onda 3 projetada = 1,618 × W1 a partir do fim da 2', () => {
  const c = { pts: [100, 120, 110].map((p, k) => ({ i: k, p, t: k % 2 ? 'H' : 'L', label: String(k) })), m: 2, dir: 1, diagonal: false }
  const pr = projections(c, 112)
  assert.ok(pr.some(x => x.wave === '3' && x.ratio === 1.618 && Math.abs(x.price - (110 + 1.618 * 20)) < 1e-9))
  // C = A e 1,618 × A
  const k = { pts: [100, 120, 110, 142, 134, 154, 140, 148].map((p, i) => ({ i, p, t: 'H', label: String(i) })), m: 7, dir: 1, diagonal: false }
  const pc = projections(k, 146)
  assert.ok(pc.some(x => x.wave === 'C' && x.ratio === 1 && Math.abs(x.price - 134) < 1e-9))
  assert.ok(pc.some(x => x.wave === 'C' && x.ratio === 1.618 && Math.abs(x.price - (148 - 1.618 * 14)) < 1e-9))
})

test('sem contagem forçada: série reta ou curta → null/sem melhor contagem', () => {
  const flat = synth([100, 100.5], [80], 0.001)
  const a = analyze(flat)
  assert.ok(a === null || a.best === null)
  assert.equal(analyze(flat.slice(0, 10)), null)
})

test('subondas: impulso 1-5 dentro de uma onda maior', () => {
  const P = [100, 106, 103, 113, 110, 118]
  const rows = synth(P, [10, 6, 14, 6, 10], 0.001)
  const s = subCount(rows, { i: 0, p: rows[0].low, t: 'L' }, { i: rows.length - 1, p: 118, t: 'H' }, 'impulse', 0.02)
  assert.ok(s); assert.equal(s.kind, 'impulse'); assert.equal(s.pts.length, 6)
  assert.ok(atrPct(rows) > 0)
})

test('determinístico: mesma entrada, mesma saída', () => {
  const rows = synth([100, 120, 110, 142, 134, 154, 140], [20, 10, 30, 12, 20, 10])
  assert.deepEqual(JSON.stringify(analyze(rows)), JSON.stringify(analyze(rows)))
})

import { channel, projPath, rsiDivergence, waveSizes } from './ewave.mjs'
const mkC = (xs, m = xs.length - 1, dir = 1) => ({ pts: xs.map((p, k) => ({ i: k * 10, p, t: (k % 2) === (dir > 0 ? 1 : 0) ? 'H' : 'L', label: ['0', '1', '2', '3', '4', '5', 'A', 'B', 'C'][k] })), m, dir, diagonal: false })

test('canal 2-4 com paralela pela 3', () => {
  const ch = channel(mkC([100, 120, 110, 142, 134]))
  assert.equal(ch.kind, '2-4')
  assert.equal(ch.base(20), 110); assert.equal(ch.base(40), 134)
  assert.equal(ch.top(30), 142); assert.ok(Math.abs(ch.top(40) - (142 + 1.2 * 10)) < 1e-9)
  assert.equal(channel(mkC([100, 120])), null)
})

test('caminho projetado: onda 5 = onda 1, duração da onda 1', () => {
  const pp = projPath(mkC([100, 120, 110, 142, 134]))
  assert.equal(pp.wave, '5'); assert.equal(pp.to.p, 154); assert.equal(pp.to.i, 40 + 10)
  const p3 = projPath(mkC([100, 120, 110]))
  assert.equal(p3.wave, '3'); assert.ok(Math.abs(p3.to.p - (110 + 1.618 * 20)) < 1e-9)
  assert.equal(projPath(mkC([100, 120, 110, 142, 134, 154, 140, 148, 128])), null)
})

test('divergência RSI entre 3 e 5', () => {
  const c = mkC([100, 120, 110, 142, 134, 154])
  const rows = Array.from({ length: 60 }, (_, i) => ({ time: String(i), open: 1, high: 1, low: 1, close: 1 }))
  const r = Array(60).fill(50); r[30] = 78; r[50] = 66
  const dv = rsiDivergence(c, rows, r)
  assert.equal(dv.divergence, true); assert.equal(dv.r3, 78); assert.equal(dv.r5, 66)
  r[50] = 82
  assert.equal(rsiDivergence(c, rows, r).divergence, false)
})

test('tamanho das ondas: retração e razões', () => {
  const ws = waveSizes(mkC([100, 120, 110, 142, 134, 154, 140, 148, 126]).pts)
  assert.equal(ws[0].abs, 20); assert.ok(Math.abs(ws[0].pct - 0.2) < 1e-12)
  assert.equal(ws[1].ratio, 0.5); assert.equal(ws[2].ratio, 1.6); assert.equal(ws[4].ratio, 1)
  assert.equal(ws[7].ref, 'WA'); assert.equal(ws[7].ratio, 22 / 14)
})

import { canonicalFn, TICKER_FUNCTIONS, acceptsTicker } from './activeTicker.mjs'
import { parseCommand } from './command.mjs'
test('EWAVE: código novo registrado; EWAV (antigo) continua valendo como apelido', () => {
  assert.ok(TICKER_FUNCTIONS.includes('EWAVE'))
  assert.ok(!TICKER_FUNCTIONS.includes('EWAV'))
  assert.equal(canonicalFn('ewav'), 'EWAVE')
  assert.equal(canonicalFn('GP'), 'GP')
  assert.equal(acceptsTicker('EWAVE'), true)
  assert.equal(parseCommand('EWAV', ['SPY'], ['GP', 'EWAVE']).code, 'EWAVE')
  const c = parseCommand('SPY EWAV', ['SPY'], ['GP', 'EWAVE'])
  assert.equal(c.code, 'EWAVE'); assert.equal(c.ticker, 'SPY')
})

import { visibleBars, viewDiffers } from './ewave.mjs'
test('janela fixa: barras visíveis ignoram a margem direita', () => {
  assert.deepEqual(visibleBars({ from: -0.5, to: 120 }, 100), { lo: 0, hi: 99 })
  assert.deepEqual(visibleBars({ from: 40.2, to: 80.4 }, 100), { lo: 40, hi: 80 })
  assert.equal(visibleBars(null, 100), null)
})
test('janela fixa: visão difere materialmente da janela analisada', () => {
  const full = { lo: 0, hi: 499 }
  assert.equal(viewDiffers({ lo: 0, hi: 499 }, full), false)
  assert.equal(viewDiffers({ lo: 20, hi: 499 }, full), false)       // pequeno ajuste
  assert.equal(viewDiffers({ lo: 100, hi: 499 }, full), false)      // 80% visível
  assert.equal(viewDiffers({ lo: 200, hi: 499 }, full), true)       // 60% visível
  const sub = { lo: 300, hi: 399 }
  assert.equal(viewDiffers({ lo: 300, hi: 399 }, sub), false)
  assert.equal(viewDiffers({ lo: 250, hi: 420 }, sub), true)        // sai da janela dos dois lados
  assert.equal(viewDiffers({ lo: 296, hi: 402 }, sub), false)       // sai pouco
  assert.equal(viewDiffers({ lo: 0, hi: 499 }, sub), true)         // afastou para o período inteiro
})

import { analyzeAuto } from './ewave.mjs'
test('grau adaptativo: mantém o grau escolhido quando ele já dá contagem', () => {
  const rows = synth([100, 120, 108, 140, 125, 150, 130], [40, 30, 50, 30, 40, 30])
  const a = analyze(rows, 'normal'), b = analyzeAuto(rows, 'normal')
  if (a?.best) { assert.equal(b.auto, null); assert.equal(b.best.score, a.best.score) }
  else assert.ok(b === null || b.best === null || b.auto)
})
