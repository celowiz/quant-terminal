import test from 'node:test'
import assert from 'node:assert/strict'
import { sma, ema, trix, rsiWilder, didiIndex, drawdownSeries, computeDidiBundle } from './didi.mjs'
import { TICKER_FUNCTIONS } from './activeTicker.mjs'

const approx = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `expected ${a} ≈ ${b} (tol ${tol})`)

test('sma calcula média simples com nulls iniciais', () => {
  const s = sma([10, 20, 30, 40, 50], 3)
  assert.deepEqual(s, [null, null, 20, 30, 40])
})

test('ema aceita nulls iniciais e usa SMA dos primeiros n valores válidos como semente', () => {
  const e = ema([null, null, 10, 20, 30, 40], 3)
  assert.equal(e[0], null)
  assert.equal(e[3], null)
  approx(e[4], 20)
  // alpha = 2/(3+1) = 0.5 → 0.5*40 + 0.5*20 = 30
  approx(e[5], 30)
})

test('didiIndex normaliza SMA curta e longa pela SMA central centrada em zero', () => {
  // série constante → curta = 0 e longa = 0
  const flat = Array.from({ length: 30 }, () => 100)
  const dFlat = didiIndex(flat, 3, 8, 20)
  assert.equal(dFlat.curta[25], 0)
  assert.equal(dFlat.longa[25], 0)

  // tendência de alta linear: curta > 0 e longa < 0
  const up = Array.from({ length: 30 }, (_, i) => 100 + i)
  const dUp = didiIndex(up, 3, 8, 20)
  const last = up.length - 1
  const expectedS = (127 + 128 + 129) / 3
  const expectedM = (122 + 123 + 124 + 125 + 126 + 127 + 128 + 129) / 8
  const expectedL = Array.from({ length: 20 }, (_, k) => 110 + k).reduce((a, b) => a + b, 0) / 20
  approx(dUp.curta[last], expectedS / expectedM - 1)
  approx(dUp.longa[last], expectedL / expectedM - 1)
  assert.ok(dUp.curta[last] > 0)
  assert.ok(dUp.longa[last] < 0)
})

test('trix em crescimento constante geométrico converge para taxa percentual da barra', () => {
  // crescimento de +1% por barra → EMA3 cresce 1% por barra → TRIX ≈ +1.0%
  const geom = Array.from({ length: 180 }, (_, i) => 100 * 1.01 ** i)
  const { trix: t, signal } = trix(geom, 15, 9)
  assert.equal(t[0], null)
  approx(t[t.length - 1], 1.0, 1e-3)
  approx(signal[signal.length - 1], 1.0, 1e-2)
})

test('rsiWilder retorna 100 em alta pura e 0 em queda pura', () => {
  const up = Array.from({ length: 30 }, (_, i) => 10 + i)
  const dn = Array.from({ length: 30 }, (_, i) => 100 - i)
  assert.equal(rsiWilder(up, 14)[29], 100)
  assert.equal(rsiWilder(dn, 14)[29], 0)
})

test('drawdownSeries recalcula a partir do pico dentro da janela selecionada', () => {
  const dd = drawdownSeries([100, 120, 90, 108, 130, 117])
  approx(dd[0], 0)
  approx(dd[1], 0)
  approx(dd[2], -25)
  approx(dd[3], -10)
  approx(dd[4], 0)
  approx(dd[5], -10)
})

test('computeDidiBundle aquece médias no histórico cheio e recalcula drawdown na janela', () => {
  // 260 dias úteis simulados com pico antes da janela e outro pico dentro da janela
  const rows = Array.from({ length: 260 }, (_, i) => {
    const dt = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)
    const close = i < 200 ? 200 : i < 230 ? 100 : i === 230 ? 110 : 99
    return { time: dt, open: close, high: close, low: close, close }
  })
  const cutDate = rows[210].time
  const b = computeDidiBundle(rows, { from: cutDate })
  assert.ok(b)
  // MA200 já existe na primeira barra da janela porque foi aquecida no histórico cheio
  assert.equal(b.ma200.length, b.candles.length)
  // Drawdown ignora o pico de 200 que ficou fora da janela: pico na janela é 110 → 99/110 - 1 = -10%
  approx(b.last.drawdown, -10, 1e-6)
  approx(b.maxDrawdown, -10, 1e-6)
})

test('DIDI está registrada em TICKER_FUNCTIONS', () => {
  assert.ok(TICKER_FUNCTIONS.includes('DIDI'))
})
