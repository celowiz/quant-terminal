'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { getPrices, type Price } from '../../lib/static'
import { lang } from '../../lib/settings'
import { FnScreen, Btns, Field, Loading, isoMinus, inputCls, inputStyle, short } from '../../components/fn/kit'
import DidiChart from '../../components/fn/DidiChart'
import { computeDidiBundle, DIDI_DEFAULTS } from '../../lib/didi.mjs'
import { useUrlState, Q } from '../../hooks/useUrlState'

const L = (en: string, pt: string) => (lang() === 'pt' ? pt : en)

const PERIODS = [
  { v: '3M', l: '3M' },
  { v: '6M', l: '6M' },
  { v: 'YTD', l: 'YTD' },
  { v: '1A', l: '1Y', pt: '1A' },
  { v: '2A', l: '2Y', pt: '2A' },
  { v: '5A', l: '5Y', pt: '5A' },
  { v: 'MAX', l: 'Max', pt: 'Máx' },
]

const TFS = [
  { v: 'd', l: 'D', pt: 'D' },
  { v: 'w', l: 'W', pt: 'S' },
  { v: 'm', l: 'M', pt: 'M' },
]

const since = (last: string, p: string) => {
  if (p === '3M') return isoMinus(last, 0, 3)
  if (p === '6M') return isoMinus(last, 0, 6)
  if (p === 'YTD') return last.slice(0, 4) + '-01-01'
  if (p === '1A') return isoMinus(last, 0, 0, 1)
  if (p === '2A') return isoMinus(last, 0, 0, 2)
  if (p === '5A') return isoMinus(last, 0, 0, 5)
  return '0000'
}

/** ?d=curta,média,longa (padrão 3,8,20 — omitido na URL quando igual ao padrão) */
const DIDI_P: Q.Codec<{ s: number; m: number; l: number }> = {
  dec: raw => {
    const v = Q.list(Q.int(1, 200), 3, 3).dec(raw)
    return v ? { s: v[0], m: v[1], l: v[2] } : undefined
  },
  enc: v => [v.s, v.m, v.l].join(','),
}

export function DIDIView({ ticker }: { ticker: string }) {
  const [period, setPeriod] = useUrlState('p', '1A', Q.oneOf(PERIODS.map(o => o.v)))
  const [tf, setTf] = useUrlState<'d' | 'w' | 'm'>('b', 'd', Q.oneOf(['d', 'w', 'm'] as const))
  const [didiP, setDidiP] = useUrlState(
    'd',
    { s: DIDI_DEFAULTS.short, m: DIDI_DEFAULTS.mid, l: DIDI_DEFAULTS.long },
    DIDI_P,
  )
  const [rows, setRows] = useState<Price[] | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setRows(null)
    setErr(null)
    // Carrega o histórico completo (recent = false) para aquecer a MA200 mesmo em 1A;
    // em semanal/mensal aproveita o histórico longo (prices/h/w|m/).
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

  const bundle = useMemo(() => {
    if (!rows?.length) return null
    const from = since(rows[rows.length - 1].time, period)
    return computeDidiBundle(rows, {
      from,
      shortP: didiP.s,
      midP: didiP.m,
      longP: didiP.l,
      trixP: DIDI_DEFAULTS.trixPeriod,
      trixSig: DIDI_DEFAULTS.trixSignal,
      rsiP: DIDI_DEFAULTS.rsiPeriod,
    })
  }, [rows, period, didiP.s, didiP.m, didiP.l])

  const periodOpts = PERIODS.map(o => ({ v: o.v, l: lang() === 'pt' && o.pt ? o.pt : o.l }))
  const tfOpts = TFS.map(o => ({ v: o.v, l: lang() === 'pt' ? o.pt : o.l }))

  const clampP = (raw: string, fallback: number) => {
    const n = Math.round(Number(raw))
    if (!Number.isFinite(n) || n < 1) return fallback
    return Math.min(200, n)
  }

  const title = L('Didi Index (Agulhada)', 'Agulhada do Didi (Didi Index)')
  const note = L(
    'Candles with SMA 50/100/200, TRIX(' + DIDI_DEFAULTS.trixPeriod + ') vs EMA(' + DIDI_DEFAULTS.trixSignal + '), Wilder RSI(' + DIDI_DEFAULTS.rsiPeriod + '), Didi Index (' + didiP.s + '/' + didiP.m + '/' + didiP.l + ' SMAs normalized around zero), and period drawdown (%). Educational tool; not investment advice.',
    'Candles com MMS 50/100/200, TRIX(' + DIDI_DEFAULTS.trixPeriod + ') × MME(' + DIDI_DEFAULTS.trixSignal + '), IFR de Wilder(' + DIDI_DEFAULTS.rsiPeriod + '), Agulhada do Didi (MMS ' + didiP.s + '/' + didiP.m + '/' + didiP.l + ' normalizadas em torno de zero) e drawdown (%) no período selecionado. Ferramenta educacional; não é recomendação de investimento.',
  )

  if (!bundle) {
    return (
      <FnScreen code="DIDI" ticker={ticker} title={title}>
        <Loading err={err} />
      </FnScreen>
    )
  }

  return (
    <FnScreen
      code="DIDI"
      ticker={ticker}
      title={title}
      wrap
      right={
        <>
          <Btns opts={periodOpts} value={period} onChange={setPeriod} />
          <Btns opts={tfOpts} value={tf} onChange={v => setTf(v as 'd' | 'w' | 'm')} />
          <Field label={L('Short', 'Curta')}>
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={1}
              max={200}
              value={didiP.s}
              onChange={e => setDidiP({ ...didiP, s: clampP(e.target.value, DIDI_DEFAULTS.short) })}
            />
          </Field>
          <Field label={L('Mid', 'Média')}>
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={1}
              max={200}
              value={didiP.m}
              onChange={e => setDidiP({ ...didiP, m: clampP(e.target.value, DIDI_DEFAULTS.mid) })}
            />
          </Field>
          <Field label={L('Long', 'Longa')}>
            <input
              className={inputCls + ' w-10'}
              style={inputStyle}
              type="number"
              min={1}
              max={200}
              value={didiP.l}
              onChange={e => setDidiP({ ...didiP, l: clampP(e.target.value, DIDI_DEFAULTS.long) })}
            />
          </Field>
        </>
      }
      note={note}
    >
      <DidiChart
        bundle={bundle}
        tickerLabel={short(ticker)}
        shortP={didiP.s}
        midP={didiP.m}
        longP={didiP.l}
        trixP={DIDI_DEFAULTS.trixPeriod}
        trixSig={DIDI_DEFAULTS.trixSignal}
        rsiP={DIDI_DEFAULTS.rsiPeriod}
      />
    </FnScreen>
  )
}
