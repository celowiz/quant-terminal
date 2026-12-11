'use client'
/** Redireciona um código antigo de função para o novo, mantendo o ativo, a query e a âncora: /ewav/SPY/ → /ewave/SPY/. */
import { useEffect } from 'react'
import { href, pathParts } from '../../lib/static'

export default function FnRedirect({ from, to }: { from: string; to: string }) {
  useEffect(() => {
    const parts = pathParts()
    const rest = parts.length > 1 && parts[0].toLowerCase() === from ? parts.slice(1).map(encodeURIComponent).join('/') + '/' : ''
    window.location.replace(href(`/${to}/${rest}`) + window.location.search + window.location.hash)
  }, [from, to])
  return <div className="px-6 py-10 font-mono text-[#FFA028]"><a className="underline" href={href(`/${to}/`)}>{to.toUpperCase()}</a></div>
}
