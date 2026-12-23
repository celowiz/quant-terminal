// Futuros contínuos: fechamento anterior do mesmo contrato e vencimento gravados pelo pipeline (tickers.json / futures.json).

const MON_PT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** '2027-03' -> 'mar/27' (PT) ou 'Mar/27' (EN); inválido -> null */
export function expiryLabel(expiry, lang) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(expiry || ''))
  if (!m) return null
  const i = Number(m[2]) - 1
  if (i < 0 || i > 11) return null
  return `${(lang === 'pt' ? MON_PT : MON_EN)[i]}/${m[1].slice(2)}`
}

/**
 * Fechamento anterior de referência para a variação do dia de um futuro.
 * meta: { prev_close, prev_date } do tickers.json. lastDate: data da última barra exibida.
 * Só vale quando a última barra é posterior a prev_date (a barra do pregão seguinte) e não há barra mais nova.
 * Sem referência gravada, devolve null e a tela usa a barra anterior da série.
 */
export function futuresPrevClose(meta, lastDate) {
  if (!meta || !(meta.prev_close > 0) || !meta.prev_date || !lastDate) return null
  return lastDate > meta.prev_date ? meta.prev_close : null
}
