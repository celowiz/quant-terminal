/** Live Hyperliquid public API client (POST JSON, CORS *). */
import {
  parseMetaAndCtxs,
  parseCandles,
  candleWindow,
  type HypeMarket,
  type HypeCandle,
} from './hype.mjs'

export const HYPERLIQUID_INFO = 'https://api.hyperliquid.xyz/info'

export interface HypeFundingPoint {
  time: number
  rate: number
  premium: number | null
}

async function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms)
    if (signal) {
      if (signal.aborted) { clearTimeout(id); reject(new DOMException('Aborted', 'AbortError')); return }
      signal.addEventListener('abort', () => { clearTimeout(id); reject(new DOMException('Aborted', 'AbortError')) }, { once: true })
    }
  })
}

async function hlPost<T = any>(payload: Record<string, any>, signal?: AbortSignal): Promise<T> {
  let lastErr: unknown = null
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(HYPERLIQUID_INFO, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      })
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`)
        if (attempt < 2) { await sleep(400 * 2 ** attempt, signal); continue }
        throw lastErr
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err
      lastErr = err
      if (attempt < 2) await sleep(400 * 2 ** attempt, signal)
    }
  }
  throw lastErr ?? new Error('Hyperliquid fetch failed')
}

export async function fetchHypeMarkets(signal?: AbortSignal): Promise<HypeMarket[]> {
  const [mainRes, dexList] = await Promise.all([
    hlPost<[any, any[]]>({ type: 'metaAndAssetCtxs' }, signal),
    hlPost<any[]>({ type: 'perpDexs' }, signal).catch(() => []),
  ])
  const all: HypeMarket[] = []
  if (Array.isArray(mainRes) && mainRes.length >= 2) {
    all.push(...parseMetaAndCtxs(mainRes[0], mainRes[1], '', 'Main'))
  }
  const activeDexes = (Array.isArray(dexList) ? dexList : [])
    .filter((d: any) => d && typeof d.name === 'string' && d.name.trim())
  const hip3Settled = await Promise.allSettled(
    activeDexes.map(async (d: any) => {
      const r = await hlPost<[any, any[]]>({ type: 'metaAndAssetCtxs', dex: d.name }, signal)
      if (!Array.isArray(r) || r.length < 2) return []
      return parseMetaAndCtxs(r[0], r[1], d.name, d.fullName || d.name.toUpperCase())
    })
  )
  for (const s of hip3Settled) {
    if (s.status === 'fulfilled') all.push(...s.value)
  }
  return all.sort((a, b) => (b.vol24h ?? 0) - (a.vol24h ?? 0))
}

export async function fetchHypeCandles(
  coin: string,
  interval: string,
  range: string,
  signal?: AbortSignal,
): Promise<HypeCandle[]> {
  const { startTime, endTime } = candleWindow(range, interval)
  const raw = await hlPost<any[]>(
    { type: 'candleSnapshot', req: { coin, interval, startTime, endTime } },
    signal,
  )
  return parseCandles(raw)
}

export async function fetchHypeFunding(
  coin: string,
  hours = 24,
  signal?: AbortSignal,
): Promise<HypeFundingPoint[]> {
  const endTime = Date.now()
  const startTime = endTime - hours * 3600e3
  const raw = await hlPost<any[]>(
    { type: 'fundingHistory', coin, startTime, endTime },
    signal,
  )
  if (!Array.isArray(raw)) return []
  return raw
    .map((r: any) => ({
      time: Math.floor(Number(r?.time) / 1000),
      rate: Number(r?.fundingRate),
      premium: r?.premium != null && Number.isFinite(Number(r.premium)) ? Number(r.premium) : null,
    }))
    .filter((r: HypeFundingPoint) => Number.isFinite(r.time) && Number.isFinite(r.rate))
    .sort((a, b) => a.time - b.time)
}
