// E-Wave: contagem automática de ondas de Elliott — determinística, sem dados inventados.
// Módulo puro (node --test). Entrada: barras diárias { time, open, high, low, close } em ordem crescente.
//
// Algoritmo (resumo):
//  1) Pivôs multi-escala: ZigZag sobre máximas/mínimas com limiares proporcionais ao ATR% (volatilidade média diária).
//     Grau maior (d0) ≈ 2,6× o intermediário (d1) ≈ 2,6× o menor (d2). A sensibilidade escolhe o multiplicador.
//  2) Busca de contagens no grau maior: sequências de pivôs alternados (cada trecho tem o início e o fim como extremos)
//     rotuladas 0-1-2-3-4-5-A-B-C, terminando no último pivô. Regras rígidas eliminam; diretrizes pontuam.
//  3) Subondas: dentro de cada onda do grau maior (e da onda em curso), o ZigZag d1 é ajustado a 1-5 (ondas de impulso)
//     ou A-B-C (correções). Dentro da subonda em curso, o d2 faz o mesmo (3º grau).
//  4) Projeções de Fibonacci a partir do estado da melhor contagem (alvos, retrações e nível de invalidação).
//  Sem contagem válida → null (a tela mostra "—").

export const LABELS = ['0', '1', '2', '3', '4', '5', 'A', 'B', 'C']
export const MIN_SCORE = 35
export const SENS = { fine: 3, normal: 5, coarse: 8 }
const DEG_STEP = 2.6

/** ATR% mediano (true range ÷ fechamento anterior) — robusto a dias extremos */
export function atrPct(rows) {
  const tr = []
  for (let i = 1; i < rows.length; i++) {
    const pc = rows[i - 1].close
    if (!(pc > 0)) continue
    tr.push(Math.max(rows[i].high - rows[i].low, Math.abs(rows[i].high - pc), Math.abs(rows[i].low - pc)) / pc)
  }
  if (!tr.length) return null
  tr.sort((a, b) => a - b)
  return tr[Math.floor(tr.length / 2)]
}

/**
 * ZigZag percentual sobre máxima/mínima entre os índices [from, to]. Reversão quando o preço anda `thr` (fração) contra o
 * extremo corrente. Com `startType` ('L' | 'H') o 1º pivô é a própria barra `from`. O último pivô é provisório (prov: true).
 */
export function zigzag(rows, thr, from = 0, to = rows.length - 1, startType = null) {
  const piv = []
  if (to - from < 1 || !(thr > 0)) return piv
  let up, ext, ei
  if (startType) {
    piv.push({ i: from, p: startType === 'L' ? rows[from].low : rows[from].high, t: startType })
    up = startType === 'L'; ext = up ? rows[from].high : rows[from].low; ei = from
    if (from + 1 <= to) { ext = up ? -Infinity : Infinity }
  } else {
    let hi = rows[from].high, hiI = from, lo = rows[from].low, loI = from, k = from + 1
    for (; k <= to; k++) {
      if (rows[k].high > hi) { hi = rows[k].high; hiI = k }
      if (rows[k].low < lo) { lo = rows[k].low; loI = k }
      if (hi >= lo * (1 + thr) || lo <= hi * (1 - thr)) break
    }
    if (k > to) return piv
    if (loI < hiI) { piv.push({ i: loI, p: lo, t: 'L' }); up = true; ext = -Infinity; from = loI }
    else { piv.push({ i: hiI, p: hi, t: 'H' }); up = false; ext = Infinity; from = hiI }
  }
  ei = from
  for (let i = from + 1; i <= to; i++) {
    const r = rows[i]
    if (up) {
      if (r.high > ext) { ext = r.high; ei = i }
      else if (r.low <= ext * (1 - thr)) { piv.push({ i: ei, p: ext, t: 'H' }); up = false; ext = r.low; ei = i }
    } else {
      if (r.low < ext) { ext = r.low; ei = i }
      else if (r.high >= ext * (1 + thr)) { piv.push({ i: ei, p: ext, t: 'L' }); up = true; ext = r.high; ei = i }
    }
  }
  if (Number.isFinite(ext) && ei > piv[piv.length - 1].i) piv.push({ i: ei, p: ext, t: up ? 'H' : 'L', prov: true })
  return piv
}

/** proximidade (0..1) de uma razão aos alvos de Fibonacci (escala log; ±12% ≈ 0,6) */
export function fibFit(r, targets, tol = 0.12) {
  if (!(r > 0)) return 0
  let best = 0
  for (const f of targets) { const z = Math.log(r / f) / tol; best = Math.max(best, Math.exp(-0.5 * z * z)) }
  return best
}
const clamp01 = x => Math.max(0, Math.min(1, x))

/**
 * Avalia uma sequência de preços de pivôs x[0..m] (rótulos 0..m de LABELS) e durações (barras).
 * Devolve { valid, diagonal, rules[], guides[], score } — score 0..100 (só com valid).
 * `dev` = extremo da onda em curso depois do último pivô (para invalidar contagens já rompidas).
 */
export function evaluate(x, t, dev = null) {
  const m = x.length - 1
  const d = Math.sign(x[1] - x[0]) || 1
  const L = k => Math.abs(x[k] - x[k - 1])
  const T = k => Math.max(1, t[k] - t[k - 1])
  const rules = [], guides = []
  let valid = true, diagonal = false
  const rule = (id, ok, v) => { rules.push({ id, ok, v }); if (!ok) valid = false }
  if (m >= 2) rule('w2', d * (x[2] - x[0]) > 0, L(2) / L(1))
  if (m >= 3) rule('w3beyond', d * (x[3] - x[1]) > 0, (x[3] - x[1]) * d)
  if (m >= 4) {
    const overlap = d * (x[4] - x[1]) <= 0
    if (overlap) {
      // diagonal contrativa: 1 > 3 (> 5) e 2 > 4 — única exceção à sobreposição
      diagonal = L(3) < L(1) && L(4) < L(2) && (m < 5 || L(5) < L(3))
      rules.push({ id: 'w4', ok: diagonal, v: (x[4] - x[1]) * d, diagonal })
      if (!diagonal) valid = false
    } else rules.push({ id: 'w4', ok: true, v: (x[4] - x[1]) * d })
  }
  if (m >= 5) rule('w3short', !(L(3) < L(1) && L(3) < L(5)), L(3) / Math.max(L(1), L(5)))
  if (m >= 7) rule('b', L(7) <= 1.382 * L(6), L(7) / L(6))
  // a correção A-B-C fica dentro do impulso que corrige (não passa do início da onda 1 do mesmo grau)
  if (m >= 6) rule('abcin', d * (x[6] - x[0]) > 0 && (m < 8 || d * (x[8] - x[0]) > 0), null)
  // onda em curso não pode já ter rompido a contagem
  if (dev != null) {
    if (m === 1) rule('dev2', d * (dev - x[0]) > 0, null)
    if (m === 3 && !diagonal) rule('dev4', d * (dev - x[1]) > 0, null)
    if (m === 6) rule('devB', Math.abs(dev - x[6]) <= 1.382 * L(6), null)
    if (m === 5 || m === 7) rule('devABC', d * (dev - x[0]) > 0, null)
  }
  const g = (id, s, v) => guides.push({ id, s: clamp01(s), v })
  if (m >= 2) g('w2fib', fibFit(L(2) / L(1), [0.5, 0.618, 0.382, 0.786]), L(2) / L(1))
  if (m >= 3) g('w3fib', fibFit(L(3) / L(1), [1.618, 2.618, 1.0]), L(3) / L(1))
  if (m >= 4) g('w4fib', fibFit(L(4) / L(3), [0.382, 0.236, 0.5]), L(4) / L(3))
  if (m >= 5) g('w5fib', Math.max(fibFit(L(5) / L(1), [1, 0.618, 1.618]), fibFit(L(5) / Math.abs(x[3] - x[0]), [0.618])), L(5) / L(1))
  if (m >= 4) {
    const r2 = L(2) / L(1), r4 = L(4) / L(3)
    const depth = clamp01(Math.abs(r2 - r4) / 0.3), time = clamp01(Math.abs(Math.log(T(2) / T(4))) / Math.log(3))
    g('alt', Math.max(depth, time), r2 - r4)
  }
  if (m >= 3) {
    let s = 0, n = 0
    for (let k = 2; k <= m; k++) { const z = Math.log(T(k) / T(k - 1)) / Math.log(5); s += Math.exp(-0.5 * z * z); n++ }
    g('prop', s / n, null)
  }
  if (m >= 6) g('afib', fibFit(L(6) / Math.abs(x[5] - x[0]), [0.382, 0.5, 0.618]), L(6) / Math.abs(x[5] - x[0]))
  if (m >= 7) g('bfib', fibFit(L(7) / L(6), [0.5, 0.618, 0.786, 1]), L(7) / L(6))
  if (m >= 8) g('cfib', fibFit(L(8) / L(6), [1, 1.618, 0.618]), L(8) / L(6))
  const mean = guides.length ? guides.reduce((a, b) => a + b.s, 0) / guides.length : 0
  const complete = m >= 5 ? 1 : m === 4 ? 0.92 : m === 3 ? 0.85 : 0.7
  const score = valid ? Math.round(100 * mean * complete * (diagonal ? 0.75 : 1)) : 0
  return { valid, diagonal, rules, guides, score, dir: d }
}

/** A-B-C isolado (subondas corretivas): B ≤ 138,2% de A; diretrizes B/A e C/A */
export function evaluateABC(x, t) {
  const L = k => Math.abs(x[k] - x[k - 1])
  const rules = [{ id: 'b', ok: L(2) <= 1.382 * L(1), v: L(2) / L(1) }]
  const guides = [
    { id: 'bfib', s: fibFit(L(2) / L(1), [0.5, 0.618, 0.786, 1]), v: L(2) / L(1) },
  ]
  if (x.length > 3) guides.push({ id: 'cfib', s: fibFit(L(3) / L(1), [1, 1.618, 0.618]), v: L(3) / L(1) })
  const valid = rules.every(r => r.ok)
  const mean = guides.reduce((a, b) => a + b.s, 0) / guides.length
  return { valid, diagonal: false, rules, guides, score: valid ? Math.round(100 * mean * (x.length > 3 ? 1 : 0.8)) : 0, dir: Math.sign(x[1] - x[0]) || 1 }
}

/** próximos pivôs válidos a partir de P[s]: tipo oposto, extremo do trecho, sem romper P[s] no caminho */
function nexts(P, s, stop) {
  const out = []
  const a = P[s], up = a.t === 'L'
  let best = up ? -Infinity : Infinity
  for (let j = s + 1; j <= stop; j++) {
    const q = P[j]
    if (q.t === a.t) { if (up ? q.p < a.p : q.p > a.p) break; continue }
    if (up ? q.p > best : q.p < best) { best = q.p; out.push(j) }
  }
  return out
}

/** todas as sequências de P[s]..P[end] com exatamente `k` trechos (ou ≤ k se `upTo`) */
function paths(P, s, end, k, upTo = false) {
  const res = []
  const walk = (cur, acc) => {
    if (cur === end && (upTo ? acc.length > 1 : acc.length === k + 1)) res.push(acc.slice())
    if (acc.length === k + 1 || cur === end) return
    for (const j of nexts(P, cur, end)) { acc.push(j); walk(j, acc); acc.pop() }
  }
  walk(s, [s])
  return res
}

const devExt = (rows, from, lastUp) => {
  let e = null
  for (let i = from + 1; i < rows.length; i++) e = e == null ? (lastUp ? rows[i].low : rows[i].high) : lastUp ? Math.min(e, rows[i].low) : Math.max(e, rows[i].high)
  return e
}

/** contagens no grau maior: rótulos 0..m (m = 3..8) terminando no último pivô (ou no penúltimo, se o último é provisório) */
export function countsAt(rows, P) {
  const out = []
  if (P.length < 4) return out
  const ends = [P.length - 1]
  if (P[P.length - 1].prov && P.length >= 5) ends.push(P.length - 2)
  for (const end of ends) {
    for (let s = 0; s < end; s++) {
      for (const path of paths(P, s, end, 8, true)) {
        const m = path.length - 1
        if (m < 3) continue
        const pts = path.map(j => P[j])
        const lastUp = pts[m].p > pts[m - 1].p
        const ev = evaluate(pts.map(p => p.p), pts.map(p => p.i), devExt(rows, pts[m].i, lastUp))
        if (!ev.valid || ev.score <= 0) continue
        const cov = (pts[m].i - pts[0].i) / Math.max(1, rows.length - 1)
        const score = Math.round(ev.score * (0.6 + 0.4 * clamp01(cov * 1.25)))
        out.push({ ...ev, score, m, pts: pts.map((p, k) => ({ i: p.i, p: p.p, t: p.t, label: LABELS[k], prov: !!p.prov })) })
      }
    }
  }
  out.sort((a, b) => b.score - a.score || b.m - a.m || a.pts[0].i - b.pts[0].i)
  return out
}

const IMPULSIVE = new Set(['1', '3', '5', 'A', 'C'])

/**
 * Subondas de um trecho [a → b] (b = null: onda em curso até a última barra) no limiar `thr`.
 * kind: 'impulse' (1-5; A/C aceitam também a-b-c) ou 'abc'. Devolve { kind, pts[], score } ou null.
 */
export function subCount(rows, a, b, kind, thr, allowAbc = false) {
  const end = b ? b.i : rows.length - 1
  if (end - a.i < 4) return null
  const z = zigzag(rows, thr, a.i, end, a.t)
  let P = z
  if (b) {
    P = z.filter((q, k) => k === 0 || (q.i < b.i && !q.prov))
    while (P.length > 1 && P[P.length - 1].t === b.t) P.pop()
    P.push({ i: b.i, p: b.p, t: b.t })
  }
  if (P.length < 3) return null
  const tryKind = (kd) => {
    const n = kd === 'impulse' ? 5 : 3
    let best = null
    const ends = b ? [P.length - 1] : [P.length - 1, P.length - 2].filter(e => e > 0)
    for (const e of ends) {
      for (const path of paths(P, 0, e, n, !b)) {
        const pts = path.map(j => P[j])
        if (b && pts.length !== n + 1) continue
        const x = pts.map(p => p.p), t = pts.map(p => p.i)
        const lastUp = x[x.length - 1] > x[x.length - 2]
        const ev = kd === 'impulse' ? evaluate(x, t, b ? null : devExt(rows, pts[pts.length - 1].i, lastUp)) : evaluateABC(x, t)
        if (!ev.valid) continue
        if (!best || ev.score > best.score || (ev.score === best.score && pts.length > best.pts.length)) {
          const labs = kd === 'impulse' ? LABELS : ['0', 'A', 'B', 'C']
          best = { kind: kd, score: ev.score, pts: pts.map((p, k) => ({ i: p.i, p: p.p, t: p.t, label: labs[k] })) }
        }
      }
    }
    return best
  }
  const r = tryKind(kind)
  if (r || kind === 'abc' || !allowAbc) return r
  return tryKind('abc')
}

/**
 * Subondas com limiar adaptado ao tamanho da onda: começa em ~1/2,5 da amplitude do trecho e desce (×0,75) até `minThr`
 * (≈ 1,2× ATR%) — a primeira contagem válida vence. Determinístico.
 */
export function fitSub(rows, a, b, kind, allowAbc, minThr) {
  const end = b ? b.i : rows.length - 1
  let hi = -Infinity, lo = Infinity
  for (let i = a.i; i <= end; i++) { hi = Math.max(hi, rows[i].high); lo = Math.min(lo, rows[i].low) }
  const amp = lo > 0 ? hi / lo - 1 : 0
  for (let t = amp / 2.5, k = 0; t >= minThr && k < 12; t *= 0.75, k++) {
    const r = subCount(rows, a, b, kind, t, allowAbc)
    if (r && r.pts.length > (b ? 0 : 2)) return { ...r, thr: t }
  }
  return null
}

/** projeções de Fibonacci a partir do estado da contagem */
export function projections(c, lastClose) {
  const x = c.pts.map(p => p.p), m = c.m, d = c.dir
  const L = k => Math.abs(x[k] - x[k - 1])
  const out = []
  const add = (wave, kind, ratio, base, price) => { if (Number.isFinite(price) && price > 0) out.push({ wave, kind, ratio, base, price }) }
  const retr = (wave, k, rs) => rs.forEach(r => add(wave, 'retr', r, `W${LABELS[k]}`, x[k] - Math.sign(x[k] - x[k - 1]) * r * L(k)))
  const dev = lastClose
  if (m === 1) { retr('2', 1, [0.382, 0.5, 0.618]); add('2', 'invalid', null, 'W0', x[0]) }
  if (m === 2) [1, 1.618, 2.618].forEach(r => add('3', 'target', r, 'W1', x[2] + d * r * L(1)))
  if (m === 2) add('3', 'invalid', null, 'W0', x[0])
  if (m === 3) { retr('4', 3, [0.236, 0.382, 0.5]); if (!c.diagonal) add('4', 'invalid', null, 'W1', x[1]) }
  if (m === 4) {
    add('5', 'target', 1, 'W1', x[4] + d * L(1))
    add('5', 'target', 0.618, 'W0-3', x[4] + d * 0.618 * Math.abs(x[3] - x[0]))
    // regra: a onda 3 não pode ser a mais curta — se 3 < 1, a 5 tem de acabar antes de passar o tamanho da 3
    if (L(3) < L(1)) add('5', 'cap', 1, 'W3', x[4] + d * L(3))
    add('5', 'invalid', null, 'W1', x[1])
  }
  if (m === 5) { [0.382, 0.5, 0.618].forEach(r => add('A', 'retr', r, 'W0-5', x[5] - d * r * Math.abs(x[5] - x[0]))); add('A', 'zone', null, 'W4', x[4]) }
  if (m === 6) { retr('B', 6, [0.5, 0.618, 0.786]); add('B', 'invalid', 1.382, 'WA', x[6] + d * 1.382 * L(6)) }
  if (m === 7) { [1, 1.618, 0.618].forEach(r => add('C', 'target', r, 'WA', x[7] - d * r * L(6))) }
  if (m === 8) { [0.382, 0.5, 0.618].forEach(r => add('1', 'retr', r, 'WA-C', x[8] + d * r * Math.abs(x[8] - x[5]))) }
  return out.map(o => ({ ...o, dist: dev > 0 ? o.price / dev - 1 : null }))
}

/** análise completa. sens: 'fine' | 'normal' | 'coarse' */
export function analyze(rows, sens = 'normal', kMul = null) {
  const atr = atrPct(rows)
  if (!rows || rows.length < 30 || !atr) return null
  // kMul: multiplicador explicito
  const d1 = (kMul ?? (SENS[sens] || SENS.normal)) * atr
  let d0 = d1 * DEG_STEP
  let P = zigzag(rows, d0)
  for (let k = 0; k < 8 && P.length < 7 && d0 > d1 * 1.25; k++) { d0 *= 0.85; P = zigzag(rows, d0) }
  const d2 = Math.max(d1 / DEG_STEP, atr * 1.2)  // piso do limiar das subondas
  // contagens no grau maior em duas resoluções (d0 e d0/1,6): a busca pode pular pivôs, então a mais fina também
  // contém as contagens largas; a cobertura e as diretrizes decidem. Duplicatas (mesmos pivôs) saem.
  const Pm = zigzag(rows, d0 / 1.6).slice(-60)
  const seen = new Set(), counts = []
  for (const c of [...countsAt(rows, P), ...countsAt(rows, Pm)]) {
    const key = c.pts.map(p => p.i + p.label).join('|')
    if (!seen.has(key)) { seen.add(key); counts.push(c) }
  }
  counts.sort((a, b) => b.score - a.score || b.m - a.m || a.pts[0].i - b.pts[0].i)
  const good = counts.filter(c => c.score >= MIN_SCORE)
  const best = good[0] || null
  const state = c => c.m
  const alt = best ? good.find(c => state(c) !== state(best) || c.pts[0].i !== best.pts[0].i) || null : null
  const lastClose = rows[rows.length - 1].close
  let subs = [], minors = [], current = null
  const ABC = ['0', 'A', 'B', 'C']
  if (best) {
    const pts = best.pts
    for (let k = 1; k < pts.length; k++) {
      const lab = pts[k].label
      const sc = fitSub(rows, pts[k - 1], pts[k], IMPULSIVE.has(lab) ? 'impulse' : 'abc', lab === 'A' || lab === 'C', d2)
      if (sc) subs.push({ wave: lab, ...sc, developing: false })
    }
    // onda em curso: próximo rótulo depois do último pivô
    const nextLab = LABELS[best.m + 1] || null
    current = { label: nextLab, from: pts[pts.length - 1] }
    if (nextLab) {
      const dev = fitSub(rows, pts[pts.length - 1], null, IMPULSIVE.has(nextLab) ? 'impulse' : 'abc', nextLab === 'A' || nextLab === 'C', d2)
      if (dev && dev.pts.length > 1) subs.push({ wave: nextLab, ...dev, developing: true })
    }
    // 3º grau (menor): dentro de cada subonda da onda maior mais recente (e da subonda em curso)
    const lastSub = subs[subs.length - 1]
    if (lastSub) {
      const sp = lastSub.pts, labs = sp.map(p => p.label)
      for (let k = 1; k < sp.length; k++) {
        const lab = labs[k]
        const mn = fitSub(rows, sp[k - 1], sp[k], IMPULSIVE.has(lab) ? 'impulse' : 'abc', lab === 'A' || lab === 'C', atr)
        if (mn) minors.push({ wave: lab, parent: lastSub.wave, ...mn, developing: false })
      }
      if (lastSub.developing) {
        const curSub = lastSub.kind === 'impulse' ? LABELS[sp.length] : ABC[sp.length]
        if (curSub) {
          const mn = fitSub(rows, sp[sp.length - 1], null, IMPULSIVE.has(curSub) ? 'impulse' : 'abc', curSub === 'A' || curSub === 'C', atr)
          if (mn && mn.pts.length > 1) minors.push({ wave: curSub, parent: lastSub.wave, ...mn, developing: true })
        }
      }
    }
  }
  return {
    atr, thr: { d0, d1, d2 }, pivots: P, best, alt, subs, minors, current,
    proj: best ? projections(best, lastClose) : [], altProj: alt ? projections(alt, lastClose) : [], lastClose,
  }
}

/**
 * Canal de tendência do impulso (índice de barra → preço): base pelos fins das ondas 2 e 4, paralela pelo fim da 3.
 * Com a onda 4 ainda em curso (m = 3), base 0→2 e paralela pelo fim da 1 (projeta a região da 4). null sem estrutura.
 */
export function channel(c) {
  if (!c || c.m < 3) return null
  const P = c.pts
  const [a, b, t] = c.m >= 4 ? [P[2], P[4], P[3]] : [P[0], P[2], P[1]]
  if (b.i === a.i) return null
  const slope = (b.p - a.p) / (b.i - a.i)
  return { from: a.i, slope, base: i => a.p + slope * (i - a.i), top: i => t.p + slope * (i - t.i), kind: c.m >= 4 ? '2-4' : '0-2' }
}

/** caminho projetado da próxima onda: do último pivô até o alvo principal, com duração pela onda de referência (aprox.) */
export function projPath(c) {
  if (!c) return null
  const P = c.pts, m = c.m, d = c.dir, x = P.map(p => p.p), ix = P.map(p => p.i)
  const L = k => Math.abs(x[k] - x[k - 1]), D = k => Math.max(1, ix[k] - ix[k - 1])
  const last = P[m]
  let wave, price, dur, ratio, base
  if (m === 1) { wave = '2'; ratio = 0.618; base = 'W1'; price = x[1] - d * 0.618 * L(1); dur = 0.618 * D(1) }
  else if (m === 2) { wave = '3'; ratio = 1.618; base = 'W1'; price = x[2] + d * 1.618 * L(1); dur = 1.618 * D(1) }
  else if (m === 3) { wave = '4'; ratio = 0.382; base = 'W3'; price = x[3] - d * 0.382 * L(3); dur = D(2) }
  else if (m === 4) { wave = '5'; ratio = 1; base = 'W1'; price = x[4] + d * L(1); dur = D(1) }
  else if (m === 5) { wave = 'A'; ratio = 0.382; base = 'W0-5'; price = x[5] - d * 0.382 * Math.abs(x[5] - x[0]); dur = 0.382 * (ix[5] - ix[0]) }
  else if (m === 6) { wave = 'B'; ratio = 0.618; base = 'WA'; price = x[6] + d * 0.618 * L(6); dur = 0.618 * D(6) }
  else if (m === 7) { wave = 'C'; ratio = 1; base = 'WA'; price = x[7] - d * L(6); dur = D(6) }
  else return null
  if (!(price > 0)) return null
  return { wave, ratio, base, from: { i: last.i, p: last.p }, to: { i: last.i + Math.max(2, Math.round(dur)), p: price } }
}

/**
 * Divergência preço × RSI entre as ondas 3 e 5: o preço da 5 vai além da 3, mas o RSI fica aquém.
 * Com a 5 em curso (m = 4), usa o extremo desde a 4 se já passou da 3 (provisória). rsiArr alinhado às barras.
 */
export function rsiDivergence(c, rows, rsiArr) {
  if (!c || c.m < 4) return null
  const d = c.dir, P = c.pts
  const p3 = P[3]
  let p5 = c.m >= 5 ? P[5] : null
  if (!p5) {
    let best = null
    for (let i = P[4].i + 1; i < rows.length; i++) { const v = d > 0 ? rows[i].high : rows[i].low; if (best == null || d * (v - best.p) > 0) best = { i, p: v } }
    if (!best || d * (best.p - p3.p) <= 0) return null
    p5 = { ...best, prov: true }
  }
  const r3 = rsiArr[p3.i], r5 = rsiArr[p5.i]
  if (r3 == null || r5 == null) return null
  const priceBeyond = d * (p5.p - p3.p) > 0
  return { i3: p3.i, i5: p5.i, p3: p3.p, p5: p5.p, r3, r5, divergence: priceBeyond && d * (r5 - r3) < 0, prov: !!p5.prov || !!P[5]?.prov }
}

/** tamanho de cada onda: variação absoluta e %, duração (barras) e razão de referência (retração ou × onda 1 / × A) */
export function waveSizes(pts) {
  const out = []
  const x = pts.map(p => p.p)
  const L = k => Math.abs(x[k] - x[k - 1])
  for (let k = 1; k < pts.length; k++) {
    const lab = pts[k].label
    let ratio = null, ref = null
    if (lab === '2' || lab === '4' || lab === 'B') { ratio = L(k) / L(k - 1); ref = 'retr' }
    else if ((lab === '3' || lab === '5') && pts.length > 1) { ratio = L(k) / L(1); ref = 'W1' }
    else if (lab === 'C' && k >= 2 && pts[k - 2].label === 'A') { ratio = L(k) / L(k - 2); ref = 'WA' }
    else if (lab === 'A' && k >= 6) { ratio = L(k) / Math.abs(x[k - 1] - x[0]); ref = 'W0-5' }
    out.push({ label: lab, from: pts[k - 1], to: pts[k], abs: x[k] - x[k - 1], pct: x[k - 1] > 0 ? x[k] / x[k - 1] - 1 : null, bars: pts[k].i - pts[k - 1].i, ratio, ref })
  }
  return out
}

// ---------- janela de análise fixa (zoom/arrasto só mudam a visão) ----------
/** barras visíveis (índices 0..n-1) a partir da faixa lógica do gráfico; a margem direita (índices ≥ n) não conta */
export function visibleBars(range, n) {
  if (!range || !(n > 0) || !Number.isFinite(range.from) || !Number.isFinite(range.to)) return null
  const lo = Math.max(0, Math.min(n - 1, Math.round(range.from)))
  const hi = Math.max(0, Math.min(n - 1, Math.round(range.to)))
  return hi >= lo ? { lo, hi } : null
}
/** limiar: a visão "difere materialmente" da janela analisada quando menos de 70% da janela está visível, ou quando a
 *  visão mostra barras fora da janela em mais de 10% do tamanho dela (mín. 3 barras). Pequenos ajustes não contam. */
export const VIEW_COVER_MIN = 0.7
export const VIEW_OUTSIDE_MAX = 0.1
export function viewDiffers(visible, win) {
  if (!visible || !win) return false
  const len = win.hi - win.lo + 1
  if (!(len > 0)) return false
  const inside = Math.max(0, Math.min(visible.hi, win.hi) - Math.max(visible.lo, win.lo) + 1)
  const outside = Math.max(0, win.lo - visible.lo) + Math.max(0, visible.hi - win.hi)
  return inside / len < VIEW_COVER_MIN || outside > Math.max(3, len * VIEW_OUTSIDE_MAX)
}

/**
 * Analise com grau adaptativo: tenta o grau escolhido e, se nenhuma contagem passa nas regras com a pontuacao minima,
 * desce para graus mais finos (limiar do zigue-zague menor), ate 1x ATR%. Regras e pontuacao minima continuam as mesmas.
 * Devolve a analise com auto: null (grau escolhido) ou { sens, k } do grau usado.
 */
export const FINER_K = [2.5, 2, 1.5, 1.2, 1]
export function analyzeAuto(rows, sens = 'normal') {
  const order = ['coarse', 'normal', 'fine']
  const i0 = Math.max(0, order.indexOf(sens))
  const tries = order.slice(i0).map(s => ({ sens: s, k: null }))
  for (const k of FINER_K) if (k < SENS.fine) tries.push({ sens: 'fine', k })
  let first = null
  for (const t of tries) {
    const a = analyze(rows, t.sens, t.k)
    if (!first) first = a
    if (a?.best) return { ...a, auto: t.k != null ? { sens: 'finer', k: t.k } : t.sens !== sens ? { sens: t.sens, k: SENS[t.sens] } : null }
  }
  return first ? { ...first, auto: null } : null
}
