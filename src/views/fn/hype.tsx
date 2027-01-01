'use client'
/** HYPE: Hyperliquid 24/7 perpetual markets monitor (crypto + HIP-3 commodities/equities/indices) + intraday chart. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw, Search, ArrowLeft } from 'lucide-react'
import {
  FnScreen, C, MONO, nf, pf, big, clr, Btns, Field, useJSON, useDesktop, inputCls, inputStyle,
} from '@/components/fn/kit'
import HypeChart from '@/components/fn/HypeChart'
import { useUrlState, Q } from '@/hooks/useUrlState'
import { lang } from '@/lib/settings'
import { tc } from '@/lib/themeRuntime'
import type { LiveInfo } from '@/lib/live.mjs'
import {
  computeChartStats,
  filterAndSortMarkets,
  friendlyLabel,
  priceDecimals,
  splitCoin,
  type HypeCandle,
  type HypeMarket,
} from '@/lib/hype.mjs'
import {
  fetchHypeCandles,
  fetchHypeFunding,
  fetchHypeMarkets,
  type HypeFundingPoint,
} from '@/lib/hypeLive'

const L = (en: string, pt: string) => (lang() === 'pt' ? pt : en)

const DEFAULT_COIN = 'xyz:BRENTOIL'
const POLL_MS = 20_000

const RANGES = ['1D', '3D', '1W', '1M', 'MAX'] as const
const INTERVALS = ['1m', '5m', '15m', '1h', '1d'] as const
const RANGE_DEFAULT_INTERVAL: Record<(typeof RANGES)[number], (typeof INTERVALS)[number]> = {
  '1D': '1m',
  '3D': '5m',
  '1W': '15m',
  '1M': '1h',
  'MAX': '1d',
}

const COIN_CODEC = {
  dec: (raw: string) => (/^[A-Za-z0-9_.:-]{1,40}$/.test(raw) ? raw : undefined),
  enc: (v: string) => String(v),
}

const QUERY_CODEC = {
  dec: (raw: string) => (raw.length <= 40 ? raw : undefined),
  enc: (v: string) => String(v),
}

function fmtHM(sec: number | null) {
  if (sec == null) return '—'
  return new Intl.DateTimeFormat(lang() === 'pt' ? 'pt-BR' : 'en-US', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(sec * 1000))
}

function fmtWin(sec: number | null) {
  if (sec == null) return '—'
  return new Intl.DateTimeFormat(lang() === 'pt' ? 'pt-BR' : 'en-US', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(sec * 1000))
}

function fmtShortDate(sec: number | null) {
  if (sec == null) return '—'
  return new Intl.DateTimeFormat(lang() === 'pt' ? 'pt-BR' : 'en-US', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
  }).format(new Date(sec * 1000))
}

function snapshotToMarkets(snap: any): HypeMarket[] {
  if (!snap || !Array.isArray(snap.markets)) return []
  return snap.markets.map((m: any) => {
    const { dex, sym } = splitCoin(m.coin)
    return {
      coin: String(m.coin),
      sym,
      dex: m.dex ?? dex,
      dexName: m.dexName || (dex ? dex.toUpperCase() : 'Main'),
      label: friendlyLabel(String(m.coin)),
      cat: m.cat || (dex ? 'equities' : 'crypto'),
      isHip3: Boolean(m.isHip3 ?? dex),
      markPx: Number(m.markPx),
      midPx: m.midPx != null ? Number(m.midPx) : null,
      oraclePx: m.oraclePx != null ? Number(m.oraclePx) : null,
      prevDayPx: m.prevDayPx != null ? Number(m.prevDayPx) : null,
      ch24: m.ch24 != null ? Number(m.ch24) : null,
      ch24Abs: m.ch24Abs != null ? Number(m.ch24Abs) : null,
      vol24h: Number(m.vol24h || 0),
      oiBase: Number(m.oiBase || 0),
      oiUsd: Number(m.oiUsd || 0),
      funding1h: m.funding1h != null ? Number(m.funding1h) : null,
      fundingAnn: m.fundingAnn != null ? Number(m.fundingAnn) : null,
      premium: m.premium != null ? Number(m.premium) : null,
      maxLev: m.maxLev != null ? Number(m.maxLev) : null,
      szDecimals: Number(m.szDecimals ?? 2),
    }
  })
}

function snapshotDailyToCandles(snap: any, coin: string): HypeCandle[] {
  const rows = snap?.daily?.[coin]
  if (!Array.isArray(rows)) return []
  return rows
    .map((r: any) => {
      if (!Array.isArray(r) || r.length < 6) return null
      const t = Math.floor(Date.parse(`${r[0]}T00:00:00Z`) / 1000)
      if (!Number.isFinite(t)) return null
      return { t, o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[5] || 0), n: 0 }
    })
    .filter((x): x is HypeCandle => x != null && Number.isFinite(x.c))
}

const CAT_BADGE_COLOR: Record<string, string> = {
  commodities: '#FFA028',
  indices: '#4FC3F7',
  equities: '#C77DFF',
  crypto: '#7189aa',
}

export function HYPEView() {
  const desktop = useDesktop()
  const { data: snap } = useJSON<any>('hype.json')

  const [coin, setCoin] = useUrlState('coin', DEFAULT_COIN, COIN_CODEC)
  const [cat, setCat] = useUrlState('cat', 'all', Q.oneOf(['all', 'hip3', 'commodities', 'equities', 'crypto']))
  const [sort, setSort] = useUrlState('s', 'vol', Q.oneOf(['vol', 'oi', 'ch24', 'fund']))
  const [range, setRange] = useUrlState('r', '1D', Q.oneOf([...RANGES]))
  const [interval, setIntervalState] = useUrlState('i', '1m', Q.oneOf([...INTERVALS]))
  const [kind, setKind] = useUrlState('k', 'area', Q.oneOf(['area', 'candle']))
  const [query, setQuery] = useUrlState('q', '', QUERY_CODEC)

  const [mobilePane, setMobilePane] = useState<'list' | 'chart'>('list')
  const [liveMarkets, setLiveMarkets] = useState<HypeMarket[] | null>(null)
  const [liveAt, setLiveAt] = useState<number | null>(null)
  const [mktErr, setMktErr] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const [candles, setCandles] = useState<HypeCandle[]>([])
  const [candleErr, setCandleErr] = useState<string | null>(null)
  const [candleLoading, setCandleLoading] = useState(true)
  const [fundingPts, setFundingPts] = useState<HypeFundingPoint[]>([])

  // If user arrives on mobile with an explicit ?coin= param, open chart tab directly
  const initMobileRef = useRef(false)
  useEffect(() => {
    if (initMobileRef.current) return
    initMobileRef.current = true
    if (typeof window !== 'undefined' && window.location.search.includes('coin=')) {
      setMobilePane('chart')
    }
  }, [])

  const snapMarkets = useMemo(() => snapshotToMarkets(snap), [snap])
  const markets = liveMarkets && liveMarkets.length > 0 ? liveMarkets : snapMarkets

  // Ensure selected coin exists once markets load
  const selectedMarket = useMemo(() => {
    if (!markets.length) return null
    return (
      markets.find(m => m.coin === coin) ||
      markets.find(m => m.coin.toLowerCase() === coin.toLowerCase()) ||
      markets.find(m => m.coin === DEFAULT_COIN) ||
      markets[0]
    )
  }, [markets, coin])

  const activeCoin = selectedMarket?.coin || coin

  const loadMarkets = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true)
    try {
      const ms = await fetchHypeMarkets(signal)
      setLiveMarkets(ms)
      setLiveAt(Date.now())
      setMktErr(null)
    } catch (e: any) {
      if (e?.name !== 'AbortError') setMktErr(String(e?.message || e))
    } finally {
      setRefreshing(false)
    }
  }, [])

  const loadDetail = useCallback(
    async (targetCoin: string, iv: string, rng: string, signal?: AbortSignal) => {
      setCandleLoading(true)
      try {
        const [bars, fh] = await Promise.all([
          fetchHypeCandles(targetCoin, iv, rng, signal),
          fetchHypeFunding(targetCoin, 24, signal).catch(() => []),
        ])
        setCandles(bars)
        setFundingPts(fh)
        setCandleErr(null)
      } catch (e: any) {
        if (e?.name !== 'AbortError') {
          setCandleErr(String(e?.message || e))
          const fb = snapshotDailyToCandles(snap, targetCoin)
          if (fb.length) setCandles(fb)
        }
      } finally {
        setCandleLoading(false)
      }
    },
    [snap],
  )

  // Initial fetch + 20s polling while tab visible
  useEffect(() => {
    const ac = new AbortController()
    loadMarkets(ac.signal)
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadMarkets(ac.signal)
    }, POLL_MS)
    return () => { ac.abort(); window.clearInterval(id) }
  }, [loadMarkets])

  useEffect(() => {
    if (!activeCoin) return
    const ac = new AbortController()
    loadDetail(activeCoin, interval, range, ac.signal)
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadDetail(activeCoin, interval, range, ac.signal)
    }, POLL_MS)
    return () => { ac.abort(); window.clearInterval(id) }
  }, [activeCoin, interval, range, loadDetail])

  const handleRangeChange = (nextRng: (typeof RANGES)[number]) => {
    setRange(nextRng)
    const rec = RANGE_DEFAULT_INTERVAL[nextRng]
    if (rec) setIntervalState(rec)
  }

  const handleSelectCoin = (c: string) => {
    setCoin(c)
    if (!desktop) setMobilePane('chart')
  }

  const filtered = useMemo(
    () => filterAndSortMarkets(markets, { cat, query, sort }),
    [markets, cat, query, sort],
  )

  const hip3Count = useMemo(() => markets.filter(m => m.isHip3).length, [markets])
  const cryptoCount = markets.length - hip3Count

  const dec = priceDecimals(selectedMarket?.markPx ?? candles[candles.length - 1]?.c)
  const prevRef = range === '1D' ? (selectedMarket?.prevDayPx ?? null) : null
  const stats = useMemo(
    () => computeChartStats(candles, prevRef, selectedMarket?.markPx ?? null),
    [candles, prevRef, selectedMarket?.markPx],
  )

  const avgFund24hAnn = useMemo(() => {
    if (!fundingPts.length) return null
    const avg = fundingPts.reduce((s, p) => s + p.rate, 0) / fundingPts.length
    return avg * 24 * 365 * 100
  }, [fundingPts])

  const liveInfo: LiveInfo | null = liveAt ? { kind: 'rt', at: liveAt } : null

  const note = L(
    '24/7 perpetual futures on Hyperliquid covering crypto and HIP-3 builder-deployed markets (commodities such as Brent/WTI crude and gold, equity indices and single stocks). Prices, intraday candles and hourly funding refresh live in the browser; a daily snapshot is kept as fallback and accumulates Open Interest history.',
    'Futuros perpétuos 24/7 na Hyperliquid, cobrindo cripto e mercados HIP-3 (commodities como petróleo Brent/WTI e ouro, índices e ações). Preços, velas intradiárias e funding horário atualizam ao vivo no navegador; um retrato diário serve de reserva e acumula o histórico de Open Interest.',
  )

  const marketListPanel = (
    <div
      className="flex flex-col min-h-0 border"
      style={{ borderColor: C.line, background: C.panel, height: desktop ? '100%' : 'auto' }}
    >
      <div className="p-2 border-b flex flex-col gap-1.5 shrink-0" style={{ borderColor: C.line }}>
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: C.muted }} />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={L('Search coin, Brent, oil, NVDA…', 'Buscar ativo, Brent, ouro, NVDA…')}
              aria-label={L('Search markets', 'Buscar mercados')}
              className={`${inputCls} w-full pl-6 pr-2 py-1 text-[11px]`}
              style={inputStyle}
            />
          </div>
          <span className="text-[10px] whitespace-nowrap" style={{ color: C.muted }}>
            {filtered.length}/{markets.length}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <Btns
            opts={[
              { v: 'all', l: L('All', 'Todos') },
              { v: 'hip3', l: `HIP-3 (${hip3Count})` },
              { v: 'commodities', l: L('Cmdty', 'Commod.') },
              { v: 'equities', l: L('Eq/Idx', 'Ações/Idx') },
              { v: 'crypto', l: `Crypto (${cryptoCount})` },
            ]}
            value={cat}
            onChange={setCat}
          />
          <Btns
            opts={[
              { v: 'vol', l: 'Vol' },
              { v: 'oi', l: 'OI' },
              { v: 'ch24', l: '24h%' },
              { v: 'fund', l: 'Fund' },
            ]}
            value={sort}
            onChange={setSort}
          />
        </div>
      </div>

      <div className={desktop ? 'flex-1 min-h-0 overflow-y-auto overflow-x-auto' : 'overflow-x-auto max-h-[70vh] overflow-y-auto'}>
        <table className="w-full border-collapse text-[11px]" style={{ fontFamily: MONO }}>
          <thead className="sticky top-0 z-10" style={{ background: tc('#0d0d0d') }}>
            <tr className="border-b" style={{ borderColor: C.line, color: C.muted }}>
              <th className="text-left py-1 px-2 font-normal">{L('Market', 'Mercado')}</th>
              <th className="text-right py-1 px-1.5 font-normal">{L('Mark', 'Preço')}</th>
              <th className="text-right py-1 px-1.5 font-normal">24h%</th>
              <th className="text-right py-1 px-1.5 font-normal">Vol 24h</th>
              <th className="text-right py-1 px-1.5 font-normal hidden sm:table-cell">OI</th>
              <th className="text-right py-1 px-2 font-normal hidden sm:table-cell">{L('Fund Ann', 'Fund/Ano')}</th>
            </tr>
          </thead>
          <tbody>
            {!filtered.length ? (
              <tr>
                <td colSpan={6} className="py-6 text-center" style={{ color: C.muted }}>
                  {markets.length ? L('No markets match this filter.', 'Nenhum mercado para este filtro.') : L('Loading Hyperliquid markets…', 'Carregando mercados Hyperliquid…')}
                </td>
              </tr>
            ) : (
              filtered.map(m => {
                const active = m.coin === activeCoin
                const md = priceDecimals(m.markPx)
                const badgeCol = CAT_BADGE_COLOR[m.cat] || C.muted
                return (
                  <tr
                    key={m.coin}
                    onClick={() => handleSelectCoin(m.coin)}
                    className="border-b cursor-pointer transition-colors"
                    style={{
                      borderColor: tc('#1f1f1f'),
                      background: active ? 'rgba(255, 160, 40, 0.14)' : 'transparent',
                    }}
                  >
                    <td className="py-1 px-2 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-block w-1.5 h-1.5 shrink-0"
                          style={{ background: badgeCol }}
                          title={m.cat}
                        />
                        <span className="font-semibold" style={{ color: active ? C.amber : C.white }}>
                          {m.sym}
                        </span>
                        {m.isHip3 && (
                          <span
                            className="text-[9px] px-1 leading-tight border"
                            style={{ borderColor: tc('#333'), color: C.muted }}
                          >
                            {m.dex}
                          </span>
                        )}
                      </div>
                      {m.label !== m.sym && (
                        <div className="text-[10px] truncate max-w-[130px]" style={{ color: C.muted }}>
                          {m.label}
                        </div>
                      )}
                    </td>
                    <td className="py-1 px-1.5 text-right whitespace-nowrap tabular-nums" style={{ color: C.white }}>
                      {nf(m.markPx, md)}
                    </td>
                    <td className="py-1 px-1.5 text-right whitespace-nowrap tabular-nums" style={{ color: clr(m.ch24) }}>
                      {pf(m.ch24, 2)}
                    </td>
                    <td className="py-1 px-1.5 text-right whitespace-nowrap tabular-nums" style={{ color: C.text }}>
                      {m.vol24h > 0 ? `$${big(m.vol24h, 1)}` : '—'}
                    </td>
                    <td className="py-1 px-1.5 text-right whitespace-nowrap tabular-nums hidden sm:table-cell" style={{ color: C.muted }}>
                      {m.oiUsd > 0 ? `$${big(m.oiUsd, 1)}` : '—'}
                    </td>
                    <td
                      className="py-1 px-2 text-right whitespace-nowrap tabular-nums hidden sm:table-cell"
                      style={{ color: clr(m.fundingAnn) }}
                    >
                      {m.fundingAnn != null ? pf(m.fundingAnn, 1) : '—'}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )

  const detailPanel = (
    <div
      className="flex flex-col min-h-0 border"
      style={{ borderColor: C.line, background: tc('#080808'), height: desktop ? '100%' : 'auto' }}
    >
      {/* Top ticker header (inspired by 24/7 intraday terminal monitor) */}
      <div className="px-3 py-2 border-b shrink-0 flex flex-wrap items-baseline justify-between gap-2" style={{ borderColor: C.line, background: C.panel }}>
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          {!desktop && (
            <button
              type="button"
              onClick={() => setMobilePane('list')}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] border mr-1"
              style={{ borderColor: C.line, color: C.amber }}
            >
              <ArrowLeft size={11} /> {L('Markets', 'Mercados')}
            </button>
          )}
          <span className="text-[16px] font-bold tracking-tight" style={{ color: C.white }}>
            {activeCoin}
          </span>
          {selectedMarket && selectedMarket.label !== selectedMarket.sym && (
            <span className="text-[13px]" style={{ color: C.muted }}>
              {selectedMarket.label}
            </span>
          )}
          <span className="text-[18px] font-bold tabular-nums" style={{ color: C.white }}>
            {stats.last != null ? nf(stats.last, dec) : '—'}
          </span>
          <span className="text-[13px] font-semibold tabular-nums" style={{ color: clr(stats.change) }}>
            {stats.change != null ? `${stats.change > 0 ? '+' : ''}${nf(stats.change, dec)}` : '—'}
          </span>
          <span className="text-[13px] font-semibold tabular-nums" style={{ color: clr(stats.changePct) }}>
            {stats.changePct != null ? pf(stats.changePct, 2) : '—'}
          </span>
          <span className="text-[11px]" style={{ color: C.muted }}>
            {L('At', 'Às')} {fmtHM(stats.endTime)} BRT
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-[10px]">
          <span className="px-1.5 py-0.5 border" style={{ borderColor: C.amber, color: C.amber }}>
            24/7 PERP
          </span>
          {selectedMarket?.isHip3 && (
            <span className="px-1.5 py-0.5 border" style={{ borderColor: C.line, color: C.text }}>
              HIP-3 · {selectedMarket.dexName}
            </span>
          )}
        </div>
      </div>

      {/* Price Chart toolbar + time window */}
      <div className="px-3 py-1.5 border-b shrink-0 flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ borderColor: tc('#1f1f1f') }}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold" style={{ color: C.amber }}>
            {L('Price Chart', 'Gráfico de Preço')}
          </span>
          <Btns opts={[...RANGES]} value={range} onChange={handleRangeChange} />
          <span className="hidden sm:inline text-[11px]" style={{ color: C.muted }}>
            {fmtWin(stats.startTime)} – {fmtWin(stats.endTime)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Field label={L('Period', 'Período')}>
            <Btns opts={[...INTERVALS]} value={interval} onChange={setIntervalState} />
          </Field>
          <Btns
            opts={[
              { v: 'area', l: L('Area', 'Área') },
              { v: 'candle', l: L('Candles', 'Velas') },
            ]}
            value={kind}
            onChange={setKind}
          />
        </div>
      </div>

      {/* Screenshot-style legend / stats row: Prev Close · Change · High at HH:MM · Low at HH:MM */}
      <div className="px-3 py-1.5 border-b shrink-0 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px]" style={{ borderColor: tc('#1f1f1f') }}>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2 h-2" style={{ background: C.amber }} />
          <span style={{ color: C.muted }}>
            {range === '1D'
              ? `${L('Prev Close', 'Fech. Ant.')} (${fmtShortDate(stats.startTime)})`
              : L('Open', 'Abertura')}
          </span>
          <span className="font-semibold tabular-nums" style={{ color: C.white }}>
            {stats.prev != null ? nf(stats.prev, dec) : '—'}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2 h-2" style={{ background: C.white }} />
          <span style={{ color: C.muted }}>{L('Change', 'Variação')}</span>
          <span className="font-semibold tabular-nums" style={{ color: clr(stats.change) }}>
            {stats.change != null
              ? `${stats.change > 0 ? '+' : ''}${nf(stats.change, dec)} (${pf(stats.changePct, 2)})`
              : '—'}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2 h-2" style={{ background: C.white }} />
          <span style={{ color: C.muted }}>
            {L('High at', 'Máx às')} {fmtHM(stats.highTime)}
          </span>
          <span className="font-semibold tabular-nums" style={{ color: C.white }}>
            {stats.high != null ? nf(stats.high, dec) : '—'}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2 h-2" style={{ background: C.white }} />
          <span style={{ color: C.muted }}>
            {L('Low at', 'Mín às')} {fmtHM(stats.lowTime)}
          </span>
          <span className="font-semibold tabular-nums" style={{ color: C.white }}>
            {stats.low != null ? nf(stats.low, dec) : '—'}
          </span>
        </span>
      </div>

      {/* Main chart area */}
      <div className={desktop ? 'flex-1 min-h-0 relative' : 'h-[340px] relative'}>
        {candles.length > 0 ? (
          <HypeChart
            bars={candles}
            kind={kind as 'area' | 'candle'}
            prevClose={stats.prev}
            decimals={dec}
            isDaily={interval === '1d'}
            showVolume
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[12px]" style={{ color: C.muted }}>
            {candleLoading
              ? L('Loading chart…', 'Carregando gráfico…')
              : candleErr
                ? `${L('Chart unavailable', 'Gráfico indisponível')} (${candleErr})`
                : '—'}
          </div>
        )}
      </div>

      {/* Bottom Funding / OI / Liquidity metrics strip */}
      <div
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border-t shrink-0 text-[11px]"
        style={{ borderColor: C.line, background: C.panel }}
      >
        <div className="px-2.5 py-1.5 border-r border-b lg:border-b-0" style={{ borderColor: tc('#1f1f1f') }}>
          <div className="text-[10px]" style={{ color: C.muted }}>{L('24h Volume', 'Volume 24h')}</div>
          <div className="font-semibold tabular-nums" style={{ color: C.white }}>
            {selectedMarket && selectedMarket.vol24h > 0 ? `$${big(selectedMarket.vol24h, 2)}` : '—'}
          </div>
        </div>
        <div className="px-2.5 py-1.5 border-r border-b lg:border-b-0" style={{ borderColor: tc('#1f1f1f') }}>
          <div className="text-[10px]" style={{ color: C.muted }}>Open Interest</div>
          <div className="font-semibold tabular-nums" style={{ color: C.white }}>
            {selectedMarket && selectedMarket.oiUsd > 0 ? `$${big(selectedMarket.oiUsd, 2)}` : '—'}
          </div>
        </div>
        <div className="px-2.5 py-1.5 border-r border-b sm:border-b-0" style={{ borderColor: tc('#1f1f1f') }}>
          <div className="text-[10px]" style={{ color: C.muted }}>{L('Funding (1h)', 'Funding (1h)')}</div>
          <div className="font-semibold tabular-nums" style={{ color: clr(selectedMarket?.funding1h) }}>
            {selectedMarket?.funding1h != null ? pf(selectedMarket.funding1h * 100, 4) : '—'}
          </div>
        </div>
        <div className="px-2.5 py-1.5 border-r border-b sm:border-b-0" style={{ borderColor: tc('#1f1f1f') }}>
          <div className="text-[10px]" style={{ color: C.muted }}>{L('Funding (Ann.)', 'Funding (Ano)')}</div>
          <div className="font-semibold tabular-nums" style={{ color: clr(selectedMarket?.fundingAnn) }}>
            {selectedMarket?.fundingAnn != null ? pf(selectedMarket.fundingAnn, 2) : '—'}
          </div>
        </div>
        <div className="px-2.5 py-1.5 border-r" style={{ borderColor: tc('#1f1f1f') }}>
          <div className="text-[10px]" style={{ color: C.muted }}>{L('24h Avg Fund (Ann)', 'Média 24h (Ano)')}</div>
          <div className="font-semibold tabular-nums" style={{ color: clr(avgFund24hAnn) }}>
            {avgFund24hAnn != null ? pf(avgFund24hAnn, 2) : '—'}
          </div>
        </div>
        <div className="px-2.5 py-1.5">
          <div className="text-[10px]" style={{ color: C.muted }}>{L('Oracle / Max Lev', 'Oráculo / Alav.')}</div>
          <div className="font-semibold tabular-nums" style={{ color: C.text }}>
            {selectedMarket?.oraclePx != null ? nf(selectedMarket.oraclePx, dec) : '—'}
            {selectedMarket?.maxLev != null ? ` · ${selectedMarket.maxLev}x` : ''}
          </div>
        </div>
      </div>
    </div>
  )

  return (
    <FnScreen
      code="HYPE"
      title={L('Hyperliquid Perpetuals', 'Perpétuos Hyperliquid')}
      ownTitle
      note={note}
      asOf={snap?.as_of || null}
      live={liveInfo}
      fill={desktop}
      right={
        <div className="flex items-center gap-2">
          {mktErr && !liveMarkets && (
            <span className="text-[11px]" style={{ color: C.amber }}>
              {L('Snapshot fallback', 'Modo reserva')}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              loadMarkets()
              if (activeCoin) loadDetail(activeCoin, interval, range)
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] border hover:border-[#FFA028]"
            style={{ borderColor: C.line, color: C.amber }}
            title={L('Refresh now', 'Atualizar agora')}
          >
            <RefreshCw size={11} className={refreshing ? 'animate-spin' : ''} />
            {L('Refresh', 'Atualizar')}
          </button>
        </div>
      }
    >
      {desktop ? (
        <div
          className="grid gap-2 flex-1 min-h-0"
          style={{ gridTemplateColumns: 'minmax(360px, 0.92fr) minmax(0, 1.38fr)' }}
        >
          {marketListPanel}
          {detailPanel}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex border" style={{ borderColor: C.line, background: C.panel }}>
            <button
              type="button"
              onClick={() => setMobilePane('list')}
              className="flex-1 py-1.5 text-[12px] font-semibold"
              style={{
                background: mobilePane === 'list' ? C.amber : 'transparent',
                color: mobilePane === 'list' ? tc('#000') : C.amber,
              }}
            >
              {L('Markets', 'Mercados')} ({filtered.length})
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('chart')}
              className="flex-1 py-1.5 text-[12px] font-semibold border-l"
              style={{
                borderColor: C.line,
                background: mobilePane === 'chart' ? C.amber : 'transparent',
                color: mobilePane === 'chart' ? tc('#000') : C.amber,
              }}
            >
              {activeCoin}
            </button>
          </div>
          {mobilePane === 'list' ? marketListPanel : detailPanel}
        </div>
      )}
    </FnScreen>
  )
}
