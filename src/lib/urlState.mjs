// Estado da tela na URL (links compartilháveis). Módulo puro (.mjs) para node --test sem bundler.
// Convenção (docs/url-state-audit.md): chaves curtas, valores legíveis, datas YYYY-MM-DD, janelas início..fim.
// Parâmetros iguais ao padrão são omitidos; valores desconhecidos ou inválidos são ignorados (cai no padrão).

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** data ISO válida (YYYY-MM-DD e dia existente) */
export function isISODate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/** texto livre curto e seguro (tickers, códigos de série etc.) */
const SAFE_TXT = /^[\w.\-^=:+ ~%À-ú]{1,60}$/

/** um dos valores permitidos (string). Comparação exata. */
export const oneOf = (allowed) => ({
  dec: (raw) => (allowed.includes(raw) ? raw : undefined),
  enc: (v) => String(v),
})

/** um dos valores permitidos (número): '5' → 5 se 5 estiver na lista */
export const numOf = (allowed) => ({
  dec: (raw) => { const n = Number(raw); return raw !== '' && allowed.includes(n) ? n : undefined },
  enc: (v) => String(v),
})

/** inteiro entre min e max */
export const int = (min = -1e9, max = 1e9) => ({
  dec: (raw) => (/^-?\d{1,10}$/.test(raw) && +raw >= min && +raw <= max ? +raw : undefined),
  enc: (v) => String(Math.round(v)),
})

/** número (decimal com ponto) entre min e max */
export const num = (min = -1e12, max = 1e12) => ({
  dec: (raw) => (/^-?\d{1,12}(\.\d{1,8})?$/.test(raw) && +raw >= min && +raw <= max ? +raw : undefined),
  enc: (v) => String(+(+v).toFixed(8)),
})

/** liga/desliga: '1' | '0' */
export const bool = {
  dec: (raw) => (raw === '1' ? true : raw === '0' ? false : undefined),
  enc: (v) => (v ? '1' : '0'),
}

/** texto curto validado por regex (padrão: caracteres seguros, até 60) */
export const text = (re = SAFE_TXT) => ({
  dec: (raw) => (re.test(raw) ? raw : undefined),
  enc: (v) => String(v),
})

/** data YYYY-MM-DD */
export const date = {
  dec: (raw) => (isISODate(raw) ? raw : undefined),
  enc: (v) => String(v),
}

/** janela de datas 'YYYY-MM-DD..YYYY-MM-DD' → { a, b } (a ≤ b) */
export const range = {
  dec: (raw) => {
    const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(raw)
    if (!m || !isISODate(m[1]) || !isISODate(m[2]) || m[1] > m[2]) return undefined
    return { a: m[1], b: m[2] }
  },
  enc: (v) => (v ? v.a + '..' + v.b : ''),
}

/** lista separada por vírgula; cada item validado pelo codec do item; itens inválidos derrubam a lista inteira */
export const list = (item, max = 20, min = 0) => ({
  dec: (raw) => {
    if (raw === '') return min === 0 ? [] : undefined
    const parts = raw.split(',')
    if (parts.length > max || parts.length < min) return undefined
    const out = []
    for (const p of parts) { const v = item.dec(p); if (v === undefined) return undefined; out.push(v) }
    return out
  },
  enc: (v) => v.map(x => item.enc(x)).join(','),
})

/** nullable: '' ou '-' → null; senão o codec */
export const opt = (c) => ({
  dec: (raw) => (raw === '' || raw === '-' ? null : c.dec(raw)),
  enc: (v) => (v == null ? '-' : c.enc(v)),
})

/** conjunto de chaves ligadas (Record<string, boolean>): 'R,F,D' → { R: true, F: true, D: true, S: false, ... } */
export const flags = (keys) => ({
  dec: (raw) => {
    const on = raw === '' || raw === '-' ? [] : raw.split(',')
    if (on.some(k => !keys.includes(k))) return undefined
    return Object.fromEntries(keys.map(k => [k, on.includes(k)]))
  },
  enc: (v) => keys.filter(k => v && v[k]).join(',') || '-',
})

/** registro de números/booleanos com chaves conhecidas: 'S:30.5,K:31,call:1' (valores ausentes ficam de fora) */
export const rec = (keys) => ({
  dec: (raw) => {
    if (raw === '' || raw === '-') return {}
    const out = {}
    for (const part of raw.split(',')) {
      const m = /^([A-Za-z]\w{0,11}):(-?\d{1,12}(?:\.\d{1,8})?|t|f)$/.exec(part)
      if (!m || !keys.includes(m[1])) return undefined
      out[m[1]] = m[2] === 't' ? true : m[2] === 'f' ? false : +m[2]
    }
    return out
  },
  enc: (v) => Object.keys(v || {}).filter(k => keys.includes(k) && v[k] != null && (typeof v[k] === 'boolean' || Number.isFinite(v[k])))
    .map(k => k + ':' + (v[k] === true ? 't' : v[k] === false ? 'f' : String(+(+v[k]).toFixed(8)))).join(',') || '-',
})

/** valor decodificado do parâmetro ou o padrão (ausente/inválido) */
export function decodeParam(search, key, codec, def) {
  let raw = null
  try { raw = new URLSearchParams(String(search || '').replace(/^\?/, '')).get(key) } catch { raw = null }
  if (raw == null) return def
  try { const v = codec.dec(raw); return v === undefined ? def : v } catch { return def }
}

/** true se o parâmetro existe e é válido */
export function hasParam(search, key, codec) {
  let raw = null
  try { raw = new URLSearchParams(String(search || '').replace(/^\?/, '')).get(key) } catch { raw = null }
  if (raw == null) return false
  try { return codec.dec(raw) !== undefined } catch { return false }
}

/** valor serializado ou null quando igual ao padrão (parâmetro omitido) */
export function encodeParam(codec, value, def) {
  const s = codec.enc(value)
  return s === codec.enc(def) ? null : s
}

/** aplica atualizações (null remove) mantendo os demais parâmetros e a ordem; devolve '' ou '?a=1&b=2' */
export function mergeSearch(search, updates) {
  const q = new URLSearchParams(String(search || '').replace(/^\?/, ''))
  for (const [k, v] of Object.entries(updates)) {
    if (v == null || v === '') q.delete(k)
    else q.set(k, v)
  }
  // vírgulas, pontos e dois-pontos legíveis no link
  const s = q.toString().replace(/%2C/gi, ',').replace(/%3A/gi, ':').replace(/%5E/gi, '^')
  return s ? '?' + s : ''
}
