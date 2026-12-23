'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { getPrices, type Price } from '../../lib/static'
import { lang } from '../../lib/settings'
import { FnScreen, Btns, Loading, isoMinus, C, MONO, nf, pf, short } from '../../components/fn/kit'
import { VolConeChart, VolRegimeChart, regimeColor, regimeLabel } from '../../components/fn/VolCharts'
import {
  computeVolBundle,
  VOL_DEFAULTS,
  VOL_ESTIMATORS,
  VOL_HORIZONS,
  VOL_WINDOWS,
} from '../../lib/vol.mjs'
import type { VolEstimator, VolHorizon } from '../../lib/vol'
import { useUrlState, Q } from '../../hooks/useUrlState'

const L = (en: string, pt: string) => (lang() === 'pt' ? pt : en)

const HORIZON_OPTS: { v: VolHorizon; en: string; pt: string }[] = [
  { v: '2A', en: '2Y', pt: '2A' },
  { v: '5A', en: '5Y', pt: '5A' },
  { v: '10A', en: '10Y', pt: '10A' },
  { v: 'MAX', en: 'Max', pt: 'Máx' },
]

const EST_OPTS: { v: VolEstimator; en: string; pt: string }[] = [
  { v: 'cc', en: 'Close', pt: 'Close' },
  { v: 'pk', en: 'Parkinson', pt: 'Parkinson' },
  { v: 'gk', en: 'Garman-Klass', pt: 'Garman-Klass' },
]

const sinceHorizon = (last: string, h: VolHorizon): string => {
  if (h === '2A') return isoMinus(last, 0, 0, 2)
  if (h === '5A') return isoMinus(last, 0, 0, 5)
  if (h === '10A') return isoMinus(last, 0, 0, 10)
  return '0000'
}

function estimatorLongName(est: VolEstimator): string {
  if (est === 'pk') return 'Parkinson (H-L)'
  if (est === 'gk') return 'Garman-Klass (OHLC)'
  return 'Close-to-Close'
}

export function VCONEView({ ticker }: { ticker: string }) {
  const isPt = lang() === 'pt'
  const [horizon, setHorizon] = useUrlState<VolHorizon>('h', VOL_DEFAULTS.horizon, Q.oneOf(VOL_HORIZONS))
  const [estimator, setEstimator] = useUrlState<VolEstimator>('e', VOL_DEFAULTS.estimator, Q.oneOf(VOL_ESTIMATORS))
  const [activeWindow, setActiveWindow] = useUrlState<number>('w', VOL_DEFAULTS.window, {
    dec: raw => { const n = Number(raw); return VOL_WINDOWS.includes(n) ? n : undefined },
    enc: v => String(v),
  })
  const [rows, setRows] = useState<Price[] | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setRows(null)
    setErr(null)
    getPrices(ticker, undefined, undefined, 'd', false)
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
  }, [ticker])

  const bundle = useMemo(() => {
    if (!rows?.length) return null
    const from = sinceHorizon(rows[rows.length - 1].time, horizon)
    return computeVolBundle(rows, {
      from,
      estimator,
      activeWindow,
      lambda: VOL_DEFAULTS.lambda,
    })
  }, [rows, horizon, estimator, activeWindow])

  const title = L('Volatility Cone & Regimes', 'Cone e Regimes de Volatilidade')
  const note = L(
    'Annualized realized volatility (252d) across 10d–252d windows with Close-to-Close, Parkinson (High-Low), Garman-Klass (OHLC) and RiskMetrics EWMA (λ=0.94). Regimes are based on historical percentiles of the active window (<P25 Low, P25–P75 Normal, P75–P90 Elevated, >P90 Extreme). Educational tool; not investment advice.',
    'Volatilidade realizada anualizada (252 pregões) em janelas de 10d a 252d com estimadores Close-to-Close, Parkinson (Máxima-Mínima), Garman-Klass (OHLC) e EWMA RiskMetrics (λ=0,94). Regimes definidos pelos percentis históricos da janela ativa (<P25 Baixa, P25–P75 Normal, P75–P90 Elevada, >P90 Extrema). Ferramenta educacional; não é recomendação de investimento.',
  )

  if (!bundle) {
    return (
      <FnScreen code="VCONE" ticker={ticker} title={title} fill>
        <Loading err={err} />
      </FnScreen>
    )
  }

  const { summary, cone, series, thresholds, regimeStats } = bundle
  const regCol = regimeColor(regimeStats.currentRegime)
  const termLbl =
    summary.termStructure === 'inverted'
      ? L('Inverted', 'Invertida')
      : summary.termStructure === 'contango'
        ? 'Contango'
        : summary.termStructure === 'flat'
          ? L('Flat', 'Neutra')
          : '—'
  const termCol =
    summary.termStructure === 'inverted'
      ? C.down
      : summary.termStructure === 'contango'
        ? C.up
        : C.text

  return (
    <FnScreen
      code="VCONE"
      ticker={ticker}
      title={title}
      fill
      wrap
      right={
        <>
          <Btns
            opts={HORIZON_OPTS.map(o => ({ v: o.v, l: isPt ? o.pt : o.en }))}
            value={horizon}
            onChange={v => setHorizon(v as VolHorizon)}
          />
          <Btns
            opts={EST_OPTS.map(o => ({ v: o.v, l: isPt ? o.pt : o.en }))}
            value={estimator}
            onChange={v => setEstimator(v as VolEstimator)}
          />
          <Btns
            opts={VOL_WINDOWS.map(w => ({ v: w, l: w + 'd' }))}
            value={activeWindow}
            onChange={v => setActiveWindow(Number(v))}
          />
        </>
      }
      note={note}
    >
      <div className="lg:flex-1 lg:min-h-0 flex flex-col gap-2" style={{ fontFamily: MONO }}>
        <div className="shrink-0 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
          <div className="border px-2 py-1" style={{ borderColor: C.line, background: C.panel }}>
            <div className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>
              {'Regime (' + activeWindow + 'd)'}
            </div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-[14px] font-bold uppercase" style={{ color: regCol }}>
                {regimeLabel(regimeStats.currentRegime, isPt)}
              </span>
              <span className="text-[11px]" style={{ color: C.muted }}>
                {summary.currentPercentile != null ? 'P' + nf(summary.currentPercentile, 0) : '—'}
              </span>
            </div>
          </div>

          <div className="border px-2 py-1" style={{ borderColor: C.line, background: C.panel }}>
            <div className="text-[10px] uppercase tracking-wider truncate" style={{ color: C.muted }}>
              {'Vol ' + activeWindow + 'd · ' + summary.effectiveEstimator.toUpperCase()}
            </div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-[14px] font-bold" style={{ color: C.amber }}>
                {summary.currentVol != null ? nf(summary.currentVol, 2) + '%' : '—'}
              </span>
              <span
                className="text-[10px]"
                style={{
                  color:
                    summary.currentDeltaVsMedian == null
                      ? C.muted
                      : summary.currentDeltaVsMedian > 0
                        ? C.down
                        : C.up,
                }}
              >
                {summary.currentDeltaVsMedian != null
                  ? (summary.currentDeltaVsMedian > 0 ? '+' : '') + nf(summary.currentDeltaVsMedian, 1) + 'pp'
                  : '—'}
              </span>
            </div>
          </div>

          <div className="border px-2 py-1" style={{ borderColor: C.line, background: C.panel }}>
            <div className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>
              EWMA (λ=0.94)
            </div>
            <div className="text-[14px] font-bold mt-0.5" style={{ color: C.cyan }}>
              {summary.ewmaCurrent != null ? nf(summary.ewmaCurrent, 2) + '%' : '—'}
            </div>
          </div>

          <div className="border px-2 py-1" style={{ borderColor: C.line, background: C.panel }}>
            <div className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>
              Parkinson {activeWindow}d
            </div>
            <div className="text-[14px] font-bold mt-0.5" style={{ color: summary.pkCurrent != null ? C.text : C.muted }}>
              {summary.pkCurrent != null ? nf(summary.pkCurrent, 2) + '%' : '—'}
            </div>
          </div>

          <div className="border px-2 py-1" style={{ borderColor: C.line, background: C.panel }}>
            <div className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>
              Garman-Klass {activeWindow}d
            </div>
            <div className="text-[14px] font-bold mt-0.5" style={{ color: summary.gkCurrent != null ? C.text : C.muted }}>
              {summary.gkCurrent != null ? nf(summary.gkCurrent, 2) + '%' : '—'}
            </div>
          </div>

          <div className="border px-2 py-1" style={{ borderColor: C.line, background: C.panel }}>
            <div className="text-[10px] uppercase tracking-wider" style={{ color: C.muted }}>
              {L('Term (21d/252d)', 'Estrutura (21/252)')}
            </div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-[14px] font-bold" style={{ color: termCol }}>
                {summary.termRatio != null ? nf(summary.termRatio, 2) + '×' : '—'}
              </span>
              <span className="text-[10px]" style={{ color: C.muted }}>
                {termLbl}
              </span>
            </div>
          </div>
        </div>

        {summary.ohlcFallback && (
          <div
            className="shrink-0 border px-2 py-1 text-[11px]"
            style={{ borderColor: C.amberDim, background: C.panel2, color: C.amber }}
          >
            {L(
              short(ticker) + ' lacks valid intraday High/Low/Open bars; Parkinson and Garman-Klass show "—" and the cone/regimes fall back to Close-to-Close.',
              short(ticker) + ' não possui barras OHLC válidas; Parkinson e Garman-Klass exibem "—" e o cone/regimes usam Close-to-Close como fallback.',
            )}
          </div>
        )}

        <div className="lg:flex-1 lg:min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-2">
          <div className="lg:col-span-5 flex flex-col gap-2 lg:min-h-0">
            <div
              className="border lg:flex-1 lg:min-h-0 flex flex-col"
              style={{ borderColor: C.line, background: C.panel }}
            >
              <div
                className="shrink-0 flex items-center px-2 py-[3px] text-[12px] font-bold border-b"
                style={{ color: C.amber, borderColor: C.line, background: C.panel2 }}
              >
                <span className="truncate">{L('Volatility Cone', 'Cone de Volatilidade')}</span>
                <span className="ml-auto pl-2 text-[10px] font-normal truncate" style={{ color: C.muted }}>
                  {estimatorLongName(summary.effectiveEstimator)} · {HORIZON_OPTS.find(o => o.v === horizon)?.[isPt ? 'pt' : 'en'] || horizon}
                </span>
              </div>
              <div className="lg:flex-1 lg:min-h-0">
                <VolConeChart cone={cone} activeWindow={activeWindow} onSelectWindow={setActiveWindow} />
              </div>
            </div>

            <div className="shrink-0 border" style={{ borderColor: C.line, background: C.panel }}>
              <div
                className="flex items-center px-2 py-[3px] text-[12px] font-bold border-b"
                style={{ color: C.amber, borderColor: C.line, background: C.panel2 }}
              >
                <span>{L('Historical Percentiles (%)', 'Percentis Históricos (%)')}</span>
                <span className="ml-auto text-[10px] font-normal" style={{ color: C.muted }}>
                  {L('Click row = active', 'Clique = janela')}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[10px] sm:text-[11px]">
                  <thead>
                    <tr style={{ background: C.panel2, color: C.amber }}>
                      <th className="px-1 sm:px-1.5 py-[3px] text-left font-normal border-b" style={{ borderColor: C.line }}>
                        {L('Win', 'Jan')}
                      </th>
                      <th className="px-1 sm:px-1.5 py-[3px] text-right font-normal border-b" style={{ borderColor: C.line }}>Min</th>
                      <th className="px-1 sm:px-1.5 py-[3px] text-right font-normal border-b" style={{ borderColor: C.line }}>P10</th>
                      <th className="px-1 sm:px-1.5 py-[3px] text-right font-normal border-b" style={{ borderColor: C.line }}>P25</th>
                      <th className="px-1 sm:px-1.5 py-[3px] text-right font-normal border-b" style={{ borderColor: C.line }}>P50</th>
                      <th className="px-1 sm:px-1.5 py-[3px] text-right font-normal border-b" style={{ borderColor: C.line }}>P75</th>
                      <th className="px-1 sm:px-1.5 py-[3px] text-right font-normal border-b" style={{ borderColor: C.line }}>P90</th>
                      <th className="px-1 sm:px-1.5 py-[3px] text-right font-normal border-b" style={{ borderColor: C.line }}>Max</th>
                      <th className="px-1 sm:px-1.5 py-[3px] text-right font-normal border-b" style={{ borderColor: C.line }}>
                        {L('Cur', 'Atual')}
                      </th>
                      <th className="px-1 sm:px-1.5 py-[3px] text-right font-normal border-b" style={{ borderColor: C.line }}>
                        {L('Pct', 'Pct')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {cone.map(row => {
                      const isAct = row.window === activeWindow
                      const pctCol =
                        row.percentileRank == null
                          ? C.muted
                          : row.percentileRank > 90
                            ? C.down
                            : row.percentileRank > 75
                              ? C.amber
                              : row.percentileRank < 25
                                ? C.up
                                : C.cyan
                      return (
                        <tr
                          key={row.window}
                          onClick={() => setActiveWindow(row.window)}
                          className="cursor-pointer hover:bg-[#1b1b1b]"
                          style={{
                            background: isAct ? 'rgba(255,160,40,0.12)' : 'transparent',
                            borderBottom: '1px solid ' + C.line,
                          }}
                        >
                          <td className="px-1 sm:px-1.5 py-[2.5px] font-bold" style={{ color: isAct ? C.amber : C.white }}>
                            {row.window}d
                          </td>
                          <td className="px-1 sm:px-1.5 py-[2.5px] text-right" style={{ color: C.muted }}>{nf(row.min, 1)}</td>
                          <td className="px-1 sm:px-1.5 py-[2.5px] text-right" style={{ color: C.muted }}>{nf(row.p10, 1)}</td>
                          <td className="px-1 sm:px-1.5 py-[2.5px] text-right" style={{ color: C.up }}>{nf(row.p25, 1)}</td>
                          <td className="px-1 sm:px-1.5 py-[2.5px] text-right font-bold" style={{ color: C.text }}>{nf(row.p50, 1)}</td>
                          <td className="px-1 sm:px-1.5 py-[2.5px] text-right" style={{ color: C.amber }}>{nf(row.p75, 1)}</td>
                          <td className="px-1 sm:px-1.5 py-[2.5px] text-right" style={{ color: C.down }}>{nf(row.p90, 1)}</td>
                          <td className="px-1 sm:px-1.5 py-[2.5px] text-right" style={{ color: C.muted }}>{nf(row.max, 1)}</td>
                          <td className="px-1 sm:px-1.5 py-[2.5px] text-right font-bold" style={{ color: C.amber }}>{nf(row.current, 1)}</td>
                          <td className="px-1 sm:px-1.5 py-[2.5px] text-right font-bold" style={{ color: pctCol }}>
                            {row.percentileRank != null ? nf(row.percentileRank, 0) + '%' : '—'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col gap-2 lg:min-h-0">
            <div
              className="border lg:flex-1 lg:min-h-0 flex flex-col"
              style={{ borderColor: C.line, background: C.panel }}
            >
              <div
                className="shrink-0 flex items-center px-2 py-[3px] text-[12px] font-bold border-b"
                style={{ color: C.amber, borderColor: C.line, background: C.panel2 }}
              >
                <span className="truncate">
                  {L('Rolling Volatility & Regimes', 'Volatilidade Móvel e Regimes')}
                </span>
                <span className="ml-auto pl-2 text-[10px] font-normal truncate" style={{ color: C.muted }}>
                  {L('Thresholds: ' + activeWindow + 'd', 'Limiares: ' + activeWindow + 'd')} · P25 {nf(thresholds.p25, 1)}% · P75 {nf(thresholds.p75, 1)}% · P90 {nf(thresholds.p90, 1)}%
                </span>
              </div>
              <div className="lg:flex-1 lg:min-h-0">
                <VolRegimeChart series={series} thresholds={thresholds} activeWindow={activeWindow} />
              </div>
            </div>

            <div className="shrink-0 border px-2 py-1.5" style={{ borderColor: C.line, background: C.panel }}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] mb-1">
                <span className="font-bold uppercase" style={{ color: C.amber }}>
                  {L('Regime Mix (' + activeWindow + 'd · ' + regimeStats.totalDays + 'd)', 'Distribuição de Regimes (' + activeWindow + 'd · ' + regimeStats.totalDays + 'd)')}
                </span>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span style={{ color: C.up }}>
                    ● {L('Low', 'Baixa')} {pf(regimeStats.pcts.low, 1, false)}
                  </span>
                  <span style={{ color: C.cyan }}>
                    ● Normal {pf(regimeStats.pcts.normal, 1, false)}
                  </span>
                  <span style={{ color: C.amber }}>
                    ● {L('Elevated', 'Elevada')} {pf(regimeStats.pcts.elevated, 1, false)}
                  </span>
                  <span style={{ color: C.down }}>
                    ● {L('Extreme', 'Extrema')} {pf(regimeStats.pcts.extreme, 1, false)}
                  </span>
                </div>
              </div>
              <div className="w-full h-2 flex overflow-hidden border" style={{ borderColor: C.line }}>
                <div style={{ width: regimeStats.pcts.low + '%', background: C.up }} title="Low" />
                <div style={{ width: regimeStats.pcts.normal + '%', background: C.cyan }} title="Normal" />
                <div style={{ width: regimeStats.pcts.elevated + '%', background: C.amber }} title="Elevated" />
                <div style={{ width: regimeStats.pcts.extreme + '%', background: C.down }} title="Extreme" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </FnScreen>
  )
}
