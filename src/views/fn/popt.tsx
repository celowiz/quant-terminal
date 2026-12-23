'use client'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { getPrices, type Price } from '../../lib/static'
import { lang } from '../../lib/settings'
import { tc } from '../../lib/themeRuntime'
import {
  C,
  FnScreen,
  Btns,
  Field,
  Loading,
  isoMinus,
  inputCls,
  inputStyle,
  nf,
  pf,
  clr,
  short,
} from '../../components/fn/kit'
import { TickerPicker } from '../../components/fn/TickerPicker'
import { FrontierChart, CumReturnChart, CorrMatrix, MODEL_META } from '../../components/fn/PoptCharts'
import {
  POPT_DEFAULTS,
  POPT_PRESETS,
  computePortfolioOptimization,
  type PoptHorizon,
  type PoptModelKey,
  type PoptViewTab,
} from '../../lib/port.mjs'
import { useUrlState, Q } from '../../hooks/useUrlState'

const L = (en: string, pt: string) => (lang() === 'pt' ? pt : en)

const HORIZONS: { v: PoptHorizon; en: string; pt: string; years: number }[] = [
  { v: '1A', en: '1Y', pt: '1A', years: 1 },
  { v: '2A', en: '2Y', pt: '2A', years: 2 },
  { v: '3A', en: '3Y', pt: '3A', years: 3 },
  { v: '5A', en: '5Y', pt: '5A', years: 5 },
]

const MODELS: PoptModelKey[] = ['ms', 'mv', 'rp', 'eq']
const BENCH_SUGGESTIONS = ['SPY', '^BVSP', '^GSPC', 'QQQ', 'TLT', 'BOVA11.SA', 'IVVB11.SA']
const TICKER_ITEM = Q.text(/^[A-Za-z0-9._^=-]{1,18}$/)
const TICKERS_CODEC: Q.Codec<string[]> = {
  dec: raw => {
    const arr = Q.list(TICKER_ITEM, 15, 3).dec(raw)
    if (!arr) return undefined
    const uniq = Array.from(new Set(arr.map(s => s.toUpperCase())))
    return uniq.length >= 3 && uniq.length <= 15 ? uniq : undefined
  },
  enc: v => v.join(','),
}

export function POPTView() {
  const [tickers, setTickers] = useUrlState<string[]>('t', POPT_DEFAULTS.tickers, TICKERS_CODEC)
  const [horizon, setHorizon] = useUrlState<PoptHorizon>('p', POPT_DEFAULTS.horizon, Q.oneOf(['1A', '2A', '3A', '5A'] as const))
  const [model, setModel] = useUrlState<PoptModelKey>('m', POPT_DEFAULTS.model, Q.oneOf(['ms', 'mv', 'rp', 'eq'] as const))
  const [rfPct, setRfPct] = useUrlState<number>('rf', POPT_DEFAULTS.rf, Q.num(0, 50))
  const [benchmark, setBenchmark] = useUrlState<string>('bm', POPT_DEFAULTS.benchmark, TICKER_ITEM)
  const [tab, setTab] = useUrlState<PoptViewTab>('v', POPT_DEFAULTS.view, Q.oneOf(['perf', 'corr'] as const))

  const cacheRef = useRef<Map<string, Price[]>>(new Map())
  const [priceMap, setPriceMap] = useState<Record<string, Price[]>>({})
  const [loading, setLoading] = useState<boolean>(true)
  const [err, setErr] = useState<string | null>(null)

  const neededTickers = useMemo(() => {
    const s = new Set<string>(tickers)
    if (benchmark) s.add(benchmark)
    return Array.from(s)
  }, [tickers, benchmark])

  useEffect(() => {
    let alive = true
    const missing = neededTickers.filter(tk => !cacheRef.current.has(tk))
    if (!missing.length) {
      const snap: Record<string, Price[]> = {}
      for (const tk of neededTickers) snap[tk] = cacheRef.current.get(tk)!
      setPriceMap(snap)
      setLoading(false)
      setErr(null)
      return
    }
    setLoading(true)
    setErr(null)
    Promise.all(
      missing.map(tk =>
        getPrices(tk, undefined, undefined, 'd', false)
          .then(rows => ({ tk, rows, error: null as string | null }))
          .catch(e => ({ tk, rows: [] as Price[], error: String(e?.message || e) })),
      ),
    ).then(results => {
      if (!alive) return
      const failed: string[] = []
      for (const r of results) {
        if (r.rows.length) cacheRef.current.set(r.tk, r.rows)
        else failed.push(r.tk)
      }
      const snap: Record<string, Price[]> = {}
      for (const tk of neededTickers) {
        const rows = cacheRef.current.get(tk)
        if (rows) snap[tk] = rows
      }
      setPriceMap(snap)
      setLoading(false)
      if (failed.length && tickers.some(tk => failed.includes(tk))) {
        setErr(L('Could not load prices for: ', 'Não foi possível carregar preços de: ') + failed.join(', '))
      }
    })
    return () => { alive = false }
  }, [neededTickers, tickers])

  const result = useMemo(() => {
    const seriesList = tickers.map(tk => priceMap[tk])
    if (seriesList.some(s => !s || s.length < 30)) return null
    const latestEnd = seriesList.reduce((acc, s) => {
      const last = s![s!.length - 1].time
      return !acc || last < acc ? last : acc
    }, '')
    const yrs = HORIZONS.find(h => h.v === horizon)?.years ?? 2
    const fromDate = isoMinus(latestEnd, 0, 0, yrs)
    const benchRows = benchmark ? priceMap[benchmark] || null : null
    return computePortfolioOptimization({
      tickers,
      seriesList: seriesList as Price[][],
      benchRows,
      fromDate,
      rfPct,
    })
  }, [tickers, priceMap, horizon, benchmark, rfPct])

  const addTicker = (tk: string) => {
    const up = tk.toUpperCase()
    if (tickers.includes(up) || tickers.length >= 15) return
    setTickers([...tickers, up])
  }

  const removeTicker = (tk: string) => {
    if (tickers.length <= 3) return
    setTickers(tickers.filter(x => x !== tk))
  }

  const applyPreset = (id: string) => {
    const p = POPT_PRESETS.find(x => x.id === id)
    if (!p) return
    setTickers(p.tickers)
    setBenchmark(p.benchmark)
    setRfPct(p.rf)
  }

  const activePresetId = useMemo(() => {
    const cur = tickers.join(',')
    return POPT_PRESETS.find(p => p.tickers.join(',') === cur)?.id || null
  }, [tickers])

  const horizonOpts = HORIZONS.map(h => ({ v: h.v, l: lang() === 'pt' ? h.pt : h.en }))
  const title = L('Portfolio Optimizer', 'Otimizador de carteira')
  const note = L(
    'Long-only portfolio optimization (weights >= 0 summing to 100%) using daily historical returns over the selected horizon, annualized (x252). Computes the Markowitz Efficient Frontier, Global Minimum Variance, Maximum Sharpe, Equal Risk Contribution (Risk Parity), and Equal Weight (1/N) baseline. Historical performance assumes monthly rebalancing without transaction costs, taxes, or slippage. Educational analysis only; not investment advice.',
    'Otimização de carteira comprada (pesos >= 0 somando 100%) sobre retornos diários históricos no horizonte selecionado, anualizados (x252). Calcula a Fronteira Eficiente de Markowitz, Mínima Variância Global, Máximo Índice de Sharpe, Paridade de Risco (Risk Parity) e a referência Pesos Iguais (1/N). A simulação histórica adota rebalanceamento mensal sem custos operacionais, impostos ou slippage. Ferramenta educacional; não é recomendação de investimento.',
  )

  const right = (
    <>
      <Btns opts={horizonOpts} value={horizon} onChange={v => setHorizon(v as PoptHorizon)} />
      <Field label="Rf%">
        <input
          aria-label={L('Risk-free rate %', 'Taxa livre de risco %')}
          className={inputCls + ' w-14 text-right'}
          style={inputStyle}
          type="number"
          min={0}
          max={50}
          step={0.25}
          value={rfPct}
          onChange={e => {
            const v = Number(e.target.value)
            if (Number.isFinite(v) && v >= 0 && v <= 50) setRfPct(v)
          }}
        />
      </Field>
      <Field label={L('Bench', 'Ref.')}>
        <TickerPicker
          value={benchmark}
          onChange={tk => setBenchmark(tk.toUpperCase())}
          label={L('Benchmark', 'Benchmark')}
          suggested={BENCH_SUGGESTIONS}
        />
      </Field>
    </>
  )

  const activeModel = result ? result.models[model] : null
  const activeMeta = MODEL_META[model]

  return (
    <FnScreen code="POPT" title={title} fill wrap deskWrap right={right} note={note} asOf={result?.to}>
      {!result ? (
        <Loading err={err || (!loading ? L('Not enough overlapping history for these tickers (minimum 30 common trading days).', 'Histórico em comum insuficiente para estes ativos (mínimo de 30 pregões simultâneos).') : null)} />
      ) : (
        <div className="flex flex-col gap-2 lg:flex-1 lg:min-h-0 lg:grid lg:grid-cols-[370px_1fr] lg:overflow-hidden">
          {/* LEFT COLUMN: Presets + Universe + Model Selector + KPIs + Allocation Table */}
          <div className="flex flex-col gap-1.5 lg:min-h-0 lg:overflow-hidden">
            {/* Universe & Presets Panel */}
            <div className="border shrink-0" style={{ borderColor: C.line, background: C.panel }}>
              <div
                className="flex items-center justify-between px-2 py-[3px] text-[11px] font-bold border-b"
                style={{ color: C.amber, borderColor: C.line, background: C.panel2 }}
              >
                <span>{L('Assets & Presets', 'Ativos e Presets')}</span>
                <span className="font-normal" style={{ color: C.muted }}>
                  {tickers.length}/15 · {result.obs} {L('days', 'dias')}
                </span>
              </div>
              <div className="p-1.5 flex flex-col gap-1.5">
                <div className="flex flex-wrap gap-1">
                  {POPT_PRESETS.map(p => {
                    const active = activePresetId === p.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p.id)}
                        className="px-1.5 py-[1px] text-[10.5px] border cursor-pointer"
                        style={{
                          borderColor: active ? C.amber : C.line,
                          color: active ? tc('#000') : C.text,
                          background: active ? C.amber : 'transparent',
                        }}
                      >
                        {L(p.en, p.pt)}
                      </button>
                    )
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {tickers.map(tk => (
                    <span
                      key={tk}
                      className="inline-flex items-center gap-1 px-1.5 py-[1px] text-[11px] border"
                      style={{ borderColor: C.line, background: C.panel2, color: C.amber }}
                    >
                      {short(tk)}
                      {tickers.length > 3 && (
                        <button
                          type="button"
                          aria-label={'Remove ' + tk}
                          onClick={() => removeTicker(tk)}
                          className="cursor-pointer leading-none hover:opacity-100 opacity-75"
                          style={{ color: C.down }}
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                  {tickers.length < 15 && (
                    <TickerPicker
                      value={null}
                      onChange={addTicker}
                      label={L('Add asset', 'Adicionar ativo')}
                      addText={L('+ Add', '+ Ativo')}
                      exclude={tickers}
                      suggested={['SPY', 'QQQ', 'TLT', 'GC=F', 'EEM', 'EWZ', 'PETR4.SA', 'VALE3.SA', 'ITUB4.SA', 'WEGE3.SA']}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Model Selector & Key Stats */}
            <div className="border shrink-0" style={{ borderColor: C.line, background: C.panel }}>
              <div className="grid grid-cols-4 border-b" style={{ borderColor: C.line, background: C.panel2 }}>
                {MODELS.map(k => {
                  const meta = MODEL_META[k]
                  const active = model === k
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setModel(k)}
                      className="px-1 py-1 text-[10.5px] font-bold border-r last:border-r-0 cursor-pointer truncate"
                      style={{
                        borderColor: C.line,
                        color: active ? tc('#000') : meta.color,
                        background: active ? meta.color : 'transparent',
                      }}
                    >
                      {L(meta.shortEn, meta.shortPt)}
                    </button>
                  )
                })}
              </div>

              {activeModel && (
                <div className="grid grid-cols-5 divide-x text-center" style={{ borderColor: C.line }}>
                  <div className="px-1 py-1" style={{ borderColor: C.line }}>
                    <div className="text-[9.5px]" style={{ color: C.muted }}>{L('Exp. Ret', 'Ret. Esp')}</div>
                    <div className="text-[12px] font-bold tabular-nums" style={{ color: clr(activeModel.ret) }}>
                      {pf(activeModel.ret * 100, 1)}
                    </div>
                  </div>
                  <div className="px-1 py-1" style={{ borderColor: C.line }}>
                    <div className="text-[9.5px]" style={{ color: C.muted }}>{L('Vol', 'Vol')}</div>
                    <div className="text-[12px] font-bold tabular-nums" style={{ color: C.white }}>
                      {nf(activeModel.vol * 100, 1)}%
                    </div>
                  </div>
                  <div className="px-1 py-1" style={{ borderColor: C.line }}>
                    <div className="text-[9.5px]" style={{ color: C.muted }}>Sharpe</div>
                    <div className="text-[12px] font-bold tabular-nums" style={{ color: activeMeta.color }}>
                      {nf(activeModel.sharpe, 2)}
                    </div>
                  </div>
                  <div className="px-1 py-1" style={{ borderColor: C.line }}>
                    <div className="text-[9.5px]" style={{ color: C.muted }}>{L('Max DD', 'DD Máx')}</div>
                    <div className="text-[12px] font-bold tabular-nums" style={{ color: C.down }}>
                      {pf(activeModel.mdd, 1)}
                    </div>
                  </div>
                  <div className="px-1 py-1" style={{ borderColor: C.line }}>
                    <div className="text-[9.5px]" style={{ color: C.muted }}>{L('Div. R', 'Divers.')}</div>
                    <div className="text-[12px] font-bold tabular-nums" style={{ color: C.cyan }}>
                      {nf(activeModel.divRatio, 2)}x
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Allocation Weights & Risk Contributions Table */}
            <div className="border flex flex-col lg:flex-1 lg:min-h-0" style={{ borderColor: C.line, background: C.panel }}>
              <div
                className="flex items-center justify-between px-2 py-[3px] text-[11px] font-bold border-b shrink-0"
                style={{ color: C.amber, borderColor: C.line, background: C.panel2 }}
              >
                <span>{L('Allocation', 'Alocação')} — {L(activeMeta.en, activeMeta.pt)}</span>
                <span className="font-normal text-[10px]" style={{ color: C.muted }}>
                  {result.from} → {result.to}
                </span>
              </div>
              <div className="overflow-y-auto flex-1 min-h-0">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="sticky top-0" style={{ background: C.panel }}>
                    <tr className="border-b" style={{ borderColor: C.line, color: C.muted }}>
                      <th className="px-2 py-1 text-left font-normal">{L('Asset', 'Ativo')}</th>
                      <th className="px-1.5 py-1 text-right font-normal">{L('Weight', 'Peso')}</th>
                      <th className="px-1.5 py-1 text-right font-normal">{L('Risk %', 'Risco %')}</th>
                      <th className="px-1.5 py-1 text-right font-normal">{L('Ret', 'Ret')}</th>
                      <th className="px-2 py-1 text-right font-normal">{L('Vol', 'Vol')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeModel &&
                      result.tickers.map((tk, i) => {
                        const wPct = activeModel.weights[i] * 100
                        const rcPct = activeModel.riskContrib[i] * 100
                        const aRet = result.mu[i] * 100
                        const aVol = result.vols[i] * 100
                        return (
                          <tr key={tk} className="border-t" style={{ borderColor: tc('#1b1b1b') }}>
                            <td className="px-2 py-1 font-bold whitespace-nowrap" style={{ color: wPct > 0.5 ? C.amber : C.muted }}>
                              {short(tk)}
                            </td>
                            <td className="px-1.5 py-1 text-right tabular-nums">
                              <div className="flex items-center justify-end gap-1.5">
                                <div className="w-14 h-2 overflow-hidden" style={{ background: tc('#1a1a1a') }}>
                                  <div
                                    className="h-full"
                                    style={{ width: Math.min(100, wPct).toFixed(1) + '%', background: activeMeta.color }}
                                  />
                                </div>
                                <span style={{ color: wPct > 0.5 ? C.white : C.muted }}>{nf(wPct, 1)}%</span>
                              </div>
                            </td>
                            <td className="px-1.5 py-1 text-right tabular-nums" style={{ color: C.text }}>
                              {nf(rcPct, 1)}%
                            </td>
                            <td className="px-1.5 py-1 text-right tabular-nums" style={{ color: clr(aRet) }}>
                              {pf(aRet, 1)}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums" style={{ color: C.muted }}>
                              {nf(aVol, 1)}%
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Efficient Frontier (top) + Cumulative Return / Correlation Matrix (bottom) */}
          <div className="flex flex-col gap-1.5 lg:min-h-0 lg:overflow-hidden">
            {/* Efficient Frontier Panel */}
            <div
              className="border flex flex-col h-[225px] lg:h-auto lg:flex-[54] lg:min-h-0"
              style={{ borderColor: C.line, background: C.panel }}
            >
              <div
                className="flex items-center justify-between px-2 py-[3px] text-[11px] font-bold border-b shrink-0"
                style={{ color: C.amber, borderColor: C.line, background: C.panel2 }}
              >
                <span>{L('Efficient Frontier (Risk vs Return)', 'Fronteira Eficiente (Risco × Retorno)')}</span>
                <span className="font-normal text-[10.5px]" style={{ color: C.muted }}>
                  Rf = {nf(rfPct, 2)}%<span className="hidden sm:inline"> · {L('Click marker to select', 'Clique no marcador para selecionar')}</span>
                </span>
              </div>
              <div className="flex-1 min-h-0 p-1">
                <FrontierChart data={result} selected={model} onSelect={setModel} />
              </div>
            </div>

            {/* Bottom Panel: Tabbed Cumulative Return & Correlation Matrix */}
            <div
              className="border flex flex-col min-h-[210px] lg:min-h-0 lg:flex-[46]"
              style={{ borderColor: C.line, background: C.panel }}
            >
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-2 py-[3px] text-[11px] border-b shrink-0"
                style={{ borderColor: C.line, background: C.panel2 }}
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setTab('perf')}
                    className="px-2 py-[1px] text-[11px] font-bold border cursor-pointer"
                    style={{
                      borderColor: tab === 'perf' ? C.amber : C.line,
                      color: tab === 'perf' ? tc('#000') : C.text,
                      background: tab === 'perf' ? C.amber : 'transparent',
                    }}
                  >
                    {L('Cumulative Return (Base 100)', 'Retorno Acumulado (Base 100)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('corr')}
                    className="px-2 py-[1px] text-[11px] font-bold border cursor-pointer"
                    style={{
                      borderColor: tab === 'corr' ? C.amber : C.line,
                      color: tab === 'corr' ? tc('#000') : C.text,
                      background: tab === 'corr' ? C.amber : 'transparent',
                    }}
                  >
                    {L('Correlation Matrix', 'Matriz de Correlação')}
                  </button>
                </div>

                {tab === 'perf' && activeModel && (
                  <div className="flex flex-wrap items-center gap-x-3 text-[10.5px]">
                    <span style={{ color: activeMeta.color }}>
                      ● {L(activeMeta.shortEn, activeMeta.shortPt)} {pf(activeModel.totalReturn, 1)}
                    </span>
                    {model !== 'eq' && (
                      <span style={{ color: C.cyan }}>
                        ┄ 1/N {pf(result.models.eq.totalReturn, 1)}
                      </span>
                    )}
                    {result.benchmark && (
                      <span style={{ color: C.muted }}>
                        — {short(benchmark)} {pf(result.benchmark.totalReturn, 1)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex-1 min-h-0 p-1">
                {tab === 'perf' ? (
                  <CumReturnChart data={result} selected={model} benchmarkTicker={benchmark} />
                ) : (
                  <CorrMatrix tickers={result.tickers} corr={result.corr} />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </FnScreen>
  )
}
