/** Divulgações oficiais dos EUA ao vivo na ECO: séries lidas pelo monitor de dados do site (fred.json, branch live).
 *  Mesmas transformações e arredondamentos do pipeline diário (build_macro.us_rows / bls_actuals, eco_actuals.enrich).
 *  Regras: só depois da hora da divulgação; só quando o período de referência existe na série; realizado vazio é preenchido;
 *  anterior é atualizado quando a série ao vivo traz um valor revisado diferente do publicado. Nada é estimado. */

const MON = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 }
const ORD = { first: 1, second: 2, third: 3, fourth: 4, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4 }
const mkey = (y, m) => { while (m < 1) { y--; m += 12 } while (m > 12) { y++; m -= 12 } return `${y}-${String(m).padStart(2, '0')}` }
const qkey = (y, q) => { while (q < 1) { y--; q += 4 } return `${y}-Q${q}` }
const prevP = k => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(k)) return new Date(Date.parse(k + 'T12:00:00Z') - 7 * 864e5).toISOString().slice(0, 10)
  if (k.includes('-Q')) { const y = +k.slice(0, 4), q = +k.slice(-1); return qkey(y, q - 1) }
  return mkey(+k.slice(0, 4), +k.slice(5) - 1)
}

/** 'November 2026' | '11/2026' | '3rd Quarter 2026' | 'Q3/2026' | '19/12/2026' | texto com o período dentro → chave; null se não reconhecer */
export function usPeriod(p) {
  if (!p) return null
  const s = String(p).trim()
  let m = /^(\d{1,2})\/(\d{4})$/.exec(s)
  if (m && +m[1] <= 12) return mkey(+m[2], +m[1])
  m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  m = /^Q([1-4])\/(\d{4})$/.exec(s)
  if (m) return qkey(+m[2], +m[1])
  m = /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})/i.exec(s)
  if (m) return mkey(+m[2], MON[m[1].toLowerCase()])
  m = /([A-Za-z0-9]+)\s+Quarter(?:\s+and\s+Year)?\s+(\d{4})/i.exec(s)
  if (m && ORD[m[1].toLowerCase()]) return qkey(+m[2], ORD[m[1].toLowerCase()])
  return null
}

// série → {id no fred.json, transformação, casas}
const SPEC = {
  A191RL1Q225SBEA: ['A191RL1Q225SBEA', 'level', 2], PCEPILFE: ['PCEPILFE', 'yoy', 2], BOPGSTB: ['BOPGSTB', 'bn', 2],
  RSAFS: ['RSAFS', 'mom', 2], HOUST: ['HOUST', 'level', 2], HSN1F: ['HSN1F', 'level', 2], DGORDER: ['DGORDER', 'mom', 2],
  TTLCONS: ['TTLCONS', 'mom', 2], CPIAUCSL: ['CPIAUCSL', 'yoy', 2], PAYEMS: ['PAYEMS', 'diff', 1], UNRATE: ['UNRATE', 'level', 1],
  'fred:ICSA': ['ICSA', 'k', 0], 'fred:INDPRO': ['INDPRO', 'mom', 2], 'fred:ECIALLCIV': ['ECIALLCIV', 'qoq', 1],
}
export const US_LIVE_SERIES = Object.keys(SPEC)

const rnd = (x, d) => { const f = 10 ** d; return Math.round(x * f) / f }

/** série [[AAAA-MM-DD, valor]] → {chave do período: valor já transformado} */
export function usTransformed(points, sid) {
  const sp = SPEC[sid]; if (!sp || !Array.isArray(points)) return null
  const [, how] = sp
  const lv = new Map()
  for (const p of points) {
    if (!Array.isArray(p) || !/^\d{4}-\d{2}-\d{2}$/.test(p[0]) || typeof p[1] !== 'number' || !Number.isFinite(p[1])) continue
    const k = sid === 'fred:ICSA' ? p[0] : sid === 'A191RL1Q225SBEA' || sid === 'fred:ECIALLCIV' ? qkey(+p[0].slice(0, 4), Math.floor((+p[0].slice(5, 7) - 1) / 3) + 1) : p[0].slice(0, 7)
    lv.set(k, p[1])
  }
  const out = {}
  for (const [k, v] of lv) {
    if (how === 'level') out[k] = v
    else if (how === 'bn') out[k] = v / 1000
    else if (how === 'k') out[k] = v / 1000
    else if (how === 'diff') { const b = lv.get(prevP(k)); if (b != null) out[k] = v - b }
    else { let b = k; for (let i = 0; i < (how === 'yoy' ? 12 : 1); i++) b = prevP(b); const x = lv.get(b); if (x) out[k] = (v / x - 1) * 100 }
  }
  return out
}

/** Preenche/atualiza eventos dos EUA a partir de fred.json. Devolve { events, filled, revised }. */
export function ecoUsFill(events, fred, nowMs) {
  let filled = 0, revised = 0
  const cache = {}
  const out = (events || []).map(e => {
    if (!e || e.country !== 'US' || !fred || !SPEC[e.series]) return e
    const t = Date.parse(e.time)
    if (!Number.isFinite(t) || t > nowMs) return e
    const per = usPeriod(e.period)
    if (!per) return e
    if (!(e.series in cache)) cache[e.series] = usTransformed(fred[SPEC[e.series][0]], e.series)
    const ser = cache[e.series]
    if (!ser) return e
    const dec = SPEC[e.series][2]
    let r = e
    if (per in ser) {
      const a = rnd(ser[per], dec)
      if (r.actual == null) { r = { ...r, actual: a, live: true }; filled++ }
    }
    const pp = prevP(per)
    if (pp in ser) {
      const p = rnd(ser[pp], dec)
      if (r.prior == null && r.actual != null) r = { ...r, prior: p }
      else if (r.prior != null && Math.abs(r.prior - p) > 1e-9) { r = { ...r, prior: p, prior_revised: true }; revised++ }
    }
    return r
  })
  return { events: out, filled, revised }
}

/** ECON: acrescenta séries dos EUA do fred.json que o retrato diário ainda não tem (ex.: vendas de casas novas). */
export function econUsAdd(series, fred, meta) {
  const out = (series || []).map(s => s)
  if (!fred) return out
  for (const [id, m] of Object.entries(meta || {})) {
    if (out.some(s => s.id === id) || !Array.isArray(fred[id]) || !fred[id].length) continue
    const pts = fred[id].filter(p => Array.isArray(p) && /^\d{4}-\d{2}-\d{2}$/.test(p[0]) && typeof p[1] === 'number')
    if (!pts.length) continue
    const row = { id, country: 'US', ...m, points: pts }
    const at = m.after ? out.findIndex(s => s.id === m.after) : -1
    if (at >= 0) out.splice(at + 1, 0, row); else out.push(row)
  }
  return out
}
