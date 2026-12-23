'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { getPrices, type Price } from '../../lib/static'
import { lang } from '../../lib/settings'
import {
  FnScreen,
  Panel,
  Grid,
  Btns,
  Field,
  Loading,
  C,
  nf,
  pf,
  clr,
  dBR,
  isoMinus,
  inputCls,
  inputStyle,
  short,
  useFitH,
  type Col,
} from '../../components/fn/kit'
import BtstChart from '../../components/fn/BtstChart'
import {
  runBacktest,
  normalizeParams,
  BTST_DEFAULTS,
  BTST_STRATEGIES,
} from '../../lib/btst.mjs'
import type { BtstStrategy, BtstTf, BtstMode, BtstTrade, BtstResult } from '../../lib/btst'
import { useUrlState, Q } from '../../hooks/useUrlState'

const L = (en: string, pt: string) => (lang() === 'pt' ? pt : en)

const PERIODS = [
  { v: '1A', l: '1Y', pt: '1A' },
  { v: '2A', l: '2Y', pt: '2A' },
  { v: '5A', l: '5Y', pt: '5A' },
  { v: 'MAX', l: 'Max', pt: 'Máx' },
]

const TFS = [
  { v: 'd', l: 'D', pt: 'D' },
  { v: 'w', l: 'W', pt: 'S' },
]

const MODES = [
  { v: 'long', l: 'Long', pt: 'Long' },
  { v: 'ls', l: 'L/S', pt: 'L/S' },
]

const STRAT_OPTS: { v: BtstStrategy; l: string; pt: string; fullEn: string; fullPt: string }[] = [
  { v: 'sma', l: 'SMA', pt: 'MMS', fullEn: 'SMA Crossover', fullPt: 'Cruzamento MMS' },
  { v: 'didi', l: 'DIDI', pt: 'DIDI', fullEn: 'Didi Index', fullPt: 'Agulhada Didi' },
  { v: 'rsi', l: 'RSI', pt: 'IFR', fullEn: 'RSI Reversion', fullPt: 'Reversão IFR' },
  { v: 'mom', l: 'MOM', pt: 'MOM', fullEn: 'Donchian Breakout', fullPt: 'Breakout Donchian' },
]

const since = (last: string, p: string) => {
  if (p === '1A') return isoMinus(last, 0, 0, 1)
  if (p === '2A') return isoMinus(last, 0, 0, 2)
  if (p === '5A') return isoMinus(last, 0, 0, 5)
  return '0000'
}

/** Codec para ?k=p1,p2[,p3] — string vazia significa padrão da estratégia atual (omitida na URL). */
const K_CODEC: Q.Codec<string> = {
  dec: raw => {
    const parts = raw.split(',').map(x => Number(x.trim()))
    if (parts.length < 2 || parts.length > 3 || parts.some(n => !Number.isInteger(n) || n < 1 || n > 400)) {
      return undefined
    }
    return parts.join(',')
  },
  enc: v => v,
}

function KpiCell({
  label,
  value,
  sub,
  color,
}: {
  label: string
  value: string
  sub?: string
  color?: string
}) {
  return (
    <div className="px-2 py-1 border-r border-b last:border-r-0 min-w-0" style={{ borderColor: C.line, background: C.panel }}>
      <div className="text-[10px] uppercase truncate" style={{ color: C.muted }}>
        {label}
      </div>
      <div className="text-[13px] font-bold leading-tight truncate" style={{ color: color || C.white }}>
        {value}
      </div>
      {sub && (
        <div className="text-[10px] leading-tight truncate" style={{ color: C.muted }}>
          {sub}
        </div>
      )}
    </div>
  )
}

export function BTSTView({ ticker }: { ticker: string }) {
  const [strategy, setStrategy] = useUrlState<BtstStrategy>(
    's',
    BTST_DEFAULTS.strategy as BtstStrategy,
    Q.oneOf(BTST_STRATEGIES as readonly BtstStrategy[]),
  )
  const [period, setPeriod] = useUrlState('p', BTST_DEFAULTS.period, Q.oneOf(PERIODS.map(o => o.v)))
  const [tf, setTf] = useUrlState<BtstTf>('b', BTST_DEFAULTS.tf as BtstTf, Q.oneOf(['d', 'w'] as const))
  const [mode, setMode] = useUrlState<BtstMode>('m', BTST_DEFAULTS.mode as BtstMode, Q.oneOf(['long', 'ls'] as const))
  const [costBps, setCostBps] = useUrlState('c', BTST_DEFAULTS.costBps, Q.int(0, 200))
  const [kRaw, setKRaw] = useUrlState('k', '', K_CODEC)

  const [rows, setRows] = useState<Price[] | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const params = useMemo(() => {
    const parsed = kRaw ? kRaw.split(',').map(Number) : undefined
    return normalizeParams(strategy, parsed)
  }, [strategy, kRaw])

  const updateParam = (idx: number, raw: string) => {
    const next = [...params]
    const n = Math.round(Number(raw))
    if (!Number.isFinite(n) || n < 1) return
    next[idx] = n
    const norm = normalizeParams(strategy, next)
    const def = BTST_DEFAULTS.params[strategy]
    const isDefault = norm.length === def.length && norm.every((v, i) => v === def[i])
    setKRaw(isDefault ? '' : norm.join(','))
  }

  const handleStrategyChange = (next: BtstStrategy) => {
    setStrategy(next)
    setKRaw('')
  }

  useEffect(() => {
    let alive = true
    setRows(null)
    setErr(null)
    getPrices(ticker, undefined, undefined, tf, false)
      .then(r => {
        if (alive) {
          setRows(r)
          setErr(null)
        }
      })
      .catch(e => alive && setErr(String(e?.message || e)))
    return () => {
      alive = false
    }
  }, [ticker, tf])

  const result = useMemo<BtstResult | null>(() => {
    if (!rows?.length) return null
    const from = since(rows[rows.length - 1].time, period)
    return runBacktest(rows, { strategy, from, tf, mode, costBps, params }) as BtstResult | null
  }, [rows, strategy, period, tf, mode, costBps, params])

  const isPt = lang() === 'pt'
  const stratInfo = STRAT_OPTS.find(o => o.v === strategy) || STRAT_OPTS[0]
  const stratLabel = (isPt ? stratInfo.fullPt : stratInfo.fullEn) + ' (' + params.join('/') + ')'

  const title = L('Strategy Backtester', 'Backtest de Estratégias')
  const note = L(
    'Client-side educational backtester comparing rule-based strategies against Buy & Hold on the same asset. Signals are computed on bar close and executed at bar close with zero look-ahead bias, applying the configured round-trip cost (bps) on position turnover. Sharpe and Sortino assume 0% risk-free rate. Educational tool; not investment advice.',
    'Simulador educacional client-side que compara estratégias sistemáticas contra Buy & Hold do mesmo ativo. Os sinais são calculados no fechamento de cada barra e executados no fechamento sem look-ahead bias, descontando o custo configurado (bps) no giro da posição. Sharpe e Sortino consideram taxa livre de risco de 0%. Ferramenta educacional; não é recomendação de investimento.',
  )

  const tableMaxH = useFitH(528, 228)

  const tradeCols: Col<BtstTrade>[] = useMemo(
    () => [
      { k: 'entryTime', label: L('Entry', 'Entrada'), fmt: v => dBR(v) },
      {
        k: 'exitTime',
        label: L('Exit', 'Saída'),
        fmt: (v, r) => (r.open ? dBR(v) + ' *' : dBR(v)),
      },
      {
        k: 'side',
        label: L('Side', 'Lado'),
        align: 'c',
        color: v => (v === 'LONG' ? C.up : C.down),
        fmt: v => (v === 'LONG' ? 'L' : 'S'),
      },
      { k: 'entryPrice', label: L('In Px', 'Entr.'), align: 'r', fmt: v => nf(v, 2) },
      { k: 'exitPrice', label: L('Out Px', 'Saída'), align: 'r', fmt: v => nf(v, 2) },
      {
        k: 'returnPct',
        label: L('Ret %', 'Ret %'),
        align: 'r',
        color: v => clr(v),
        fmt: v => pf(v, 2),
      },
      { k: 'days', label: L('Days', 'Dias'), align: 'r', fmt: v => String(v) },
    ],
    [isPt],
  )

  const paramInputs = () => {
    if (strategy === 'sma') {
      return (
        <>
          <Field label={L('Fast', 'Curta')}>
            <input
              className={inputCls + ' w-11'}
              style={inputStyle}
              type="number"
              min={2}
              max={200}
              value={params[0]}
              onChange={e => updateParam(0, e.target.value)}
            />
          </Field>
          <Field label={L('Slow', 'Longa')}>
            <input
              className={inputCls + ' w-11'}
              style={inputStyle}
              type="number"
              min={3}
              max={400}
              value={params[1]}
              onChange={e => updateParam(1, e.target.value)}
            />
          </Field>
        </>
      )
    }
    if (strategy === 'didi') {
      return (
        <>
          <Field label={L('S', 'C')}>
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={1}
              max={100}
              value={params[0]}
              onChange={e => updateParam(0, e.target.value)}
            />
          </Field>
          <Field label={L('M', 'M')}>
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={2}
              max={150}
              value={params[1]}
              onChange={e => updateParam(1, e.target.value)}
            />
          </Field>
          <Field label={L('L', 'L')}>
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={3}
              max={250}
              value={params[2]}
              onChange={e => updateParam(2, e.target.value)}
            />
          </Field>
        </>
      )
    }
    if (strategy === 'rsi') {
      return (
        <>
          <Field label="N">
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={2}
              max={100}
              value={params[0]}
              onChange={e => updateParam(0, e.target.value)}
            />
          </Field>
          <Field label="OS">
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={5}
              max={49}
              value={params[1]}
              onChange={e => updateParam(1, e.target.value)}
            />
          </Field>
          <Field label="OB">
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={51}
              max={95}
              value={params[2]}
              onChange={e => updateParam(2, e.target.value)}
            />
          </Field>
        </>
      )
    }
    return (
      <>
        <Field label={L('Entry', 'Entr.')}>
          <input
            className={inputCls + ' w-11'}
            style={inputStyle}
            type="number"
            min={2}
            max={250}
            value={params[0]}
            onChange={e => updateParam(0, e.target.value)}
          />
        </Field>
        <Field label={L('Exit', 'Saída')}>
          <input
            className={inputCls + ' w-11'}
            style={inputStyle}
            type="number"
            min={2}
            max={250}
            value={params[1]}
            onChange={e => updateParam(1, e.target.value)}
          />
        </Field>
      </>
    )
  }

  if (!result) {
    return (
      <FnScreen code="BACK" ticker={ticker} title={title}>
        <Loading err={err} />
      </FnScreen>
    )
  }

  const m = result.metrics
  const bh = result.bhMetrics
  const stratOpts = STRAT_OPTS.map(o => ({ v: o.v, l: isPt ? o.pt : o.l }))
  const periodOpts = PERIODS.map(o => ({ v: o.v, l: isPt ? o.pt : o.l }))
  const tfOpts = TFS.map(o => ({ v: o.v, l: isPt ? o.pt : o.l }))
  const modeOpts = MODES.map(o => ({ v: o.v, l: isPt ? o.pt : o.l }))
  const hasOpen = result.trades.some(t => t.open)

  return (
    <FnScreen
      code="BACK"
      ticker={ticker}
      title={title}
      wrap
      deskWrap
      right={
        <>
          <Btns opts={stratOpts} value={strategy} onChange={v => handleStrategyChange(v as BtstStrategy)} />
          <Btns opts={periodOpts} value={period} onChange={setPeriod} />
          <Btns opts={tfOpts} value={tf} onChange={v => setTf(v as BtstTf)} />
          <Btns opts={modeOpts} value={mode} onChange={v => setMode(v as BtstMode)} />
          {paramInputs()}
          <Field label="bps">
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={0}
              max={200}
              value={costBps}
              onChange={e => {
                const n = Math.round(Number(e.target.value))
                if (Number.isFinite(n)) setCostBps(Math.max(0, Math.min(200, n)))
              }}
            />
          </Field>
        </>
      }
      note={note}
    >
      {/* Faixa de KPIs */}
      <div
        className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 border-t border-l mb-2"
        style={{ borderColor: C.line }}
        data-btst-kpis
      >
        <KpiCell
          label={L('Total Return', 'Retorno Total')}
          value={pf(m.totalReturn, 2)}
          sub={'B&H ' + pf(bh.totalReturn, 2)}
          color={clr(m.totalReturn)}
        />
        <KpiCell
          label="CAGR"
          value={pf(m.cagr, 2)}
          sub={'B&H ' + pf(bh.cagr, 2)}
          color={clr(m.cagr)}
        />
        <KpiCell
          label={L('Ann. Vol', 'Vol. Anual')}
          value={pf(m.annVol, 2, false)}
          sub={'B&H ' + pf(bh.annVol, 2, false)}
        />
        <KpiCell
          label="Sharpe"
          value={nf(m.sharpe, 2)}
          sub={'B&H ' + nf(bh.sharpe, 2)}
          color={clr(m.sharpe)}
        />
        <KpiCell
          label="Sortino"
          value={nf(m.sortino, 2)}
          sub={'B&H ' + nf(bh.sortino, 2)}
          color={clr(m.sortino)}
        />
        <KpiCell
          label={L('Max DD', 'DD Máx')}
          value={pf(m.maxDrawdown, 2, false)}
          sub={'B&H ' + pf(bh.maxDrawdown, 2, false)}
          color={m.maxDrawdown != null && m.maxDrawdown < 0 ? C.down : C.text}
        />
        <KpiCell
          label={L('Win Rate', 'Acerto')}
          value={pf(m.winRate, 1, false)}
          sub={L('trades', 'operações')}
          color={m.winRate != null ? (m.winRate >= 50 ? C.up : C.down) : C.text}
        />
        <KpiCell
          label={L('Profit Factor', 'Fator Lucro')}
          value={nf(m.profitFactor, 2)}
          sub={L('gross + / -', 'bruto + / -')}
          color={m.profitFactor != null ? (m.profitFactor >= 1 ? C.up : C.down) : C.text}
        />
        <KpiCell
          label={L('Trades', 'Operações')}
          value={String(m.tradeCount)}
          sub={result.bars + ' ' + L('bars', 'barras')}
        />
      </div>

      {/* Gráfico (Curva de Capital + Drawdown) e Tabela de Operações */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.65fr_1fr] gap-2 min-w-0">
        <Panel
          title={stratLabel + ' × Buy & Hold (' + short(ticker) + ')'}
          right={
            <span className="text-[11px]" style={{ color: C.muted }}>
              {dBR(result.from)} → {dBR(result.to)}
            </span>
          }
        >
          <BtstChart
            result={result}
            tickerLabel={short(ticker)}
            strategyLabel={stratLabel}
            height={540}
          />
        </Panel>

        <Panel
          title={L('Trade Log', 'Registro de Operações')}
          right={
            <span className="text-[11px]" style={{ color: C.muted }}>
              {m.tradeCount} {L('trades', 'ops')}{hasOpen ? ' · * ' + L('open', 'aberta') : ''}
            </span>
          }
        >
          {result.trades.length === 0 ? (
            <div className="p-4 text-[12px]" style={{ color: C.muted }}>
              {L(
                'No trades triggered in this window with the selected parameters.',
                'Nenhuma operação disparada nesta janela com os parâmetros selecionados.',
              )}
            </div>
          ) : (
            <Grid
              cols={tradeCols}
              rows={[...result.trades].reverse()}
              dense
              maxH={tableMaxH}
            />
          )}
        </Panel>
      </div>
    </FnScreen>
  )
}
