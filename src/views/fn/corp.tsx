'use client'
import { tc } from '../../lib/themeRuntime'
import React, { useMemo, useState } from 'react'
import { FitBox, useDesktop, NewsCards, FnScreen, Panel, Grid, Btns, Field, KV, Loading, NA, C, nf, pf, big, dBR, dBRfull, clr, short, useJSON, corpPath, hasData, isEquity, isoMinus } from '../../components/fn/kit'
import FnChart, { type PaneDef } from '../../components/fn/FnChart'
import { usePrices } from './tech'
import { tickerKey } from '../../lib/static'
import { L, regLabel, regValue, sectorEN, fyEnd, isoDate } from './desLabels'
import { DESClassView } from './desClasses'
import { DESMarket, marketMeta } from './desMarket'
import { MARKET_CLASSES } from '../../lib/activeTicker.mjs'
import { safeUrl } from '../../lib/safe.mjs'
import { t } from '../../lib/i18n'
import { useUrlState, Q } from '../../hooks/useUrlState'

const SRC_CVM = 'CVM Open Data (DFP/ITR, FCA, IPE) + Yahoo Finance (profile, raw price, distributions). Scripts: tools/pipeline/build_corp.py.'
const SRC_SEC = 'SEC EDGAR (XBRL companyfacts, submissions) + Yahoo Finance (profile, raw price, distributions). Script: pipeline/build_sec.py.'
/** ações dos EUA: fundamentos da SEC (10-K/10-Q), valores em US$ */
const isUS = (d: any) => d?.country === 'US'
const ccy = (d: any) => isUS(d) ? 'US$' : 'R$'
const srcOf = (d: any) => isUS(d) ? SRC_SEC : SRC_CVM
const US_NOTE = 'Quarterly flows: the standalone quarter as filed, or the difference between consecutive year-to-date figures (10-Q cash flows are cumulative); Q4 = fiscal year − 9 months. Columns are labelled by the calendar quarter in which the fiscal period ends. EBIT = operating income (pre-tax income + interest expense when operating income is not tagged). Lines the company does not tag in XBRL (without dimensions) show —.'
const useCorp = (t: string) => useJSON<any>(corpPath(t))
const Guard = ({ code, ticker, children }: { code: string; ticker: string; children: React.ReactNode }) =>
  hasData(code, ticker) ? <>{children}</> : <FnScreen code={code} ticker={ticker}><NA ticker={ticker} what="corporate data" code={code.toLowerCase()} /></FnScreen>

/** valor de mercado e múltiplos a partir do preço bruto e ações CVM */
function valuation(d: any) {
  const q = d.fundamentals.quarterly as any[], a = d.fundamentals.annual as any[]
  const last4 = q.slice(-4)
  const fy = a[a.length - 1], lastQ = q[q.length - 1]
  let basis = 'LTM'
  // LTM = soma dos 4 últimos trimestres; sem os 4, o último exercício completo (se recente) — rotulado FYaaaa
  const ltm = (k: string) => {
    if (last4.length === 4 && last4.every(r => r[k] != null)) return last4.reduce((s, r) => s + r[k], 0)
    if (fy?.[k] != null && (!lastQ || fy.period >= isoMinus(lastQ.period, 0, 3, 1))) { basis = `FY${fy.period.slice(0, 4)}`; return fy[k] }
    return null
  }
  const px = d.raw_close[d.raw_close.length - 1]
  // units (código 11): ações equivalentes calculadas no pipeline com os fechamentos oficiais das classes ON/PN
  const shares = d.shares && 'equiv' in d.shares ? d.shares.equiv : d.shares?.total ? d.shares.total - (d.shares.treasury || 0) : null
  const mcap = shares ? px[1] * shares : null
  const bs = q[q.length - 1] || a[a.length - 1]
  const netLtm = ltm('net'), ebitdaLtm = ltm('ebitda'), revLtm = ltm('revenue')
  const divs12 = (d.dividends_full as [string, number][]).filter(x => x[0] > isoMinus(px[0], 0, 0, 1)).reduce((s, x) => s + x[1], 0)
  const ev = mcap != null && bs?.netdebt != null ? mcap + bs.netdebt + (bs.minority || 0) : null
  return { px, shares, mcap, bs, netLtm, ebitdaLtm, revLtm, ev, divs12, basis,
    pe: mcap && netLtm ? mcap / netLtm : null, pb: mcap && bs?.equity ? mcap / bs.equity : null,
    evEbitda: ev && ebitdaLtm ? ev / ebitdaLtm : null, dy: divs12 ? (divs12 / px[1]) * 100 : null,
    roe: netLtm && bs?.equity ? (netLtm / bs.equity) * 100 : null, margin: netLtm && revLtm ? (netLtm / revLtm) * 100 : null,
    ndEbitda: bs?.netdebt != null && ebitdaLtm ? bs.netdebt / ebitdaLtm : null }
}

// ---------------- DES ----------------
/** DES: ações → perfil corporativo; FIIs, ETFs e BDRs → layout da classe (desClasses); índices, moedas, commodities e cripto → desMarket. */
export function DESView({ ticker }: { ticker: string }) {
  const mk = marketMeta(ticker)
  if (mk && MARKET_CLASSES.includes(mk.class || '')) return <DESMarket ticker={ticker} />
  return !isEquity(ticker) && hasData('DES', ticker) ? <DESClassView ticker={ticker} /> : <DESCorp ticker={ticker} />
}
function DESCorp({ ticker }: { ticker: string }) {
  const { data: d, err } = useCorp(ticker)
  const { rows } = usePrices(ticker)
  const [tab, setTab] = useUrlState('t', 0, Q.int(0, 2))
  const v = useMemo(() => d ? valuation(d) : null, [d])
  return <Guard code="DES" ticker={ticker}>{!d || !v ? <FnScreen code="DES" ticker={ticker}><Loading err={err} /></FnScreen> : (() => {
    const p = d.profile || {}, cad = d.cad || {}
    const r1 = rows ? rows.filter(r => r.time >= isoMinus(rows[rows.length - 1].time, 0, 0, 1)) : []
    const hi = r1.length ? Math.max(...r1.map(r => r.high)) : null, lo = r1.length ? Math.min(...r1.map(r => r.low)) : null
    const ret1 = r1.length ? (r1[r1.length - 1].close / r1[0].close - 1) * 100 : null
    const ann = d.fundamentals.annual.slice(-5)
    const us = isUS(d), $ = ccy(d)
    const reg = (k: string) => cad[k] != null && cad[k] !== '' ? regValue(k, String(cad[k]), us) : null
    const profRows: [string, string][] = [
      [L('Sector / industry', 'Setor / indústria'), p.sector || p.industry ? `${p.sector || '—'} / ${p.industry || '—'}` : '—'],
      us ? [L('Industry (SIC)', 'Indústria (SIC)'), cad.SIC ? `${cad.SIC}${cad.SETOR_ATIV ? ` · ${cad.SETOR_ATIV}` : ''}` : '—'] : [L('Registered sector', 'Setor no registro'), cad.SETOR_ATIV ? sectorEN(cad.SETOR_ATIV) : '—'],
      [L('Employees', 'Funcionários'), p.fullTimeEmployees ? nf(p.fullTimeEmployees, 0) : '—'],
      [L('Headquarters', 'Sede'), [p.city || cad.MUN, p.country].filter(Boolean).join(', ') || '—'],
      [L('Website', 'Site'), p.website || '—'],
      ...(us ? [['CIK', d.cik || '—'], [L('Fiscal year end', 'Fim do exercício fiscal'), cad.FISCAL_YEAR_END ? fyEnd(cad.FISCAL_YEAR_END) : '—']] as [string, string][]
        : [['CNPJ', d.cnpj], [L('Shareholder control', 'Controle acionário'), reg('CONTROLE_ACIONARIO') || '—'],
          ...(cad.DT_CONST ? [[L('Founded', 'Constituição'), isoDate(cad.DT_CONST)]] : []),
          ...(cad.AUDITOR ? [[L('Auditor', 'Auditor'), cad.AUDITOR]] : []),
          ...(cad.RESP ? [[L('IR officer', 'Diretor de RI'), cad.RESP]] : [])] as [string, string][]),
    ]
    return (
      <FnScreen code="DES" ticker={ticker} title={`${L('Description', 'Descrição')} — ${p.longName || cad.DENOM_SOCIAL}`} tabs={[L('Profile', 'Perfil'), L('Revenue & Earnings', 'Receita e lucro'), L('Registry', 'Cadastro')]} tab={tab} setTab={setTab}
        source={srcOf(d)} note={us ? L(`Market cap = raw closing price × shares outstanding. Multiples use trailing 4-quarter earnings/EBITDA from 10-K/10-Q (latest fiscal year when 4 quarters are not available). EV = market cap + net debt + non-controlling interests; — when debt is not tagged in XBRL. Net margin = net income / revenue; EBITDA margin = EBITDA / revenue.`, `Valor de mercado = preço de fechamento bruto × ações em circulação. Os múltiplos usam lucro/EBITDA dos últimos 4 trimestres (10-K/10-Q; último exercício quando não há 4 trimestres). EV = valor de mercado + dívida líquida + participação de não controladores; — quando a dívida não é informada em XBRL. Margem líquida = lucro líquido / receita; margem EBITDA = EBITDA / receita.`)
          : L(`Market cap = raw closing price × shares outstanding (capital breakdown, all classes). Multiples use trailing 4-quarter earnings/EBITDA. Net margin = net income / revenue; EBITDA margin = EBITDA / revenue.${d.shares?.note ? ` ${d.shares.note}.` : ''}`, `Valor de mercado = preço de fechamento bruto × ações (composição do capital, todas as classes). Os múltiplos usam lucro/EBITDA dos últimos 4 trimestres. Margem líquida = lucro líquido / receita; margem EBITDA = EBITDA / receita.${d.shares?.note ? ` ${d.shares.note}.` : ''}`)}>
        {tab === 0 && <div className="grid gap-2 fn-grid" style={{ gridTemplateColumns: '1.3fr 1fr 1fr' }}>
          <Panel title={L('Company description', 'Descrição da empresa')}>
            <div className="p-2 text-[12px] leading-snug" style={{ color: C.text, maxHeight: 210, overflow: 'auto', borderBottom: `1px solid ${C.line}` }}>{p.longBusinessSummary || '—'}</div>
            <KV rows={profRows} />
          </Panel>
          <Panel title={L('Price — 1 year', 'Preço — 1 ano')} asOf={v.px[0]}>
            {r1.length > 0 && <FnChart height={190} panes={[{ series: [{ kind: 'area', data: r1.map(r => ({ time: r.time, value: r.close })), color: C.white, title: short(ticker) }] }]} />}
            <KV rows={[[L('Last (raw)', 'Último (bruto)'), `${$} ${nf(v.px[1])}`, C.amber], [L('Date', 'Data'), dBR(v.px[0])], [L('1Y return (adj.)', 'Retorno 1 ano (ajust.)'), pf(ret1), clr(ret1)], [L('52w high', 'Máxima 52 sem.'), nf(hi)], [L('52w low', 'Mínima 52 sem.'), nf(lo)]]} />
          </Panel>
          <Panel title={L('Key data', 'Dados principais')} asOf={v.bs?.period}>
            <KV rows={[[L('Market cap', 'Valor de mercado'), v.mcap != null ? `${$} ${big(v.mcap)}` : '—', C.amber], [us ? L('Shares outstanding', 'Ações em circulação') : L('Shares (ON+PN)', 'Ações (ON+PN)'), big(v.shares, 2)], ['EV', v.ev != null ? `${$} ${big(v.ev)}` : '—'], [`${L('P/E', 'P/L')} (${v.basis})`, nf(v.pe)], [L('P/B', 'P/VP'), nf(v.pb)], [`EV/EBITDA (${v.basis})`, nf(v.evEbitda)], [L('Div. yield 12m', 'Div. yield 12m'), pf(v.dy, 2, false)], [`ROE (${v.basis})`, pf(v.roe, 1, false)], [L('Net margin', 'Margem líquida'), pf(v.margin, 1, false)], [L('Net debt/EBITDA', 'Dív. líq./EBITDA'), nf(v.ndEbitda)], [`${L('Revenue', 'Receita')} ${v.basis}`, v.revLtm != null ? `${$} ${big(v.revLtm)}` : '—'], [`${L('Earnings', 'Lucro')} ${v.basis}`, v.netLtm != null ? `${$} ${big(v.netLtm)}` : '—']]} />
          </Panel>
        </div>}
        {tab === 1 && <div className="grid gap-2 fn-grid pb-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Panel title={`${L('Annual revenue', 'Receita anual')} (${$} ${L('bn', 'bi')})`}><FnChart height={240} panes={[{ series: [{ kind: 'hist', data: d.fundamentals.annual.filter((r: any) => r.revenue).map((r: any) => ({ time: r.period, value: r.revenue / 1e9 })), color: C.amber, title: L('Revenue', 'Receita'), decimals: 1 }] }]} /></Panel>
          <Panel title={`${L('Quarterly net income', 'Lucro líquido trimestral')} (${$} ${L('bn', 'bi')})`}><FnChart height={240} panes={[{ series: [{ kind: 'hist', data: d.fundamentals.quarterly.filter((r: any) => r.net != null).map((r: any) => ({ time: r.period, value: r.net / 1e9, color: r.net >= 0 ? C.up : C.down })), title: L('Earnings', 'Lucro'), decimals: 1 }] }]} /></Panel>
          <div className="col-span-2"><Panel title={L('Annual summary', 'Resumo anual')}>
            <Grid cols={[{ k: 'period', label: L('Fiscal year', 'Exercício'), fmt: v => v.slice(0, 4) }, { k: 'revenue', label: L('Revenue', 'Receita'), align: 'r', fmt: v => big(v) }, { k: 'ebitda', label: 'EBITDA', align: 'r', fmt: v => big(v) }, { k: 'mge', label: L('EBITDA margin', 'Margem EBITDA'), align: 'r', fmt: v => pf(v, 1, false) }, { k: 'net', label: L('Net income', 'Lucro líquido'), align: 'r', fmt: v => big(v), color: clr }, { k: 'mg', label: L('Net margin', 'Margem líquida'), align: 'r', fmt: v => pf(v, 1, false) }]} rows={ann.map((r: any) => ({ ...r, mg: r.net != null && r.revenue ? (r.net / r.revenue) * 100 : null, mge: r.ebitda != null && r.revenue ? (r.ebitda / r.revenue) * 100 : null }))} />
          </Panel></div>
        </div>}
        {tab === 2 && <Panel title={L('Registry', 'Cadastro')}><KV cols={2} rows={Object.entries(cad).filter(([, x]) => x != null && x !== '').map(([k, x]) => [regLabel(k, us), regValue(k, String(x), us)] as [string, string])} /></Panel>}
      </FnScreen>)
  })()}</Guard>
}

// FUND: movido para views/fn/fund.tsx
export { FUNDView } from './fund'

// VAL: movido para views/fn/val.tsx
export { VALView } from './val'

// ---------------- DY / DVD / SPLIT ----------------
export function DYView({ ticker }: { ticker: string }) {
  const { data: d, err } = useCorp(ticker)
  return <Guard code="DY" ticker={ticker}>{!d ? <FnScreen code="DY" ticker={ticker}><Loading err={err} /></FnScreen> : (() => {
    const divs = d.dividends_full as [string, number][], px = d.raw_close as [string, number][]
    const from = isoMinus(px[px.length - 1][0], 0, 0, 10)
    const ser = px.filter((_, i) => i % 3 === 0 || i === px.length - 1).filter(x => x[0] >= from).map(([t, p]) => ({ time: t, value: divs.filter(x => x[0] <= t && x[0] > isoMinus(t, 0, 0, 1)).reduce((s, x) => s + x[1], 0) / p * 100 }))
    const years = Array.from(new Set(divs.map(x => x[0].slice(0, 4)))).sort().reverse().slice(0, 12)
    const yr = years.map(y => { const pe = px.filter(x => x[0].startsWith(y)); const tot = divs.filter(x => x[0].startsWith(y)).reduce((s, x) => s + x[1], 0); const end = pe[pe.length - 1]?.[1], avg = pe.reduce((s, x) => s + x[1], 0) / (pe.length || 1); return { y, tot, n: divs.filter(x => x[0].startsWith(y)).length, end, dyEnd: end ? tot / end * 100 : null, dyAvg: avg ? tot / avg * 100 : null } })
    const cur = ser[ser.length - 1]?.value, avg = ser.reduce((s, x) => s + x.value, 0) / (ser.length || 1)
    return (
      <FnScreen code="DY" ticker={ticker} title="Dividend Yield" source={srcOf(d)} note={`12m DY = sum of distributions (${isUS(d) ? 'cash dividends' : 'gross dividends + JCP'}, by ex-date) over the previous 12 months ÷ that day's raw price. Distributions and price unadjusted.`}>
        <div className="grid gap-2 fn-grid" style={{ gridTemplateColumns: '1fr 380px' }}>
          <div><div className="flex gap-4 text-[12px] pb-1"><span>Current 12m DY <b style={{ color: C.amber }}>{pf(cur, 2, false)}</b></span><span style={{ color: C.muted }}>10y average {pf(avg, 2, false)}</span></div>
            <FnChart height={520} panes={[{ series: [{ kind: 'area', data: ser, color: C.amber, title: 'DY 12m', pct: true, lines: [{ price: avg, color: tc('#888'), title: 'Average' }] }] }]} /></div>
          <Panel title="By year"><Grid cols={[{ k: 'y', label: 'Year' }, { k: 'n', label: 'Nº', align: 'r' }, { k: 'tot', label: `${ccy(d)}/share`, align: 'r', fmt: v => nf(v, 4) }, { k: 'end', label: 'End price', align: 'r', fmt: (v: any) => nf(v) }, { k: 'dyEnd', label: 'End DY', align: 'r', fmt: v => pf(v, 2, false), color: () => C.amber }, { k: 'dyAvg', label: 'Avg DY', align: 'r', fmt: v => pf(v, 2, false) }]} rows={yr} /></Panel>
        </div>
      </FnScreen>)
  })()}</Guard>
}

export function DVDView({ ticker }: { ticker: string }) {
  const { data: d, err } = useCorp(ticker)
  const [tab, setTab] = useUrlState('t', 0, Q.int(0, 1))
  return <Guard code="DVD" ticker={ticker}>{!d ? <FnScreen code="DVD" ticker={ticker}><Loading err={err} /></FnScreen> : (() => {
    const divs = (d.dividends_full as [string, number][]).slice().reverse()
    const px = new Map((d.raw_close as [string, number][]))
    const prev = (t: string) => { let v: number | undefined; for (const [k, p] of d.raw_close as [string, number][]) { if (k < t) v = p; else break } return v }
    const us = isUS(d), $ = ccy(d)
    const rows = divs.map(([t, a]) => { const p = prev(t); return { ex: t, amt: a, px: p, y: p ? a / p * 100 : null, freq: 'Irregular', type: us ? 'Dividend' : 'Dividend/JCP' } })
    const relat = (d.filings as any[]).filter(f => /provento|dividend|juros sobre/i.test(f.cat + ' ' + f.subject)).slice(0, 40)
    const byY = new Map<string, number>(); divs.forEach(([t, a]) => byY.set(t.slice(0, 4), (byY.get(t.slice(0, 4)) || 0) + a))
    void px
    return (
      <FnScreen code="DVD" ticker={ticker} title="Dividend / Split History" tabs={us ? undefined : ['Distribution history', 'Company notices']} tab={tab} setTab={setTab} source={srcOf(d)}
        note={us ? 'Only the ex-date and amount per share are available here. Declaration, record and payment dates are in the company\'s press releases (often furnished on Form 8-K, see CF).' : 'Only the ex-date and gross amount per share are available here. Declaration/record/payment dates and the type (dividend vs JCP) are in the company notices (tab 2), linked to the original document.'}>
        {tab === 0 || us ? <div className="grid gap-2 fn-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Panel title={`Distributions (${rows.length})`}><Grid maxH={560} cols={[{ k: 'ex', label: 'Ex-date', fmt: dBRfull }, { k: 'amt', label: `Amount ${$}`, align: 'r', fmt: v => nf(v, 6), color: () => C.amber }, { k: 'px', label: 'Prev. price', align: 'r', fmt: (v: any) => nf(v) }, { k: 'y', label: 'Yield', align: 'r', fmt: v => pf(v, 2, false) }, { k: 'type', label: 'Type' }]} rows={rows} /></Panel>
          <Panel title={`Total per year (${$}/share)`}><FnChart height={560} panes={[{ series: [{ kind: 'hist', data: Array.from(byY.entries()).sort().map(([y, v]) => ({ time: `${y}-12-31`, value: v })), color: C.amber, title: `${$}/share`, decimals: 3 }] }]} /></Panel>
        </div> : <Panel title="Dividend notices / meetings"><Grid maxH={600} cols={[{ k: 'date', label: 'Date', fmt: dBRfull }, { k: 'cat', label: 'Category' }, { k: 'subject', label: 'Subject', fmt: (v, r: any) => <a href={safeUrl(r.link)} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan }}>{v || r.type}</a> }]} rows={relat} /></Panel>}
      </FnScreen>)
  })()}</Guard>
}

export function SPLITView({ ticker }: { ticker: string }) {
  const { data: d, err } = useCorp(ticker)
  return <Guard code="SPLIT" ticker={ticker}>{!d ? <FnScreen code="SPLIT" ticker={ticker}><Loading err={err} /></FnScreen> : (() => {
    const sp = (d.splits_full as [string, number][]).slice().reverse()
    const raw = d.raw_close as [string, number][]
    const rows = sp.map(([t, r]) => ({ date: t, ratio: r, desc: r >= 1 ? `Split ${r >= 1 ? `1:${nf(r, r % 1 ? 2 : 0)}` : ''}` : `Reverse split ${nf(1 / r, 0)}:1`, factor: r }))
    const cum = sp.reduce((p, [, r]) => p * r, 1)
    const months = raw.filter((_, i) => i % 5 === 0)
    return (
      <FnScreen code="SPLIT" ticker={ticker} title="Splits / reverse splits" source={srcOf(d)} note="Split events (ratio = new shares per old share). Chart: raw price (as traded) with markers on event dates. Stock bonuses also appear as fractional splits.">
        <div className="grid gap-2 fn-grid" style={{ gridTemplateColumns: '420px 1fr' }}>
          <Panel title={`Events (${rows.length})`}>
            {rows.length ? <Grid cols={[{ k: 'date', label: 'Ex-date', fmt: dBRfull }, { k: 'desc', label: 'Event', color: () => C.amber }, { k: 'factor', label: 'Factor', align: 'r', fmt: v => nf(v, 4) }]} rows={rows} /> : <div className="p-2 text-[12px]" style={{ color: C.muted }}>No events in the available history.</div>}
            <KV rows={[['Cumulative factor', nf(cum, 4), C.amber], ['1 share before the 1st event =', `${nf(cum, 2)} shares today`]]} />
          </Panel>
          <FnChart height={520} log panes={[{ series: [{ kind: 'line', data: months.map(([t, v]) => ({ time: t, value: v })), color: C.white, title: 'Raw price', markers: sp.filter(([t]) => months.length && t >= months[0][0]).map(([t, r]) => ({ time: months.find(m => m[0] >= t)?.[0] || t, text: r >= 1 ? `1:${nf(r, 2)}` : `G ${nf(1 / r, 0)}:1`, color: C.amber, position: 'aboveBar' as const, shape: 'arrowDown' as const })) }] }]} />
        </div>
      </FnScreen>)
  })()}</Guard>
}

// ---------------- CF / CN ----------------
// CF mudou para views/fn/cf.tsx (lógica em lib/filings.mjs).

export function CNView({ ticker }: { ticker: string }) {
  const { data: d, err } = useCorp(ticker)
  const news = useJSON<any>('news.json')
  const desk = useDesktop()
  return <Guard code="CN" ticker={ticker}>{!d ? <FnScreen code="CN" ticker={ticker}><Loading err={err} /></FnScreen> : (() => {
    const k = tickerKey(ticker), nm = (d.profile?.longName || '').split(/[ .-]/)[0]
    const us = isUS(d)
    // EUA: os 8-K (current reports) são o fluxo oficial de notícias da empresa; destaque para resultados (item 2.02)
    const fil = us ? (d.filings as any[]).filter(f => /^8-K/.test(f.cat)).map(f => ({ date: f.date, src: f.cat, title: f.subject || f.type, link: f.link, hot: /Results of Operations/.test(f.subject || '') }))
      : (d.filings as any[]).filter(f => /Fato Relevante|Comunicado|Aviso|Assembleia|Dados Econ/i.test(f.cat)).map(f => ({ date: f.date, src: f.cat === 'Fato Relevante' ? 'MAT FACT' : 'NOTICE', title: f.subject || f.type, link: f.link, hot: f.cat === 'Fato Relevante' }))
    const nw = (news.data?.items || []).filter((n: any) => n.tags?.includes(k) || (nm.length > 3 && n.title.toLowerCase().includes(nm.toLowerCase()))).map((n: any) => ({ date: n.date.slice(0, 10), src: n.source.split('–')[0].trim(), title: n.title, link: n.link, hot: false }))
    const rows = [...nw, ...fil].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 200)
    const typ = (v: string) => v === 'MAT FACT' ? t('news.matFact') : v === 'NOTICE' ? t('news.notice') : v
    return (
      <FnScreen code="CN" ticker={ticker} title="Company News" source={us ? 'Official current reports (Form 8-K) + open-license RSS filtered by company name.' : 'Official regulatory filings (Material Facts, Market Notices, Notices) + open-license RSS filtered by company name.'}
        note={us ? 'No paid news-agency feed: the stream is the company\'s official regulatory news (Form 8-K, official item titles). Earnings releases (item 2.02) highlighted.' : 'No paid news-agency feed: the stream is the company\'s official regulatory news. Material Facts highlighted.'}>
        {desk ? <Grid maxH={700} rowStyle={(r: any) => r.hot ? { background: tc('#1a1205') } : undefined} cols={[{ k: 'date', label: t('news.date'), fmt: dBR, w: '70px' }, { k: 'src', label: t('news.type'), w: '90px', fmt: typ, color: (_, r: any) => r.hot ? C.down : C.amber }, { k: 'title', label: t('news.headline'), fmt: (v, r: any) => <a href={safeUrl(r.link)} target="_blank" rel="noopener noreferrer" style={{ color: r.hot ? C.white : C.text, fontWeight: r.hot ? 700 : 400 }}>{v}</a> }]} rows={rows} />
          : <NewsCards empty={t('news.empty')} items={rows.map((r: any) => ({ title: r.title, link: safeUrl(r.link), hot: r.hot, meta: <>{dBR(r.date)} · <span style={{ color: r.hot ? C.down : C.amber, fontWeight: r.hot ? 700 : 400 }}>{typ(r.src)}</span></> }))} />}
      </FnScreen>)
  })()}</Guard>
}

// ---------------- OMON ----------------
export function OMONView({ ticker }: { ticker: string }) {
  const { data: d, err } = useJSON<any>(hasData('OMON', ticker) ? `options/${tickerKey(ticker)}.json` : null)
  const { rows: px } = usePrices(ticker)
  const desk = useDesktop()
  const [ed, setEd] = useUrlState('e', '', Q.text(/^[\w-]{1,20}$/))
  const [range, setRange] = useUrlState('n', 10, Q.int(1, 200))
  const [side, setSide] = useUrlState<'c' | 'p'>('sd', 'c', Q.oneOf(['c', 'p']))
  const title = L('Options chain — end of day', 'Grade de opções — fechamento')
  return <Guard code="OMON" ticker={ticker}>{!d ? <FnScreen code="OMON" ticker={ticker} title={title} ownTitle><Loading err={err} /></FnScreen> : (() => {
    const exps = (d.expiries || []) as any[]
    if (!exps.length) return <FnScreen code="OMON" ticker={ticker} title={title} ownTitle><div data-omon-empty="" className="text-[12px] p-2" style={{ color: C.muted }}>{L('No traded option series at the latest close.', 'Nenhuma série de opção negociada no último fechamento.')}</div></FnScreen>
    const ei = ed ? exps.findIndex((e: any) => e.date === ed) : -1
    const idx = ei >= 0 ? ei : Math.max(0, exps.reduce((b: number, e: any, i: number) => (e.calls.length + e.puts.length) > (exps[b].calls.length + exps[b].puts.length) ? i : b, 0))
    const e = exps[idx]
    const strikes = Array.from(new Set([...e.calls, ...e.puts].map((o: any) => o.strike))).sort((a, b) => a - b)
    const atm = strikes.reduce((b, s) => Math.abs(s - d.spot) < Math.abs(b - d.spot) ? s : b, strikes[0])
    const ai = strikes.indexOf(atm), sel = strikes.slice(Math.max(0, ai - range), ai + range + 1)
    const byK = (arr: any[], k: number) => arr.filter(o => o.strike === k).sort((a, b) => b.vol - a.vol)[0]
    const chg = px && px.length > 1 ? (px[px.length - 1].close / px[px.length - 2].close - 1) * 100 : null
    const DASH = <span style={{ color: C.muted }}>—</span>
    // cotação ausente (0 no arquivo de fechamento) = sem oferta → "—"; nunca inventa
    const cell = (v: any, d2 = 2, color?: string, key?: string) => <td key={key} className="px-1 py-[2px] text-right whitespace-nowrap" style={{ color: color || C.text }}>{v == null || v === 0 ? DASH : nf(v, d2)}</td>
    const cv = e.calls.reduce((s: number, o: any) => s + o.vol, 0), pv = e.puts.reduce((s: number, o: any) => s + o.vol, 0)
    const H = { series: L('Series', 'Série'), bid: L('Bid', 'Compra'), ask: L('Ask', 'Venda'), last: L('Last', 'Último'), trades: L('Trades', 'Negócios'), vol: L('Vol R$ k', 'Vol R$ mil'), iv: L('IV %', 'VI %'), delta: 'Delta', gamma: 'Gamma' }
    const colsC = ['series', 'bid', 'ask', 'last', 'trades', 'vol', 'iv', 'delta', 'gamma'] as const
    const colsP = ['bid', 'ask', 'last', 'trades', 'vol', 'iv', 'delta', 'gamma', 'series'] as const
    const showC = desk || side === 'c', showP = desk || side === 'p'
    const val = (o: any, k: string, key: string) => {
      if (k === 'series') return <td key={key} className="px-1 text-right whitespace-nowrap" style={{ color: C.muted }}>{o?.code || DASH}</td>
      if (k === 'vol') return cell(o?.vol ? o.vol / 1e3 : null, 0, undefined, key)
      if (k === 'iv') return cell(o?.iv, 1, C.cyan, key)
      if (k === 'delta') return cell(o?.delta, 3, undefined, key)
      if (k === 'gamma') return cell(o?.gamma, 4, undefined, key)
      if (k === 'trades') return cell(o?.trades, 0, undefined, key)
      return cell(o?.[k], 2, k === 'last' ? C.white : undefined, key)
    }
    const stick: React.CSSProperties = { position: 'sticky', left: desk ? undefined : 0, zIndex: 2 }
    return (
      <FnScreen code="OMON" ticker={ticker} title={title} ownTitle wrap
        right={<><span>{L('Spot', 'À vista')} <b style={{ color: C.amber }}>{nf(d.spot)}</b> <span style={{ color: clr(chg) }}>{pf(chg)}</span></span><span style={{ color: C.muted }}>{dBR(d.date)} · r {nf(d.r_cont * 100, 2)}%</span><Field label={L('Strikes ±', 'Strikes ±')}><Btns opts={[5, 10, 20]} value={range} onChange={setRange} /></Field></>}
        note={L('End-of-day snapshot (not real time). Bid/Ask = best quotes at the close; — = no quote. Shaded rows = in the money. Highlighted row = strike closest to spot. Expiries with few series are weeklies. IV and greeks: Black-Scholes (European), CDI as the rate, business days/252.',
          'Fotografia do fechamento (não é tempo real). Compra/Venda = melhores ofertas no fechamento; — = sem oferta. Linhas sombreadas = dentro do dinheiro. Linha destacada = strike mais próximo do preço à vista. Vencimentos com poucas séries são semanais. VI e gregas: Black-Scholes (europeia), CDI como juro, dias úteis/252.')}>
        <div className="flex gap-0 pb-2 overflow-x-auto fn-strip" data-omon-exps="">{exps.map((x, i) => <button key={x.date} onClick={() => setEd(String(x.date))} className="shrink-0 whitespace-nowrap px-2 py-[2px] text-[11px] border" style={{ borderColor: C.line, background: i === idx ? C.amber : 'transparent', color: i === idx ? tc('#000') : C.amber }}>{dBR(x.date)} ({x.bdays}{L('bd', 'du')}) [{x.calls.length + x.puts.length}]</button>)}</div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-[12px] pb-1"><span>{L('Expiry', 'Vencimento')} <b style={{ color: C.amber }}>{dBRfull(e.date)}</b></span><span>{L('Calls volume', 'Volume calls')} R$ {big(cv)}</span><span>{L('Puts volume', 'Volume puts')} R$ {big(pv)}</span><span>{L('Put/Call (vol.)', 'Put/Call (vol.)')} {nf(pv / (cv || 1), 2)}</span></div>
        {!desk && <div className="flex items-center gap-2 pb-1 text-[12px]" data-omon-side="">
          <Btns opts={[{ v: 'c', l: 'Calls' }, { v: 'p', l: 'Puts' }]} value={side} onChange={setSide} />
          <span style={{ color: C.muted }} data-omon-hint="">{L('Swipe sideways for all columns →', 'Deslize para o lado para ver todas as colunas →')}</span>
        </div>}
        <FitBox base={560} min={140} className="overflow-auto border" style={{ borderColor: C.line }}>
          <table className="w-full border-collapse text-[11.5px]" data-omon-table="">
            <thead className="sticky top-0 z-10" style={{ background: C.bg }}>
              <tr style={{ background: C.panel2 }}>
                {!desk && <th data-omon-strike="" className="py-1 px-2" style={{ ...stick, zIndex: 3, background: C.panel2, color: C.amber }}>Strike</th>}
                {showC && <th colSpan={9} className="py-1 font-bold" style={{ color: C.up }}>CALLS</th>}
                {desk && <th data-omon-strike="" className="py-1 px-2" style={{ color: C.amber }}>Strike</th>}
                {showP && <th colSpan={9} className="py-1 font-bold" style={{ color: C.down }}>PUTS</th>}
              </tr>
              <tr style={{ color: C.amber, background: C.bg }}>
                {!desk && <th style={{ ...stick, zIndex: 3, background: C.bg }}></th>}
                {showC && colsC.map(h => <th key={'c' + h} className="px-1 py-[2px] text-right font-normal whitespace-nowrap">{H[h]}</th>)}
                {desk && <th></th>}
                {showP && colsP.map(h => <th key={'p' + h} className="px-1 py-[2px] text-right font-normal whitespace-nowrap">{H[h]}</th>)}
              </tr>
            </thead>
            <tbody>{sel.map(k => { const c = byK(e.calls, k), p = byK(e.puts, k), itmC = k < d.spot, itmP = k > d.spot, isAtm = k === atm
              const strikeTd = <td data-omon-strike="" className="px-2 text-center font-bold whitespace-nowrap" style={{ ...(desk ? {} : stick), background: isAtm ? C.amber : tc('#111'), color: isAtm ? tc('#000') : C.amber }}>{nf(k)}</td>
              return <tr key={k} data-omon-atm={isAtm ? '' : undefined} className="border-t" style={{ borderColor: tc('#1a1a1a'), background: isAtm ? tc('#2a1f0a') : undefined, outline: isAtm ? `1px solid ${C.amber}` : undefined }}>
                {!desk && strikeTd}
                {showC && colsC.map((h, i) => { const td = val(c, h, 'c' + h); return i === 0 && itmC ? React.cloneElement(td, { style: { ...td.props.style, background: tc('#14202a') } }) : td })}
                {desk && strikeTd}
                {showP && colsP.map((h, i) => { const td = val(p, h, 'p' + h); return i === 8 && itmP ? React.cloneElement(td, { style: { ...td.props.style, background: tc('#2a1414') } }) : td })}
              </tr> })}</tbody>
          </table>
        </FitBox>
        <div className="text-[11px] pt-1" style={{ color: C.muted }}>{L('Vol R$ in thousands. IV in % p.a. — = no quote or no trade.', 'Vol R$ em milhares. VI em % a.a. — = sem oferta ou sem negócio.')}</div>
      </FnScreen>)
  })()}</Guard>
}
