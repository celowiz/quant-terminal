/** Divulgações oficiais do Brasil ao vivo: arquivo br.json do monitor de dados do site (branch live).
 *  sgs: { código: [[AAAA-MM-DD, valor]] }; sidra: { id: [[código do período, rótulo, valor]] } (mesmo formato do ecst.json).
 *  Regras: só entra ponto com data e valor válidos; um valor ao vivo nunca volta no tempo (ponto mais antigo que o último
 *  publicado é ignorado); sem o arquivo, fica o retrato diário. Nada é estimado. */

const isoOk = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
const numOk = v => typeof v === 'number' && Number.isFinite(v)

/** pontos [data ISO, valor] do retrato + pontos ao vivo (só datas ≥ último ponto publicado). */
export function mergeLivePoints(points, live) {
  const base = (points || []).map(p => [p[0], p[1]])
  if (!Array.isArray(live) || !live.length) return base
  const last = base.length ? base[base.length - 1][0] : ''
  const m = new Map(base.map(p => [p[0], p[1]]))
  for (const p of live) {
    if (!Array.isArray(p) || !isoOk(p[0]) || !numOk(p[1]) || p[0] < last) continue
    m.set(p[0], p[1])
  }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
}

/** pontos do SIDRA [código, rótulo, valor]: mesmo critério. */
export function mergeSidraPoints(points, live) {
  const base = (points || []).map(p => [p[0], p[1], p[2]])
  if (!Array.isArray(live) || !live.length) return base
  const last = base.length ? String(base[base.length - 1][0]) : ''
  const m = new Map(base.map(p => [String(p[0]), p]))
  for (const p of live) {
    if (!Array.isArray(p) || !/^\d{6}$/.test(String(p[0])) || !numOk(p[2]) || String(p[0]) < last) continue
    m.set(String(p[0]), [String(p[0]), typeof p[1] === 'string' ? p[1] : '', p[2]])
  }
  return [...m.values()].sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : 0))
}

const META = {
  SGS7478: { id: 'SGS7478', country: 'BR', name: 'IPCA-15 – variação mensal', unit: '% m/m', freq: 'M' },
  IPCA15_12M: { id: 'IPCA15_12M', country: 'BR', name: 'IPCA-15 – acumulado 12 meses', unit: '% 12m', freq: 'M' },
}
const sidraIso = p => `${String(p[0]).slice(0, 4)}-${String(p[0]).slice(4)}-01`

/** Séries do ECON com o ao vivo: SGS do navegador (já mesclado antes) e, por cima, br.json (SGS e SIDRA).
 *  Se o retrato diário ainda não tem o IPCA-15 (mensal ou 12 meses), a linha é montada com o histórico do br.json
 *  e colocada logo depois do IPCA. */
export function econBrLive(series, br) {
  let out = (series || []).map(s => ({ ...s }))
  if (!br || typeof br !== 'object') return out
  const sgs = br.sgs && typeof br.sgs === 'object' ? br.sgs : {}
  const sidra = br.sidra && typeof br.sidra === 'object' ? br.sidra : {}
  out = out.map(s => {
    const m = /^SGS(\d+)$/.exec(s.id || '')
    if (s.country === 'BR' && m && Array.isArray(sgs[m[1]])) return { ...s, points: mergeLivePoints(s.points, sgs[m[1]]) }
    if (s.id === 'IPCA15_12M' && Array.isArray(sidra.ipca15_12m)) return { ...s, points: mergeLivePoints(s.points, sidra.ipca15_12m.map(p => [sidraIso(p), p[2]])) }
    return s
  })
  const place = (id, pts, afterIds) => {
    if (out.some(s => s.id === id) || !pts.length) return
    let at = out.length
    for (const a of afterIds) { const i = out.findIndex(s => s.id === a); if (i >= 0) { at = i + 1; break } }
    if (at === out.length) { const u = out.findIndex(s => s.country !== 'BR'); if (u >= 0) at = u }
    out.splice(at, 0, { ...META[id], points: pts })
  }
  if (Array.isArray(sgs['7478'])) place('SGS7478', mergeLivePoints([], sgs['7478']), ['SGS13522', 'SGS433'])
  if (Array.isArray(sidra.ipca15_12m)) place('IPCA15_12M', mergeLivePoints([], sidra.ipca15_12m.filter(p => Array.isArray(p)).map(p => [sidraIso(p), p[2]])), ['SGS7478', 'SGS13522', 'SGS433'])
  return out
}

/** ecst.json com o SIDRA ao vivo do br.json (inclui séries novas, como o IPCA-15 em 12 meses). */
export function ecstBrLive(ecst, br) {
  const sidra = br && br.sidra && typeof br.sidra === 'object' ? br.sidra : null
  if (!sidra) return ecst
  const list = ((ecst && ecst.sidra) || []).map(s => (Array.isArray(sidra[s.id]) ? { ...s, points: mergeSidraPoints(s.points, sidra[s.id]) } : s))
  for (const id of Object.keys(sidra)) {
    if (!list.some(s => s.id === id) && Array.isArray(sidra[id])) {
      const pts = mergeSidraPoints([], sidra[id])
      if (pts.length) list.push({ id, points: pts })
    }
  }
  return { ...(ecst || {}), sidra: list }
}

/** econ.json com as séries do SGS ao vivo do br.json (para telas que não consultam o SGS no navegador, como a ECST). */
export function econSgsLive(econ, br) {
  const sgs = br && br.sgs && typeof br.sgs === 'object' ? br.sgs : null
  if (!econ || !sgs) return econ
  return { ...econ, series: (econ.series || []).map(s => {
    const m = /^SGS(\d+)$/.exec(s.id || '')
    return s.country === 'BR' && m && Array.isArray(sgs[m[1]]) ? { ...s, points: mergeLivePoints(s.points, sgs[m[1]]) } : s
  }) }
}

const periodCode = per => {
  let m = /^(\d{2})\/(\d{4})$/.exec(per || ''); if (m) return m[2] + m[1]
  m = /^Q(\d)\/(\d{4})$/.exec(per || ''); if (m) return m[2] + String(+m[1]).padStart(2, '0')
  return null
}
const prevCode = (c, q) => { const y = +c.slice(0, 4), p = +c.slice(4); return p === 1 ? `${y - 1}${q ? '04' : '12'}` : `${y}${String(p - 1).padStart(2, '0')}` }
const refMonth = (day, k) => { let y = +day.slice(0, 4), m = +day.slice(5, 7) - k; while (m <= 0) { m += 12; y -= 1 } return `${y}${String(m).padStart(2, '0')}` }

/** série do br.json que dá o realizado de um evento do Brasil, e o código do período de referência. */
export function ecoBrSeries(e, br) {
  if (!e || e.country !== 'BR' || !br) return null
  const sidra = br.sidra || {}, sgs = br.sgs || {}
  const sid = e.series
  const S = pts => Object.fromEntries((pts || []).filter(p => Array.isArray(p)).map(p => [String(p[0]).slice(0, 4) + String(p[0]).slice(5, 7), p[1]]))
  const D = pts => Object.fromEntries((pts || []).filter(p => Array.isArray(p)).map(p => [String(p[0]), p[2]]))
  if (['ipca15', 'desemprego', 'pim', 'pmc', 'pms', 'pib_qq'].includes(sid)) return { ser: D(sidra[sid]), code: periodCode(e.period), q: sid === 'pib_qq' }
  if (sid === 'ipca') return { ser: S(sgs['433']), code: periodCode(e.period), q: false }
  if (typeof sid === 'string' && sid.startsWith('sgs:')) {
    const code = sid.slice(4)
    return { ser: S(sgs[code]), code: code === '24364' ? refMonth(e.time.slice(0, 10), 2) : periodCode(e.period), q: false }
  }
  if (/\bINPC\b/.test(`${e.event_pt || ''} ${e.event || ''}`)) return { ser: S(sgs['188']), code: periodCode(e.period), q: false }
  return null
}

/** Realizado dos eventos do Brasil na ECO a partir do br.json: só preenche o que está vazio, só depois da hora da
 *  divulgação e só quando o período de referência já existe na série. Marca `live` (● na tela). */
export function ecoBrFill(events, br, nowMs) {
  let filled = 0
  const out = (events || []).map(e => {
    if (!e || e.country !== 'BR' || e.actual != null || !br) return e
    const t = Date.parse(e.time)
    if (!Number.isFinite(t) || t > nowMs || e.time.slice(0, 10) > new Date(nowMs - 3 * 3600e3).toISOString().slice(0, 10)) return e
    const m = ecoBrSeries(e, br)
    if (!m || !m.code || !m.ser || !(m.code in m.ser) || !numOk(m.ser[m.code])) return e
    filled++
    const pc = prevCode(m.code, m.q)
    const prior = e.prior == null && pc in m.ser && numOk(m.ser[pc]) ? m.ser[pc] : e.prior
    return { ...e, actual: m.ser[m.code], prior, live: true }
  })
  return { events: out, filled }
}
