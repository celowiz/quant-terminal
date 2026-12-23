import test from 'node:test'
import assert from 'node:assert/strict'
import { SHARE_SCALE, SHARE_FORMATS, CHART_SHARE_CODES, chartShareCode, stageSize, placeChart, splitColumns, shareFileNameFor, exportSize } from './chartShareLayout.mjs'

test('formatos e escala: 4:5 padrão, 1:1 e 16:9 exportados em 2x', () => {
  assert.equal(SHARE_SCALE, 2)
  assert.deepEqual(SHARE_FORMATS.map(f => f.id), ['4x5', '1x1', '16x9'])
  assert.deepEqual(exportSize('4x5'), { w: 2160, h: 2700 })
  assert.deepEqual(exportSize('1x1'), { w: 2160, h: 2160 })
  assert.deepEqual(exportSize('16x9'), { w: 3840, h: 2160 })
  assert.deepEqual(exportSize('nope'), { w: 2160, h: 2700 })
})

test('rotas com cartão genérico', () => {
  assert.deepEqual(CHART_SHARE_CODES, ['DIDI', 'GPC', 'RRG', 'HMOV', 'MACD', 'RSI', 'SEAG', 'SEAH'])
  assert.equal(chartShareCode(['didi', 'PETR4.SA']), 'DIDI')
  assert.equal(chartShareCode(['gpc', 'DX-Y.NYB']), 'GPC')
  assert.equal(chartShareCode(['seah', 'EWZ']), 'SEAH')
  assert.equal(chartShareCode(['rrg']), 'RRG')
  assert.equal(chartShareCode(['hmov']), 'HMOV')
  assert.equal(chartShareCode(['rrg', 'x']), null)
  assert.equal(chartShareCode(['macd']), null)
  assert.equal(chartShareCode(['ewave', 'EWZ']), null)
  assert.equal(chartShareCode([]), null)
})

test('quadro de captura: proporção próxima da área útil de cada formato', () => {
  for (const code of CHART_SHARE_CODES) {
    for (const fmt of ['4x5', '1x1', '16x9']) {
      const s = stageSize(code, fmt)
      assert.ok(s.w > 800 && s.h > 600, code + ' ' + fmt)
    }
    assert.ok(stageSize(code, '16x9').w / stageSize(code, '16x9').h > 1.6, code)
  }
  // DIDI e GPC em 1:1 usam quadro largo para ocupar a largura do cartão
  assert.ok(stageSize('DIDI', '1x1').w / stageSize('DIDI', '1x1').h > 1.45)
})

test('posiciona só o gráfico centralizado, mantendo a proporção', () => {
  const area = { x: 44, y: 300, w: 992, h: 900 }
  const pl = placeChart('4x5', area, { w: 2000, h: 1000 }, null)
  assert.equal(pl.mode, 'single')
  assert.equal(pl.side, null)
  assert.ok(Math.abs(pl.chart.w / pl.chart.h - 2) < 1e-9)
  assert.ok(pl.chart.w <= area.w + 1e-9 && pl.chart.h <= area.h + 1e-9)
  assert.ok(Math.abs((pl.chart.x - area.x) - (area.x + area.w - pl.chart.x - pl.chart.w)) < 1e-6)
})

test('painel lateral: embaixo no 4:5, à direita no 1:1 e no 16:9', () => {
  const area = { x: 44, y: 300, w: 992, h: 900 }
  const chart = { w: 1500, h: 1060 }, side = { w: 320, h: 400 }
  const p45 = placeChart('4x5', area, chart, side)
  assert.equal(p45.mode, 'below')
  assert.ok(p45.side.y >= p45.chart.y + p45.chart.h - 1e-6)
  assert.ok(p45.side.y + p45.side.h <= area.y + area.h + 1e-6)
  for (const fmt of ['1x1', '16x9']) {
    const pl = placeChart(fmt, area, chart, side)
    assert.equal(pl.mode, 'right')
    assert.ok(pl.side.x >= pl.chart.x + pl.chart.w - 1e-6)
    assert.ok(pl.side.x + pl.side.w <= area.x + area.w + 1e-6)
  }
  // painel vazio é ignorado
  assert.equal(placeChart('1x1', area, chart, { w: 0, h: 0 }).mode, 'single')
})

test('divide itens em colunas equilibradas', () => {
  assert.deepEqual(splitColumns(0, 4), [])
  assert.deepEqual(splitColumns(5, 5), [[0, 5]])
  const cols = splitColumns(8, 4)
  assert.equal(cols.length, 2)
  assert.equal(cols[0][0], 0)
  assert.equal(cols[cols.length - 1][1], 8)
})

test('nome do arquivo', () => {
  const d = new Date(2026, 11, 23)
  assert.equal(shareFileNameFor('DIDI', 'PETR4.SA', '4x5', d), 'quant-terminal_DIDI_PETR4.SA_4x5_2026-12-23.png')
  assert.equal(shareFileNameFor('RRG', '', '16x9', d), 'quant-terminal_RRG_16x9_2026-12-23.png')
  assert.equal(shareFileNameFor('GPC', 'DX-Y.NYB', '1x1', d), 'quant-terminal_GPC_DX-Y.NYB_1x1_2026-12-23.png')
})
