'use client'
/** Modal de metodologia da função atual (botão "?" da TopBar). KaTeX renderiza as fórmulas em HTML estático. */
import React, { useEffect, useRef, useSyncExternalStore } from 'react'
import { fmtDateFull } from '../../lib/dates'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { X } from 'lucide-react'
import { FUNCTION_LIST } from '@/constants/functions'
import { HELP } from '@/lib/helpContent'
import { getHelp, subscribeHelp } from '@/lib/help'
import { getRefs, subscribeRefs } from '@/lib/refDates'
import { en } from '@/lib/enText'
import { lang } from '@/lib/settings'
import { t } from '@/lib/i18n'

// rótulo do arquivo na lista de datas; arquivos com nome de fonte ganham um nome neutro
const REF_ALIAS: Record<string, string | [string, string]> = { focus: 'survey', wirp: ['implied path', 'trajetória implícita'], fuel: ['pump prices', 'preços nas bombas'] }
// arquivos por ativo (pasta/ATIVO) ganham um nome legível em vez do caminho interno
const DIR_LABEL: Record<string, [string, string]> = { corp: ['Company data', 'Dados da empresa'], mov: ['Index movers', 'Contribuição por ação'] }
const refLabel = (p: string) => {
  const k = p.replace(/\.json$/, '')
  const alias = REF_ALIAS[k]
  if (alias) return Array.isArray(alias) ? alias[lang() === 'pt' ? 1 : 0] : alias
  const m = /^([a-z]+)\/(.+)$/.exec(k), dl = m && DIR_LABEL[m[1]]
  return dl ? `${lang() === 'pt' ? dl[1] : dl[0]} — ${m![2].replace(/\.SA$/, '')}` : k
}

// tex vem só de helpContent (estático); trust:false bloqueia \href/\url/\includegraphics e o catch devolve texto escapado
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const tex = (s: string) => { try { return katex.renderToString(s, { displayMode: true, throwOnError: false, output: 'html', trust: false, maxExpand: 1000 }) } catch { return esc(s) } }
/** Traduz strings também dentro de fragmentos/elementos (notas e fontes às vezes chegam como JSX). */
const tr = (n: React.ReactNode): React.ReactNode => {
  if (typeof n === 'string') return en(n)
  if (Array.isArray(n)) return n.map((x, i) => <React.Fragment key={i}>{tr(x)}</React.Fragment>)
  if (React.isValidElement(n)) { const p: any = n.props; return p && 'children' in p ? React.cloneElement(n as any, undefined, tr(p.children)) : n }
  return n
}

export default function HelpModal({ code, onClose }: { code: string; onClose: () => void }) {
  const reg = useSyncExternalStore(subscribeHelp, getHelp, () => null)
  const refs = useSyncExternalStore(subscribeRefs, getRefs, () => [])
  const c = (reg?.code || code || 'HOME').toUpperCase()
  const pt = lang() === 'pt'
  const fi = FUNCTION_LIST.find(f => f.code === c)
  const doc = HELP[c]
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k); box.current?.focus()
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  // dica do duplo clique aparece quando há um gráfico na tela (marcado por attachChartInteractions)
  const hasChart = typeof document !== 'undefined' && !!document.querySelector('[data-qt-chart]')
  const note = reg?.code?.toUpperCase() === c ? reg.note : undefined
  const intro = doc ? (pt ? doc.pt : doc.en) : fi ? `${pt ? fi.pt : fi.desc}.` : (pt ? HELP.HOME.pt : HELP.HOME.en)
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-3" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }} data-audit-help>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="qt-help-title" id="qt-help"
        className="w-full max-w-[760px] max-h-[86vh] overflow-y-auto border border-[#333] bg-[#0b0b0b] text-[#d9d9d9] font-mono text-[13px] leading-relaxed outline-none shadow-2xl">
        <div className="sticky top-0 flex items-center gap-2 border-b border-[#333] bg-[#111] px-3 py-2">
          <span className="font-bold text-[#FFA028]">{c === 'HOME' ? 'QT' : c}</span>
          <span id="qt-help-title" className="text-white">{fi ? (pt ? fi.pt : fi.desc) : 'Quant Terminal'} — {t('help.title')}</span>
          <button type="button" onClick={onClose} aria-label={t('help.close')} className="ml-auto p-1 text-[#FFA028] hover:text-white"><X className="w-4 h-4" aria-hidden /></button>
        </div>
        <div className="px-4 py-3 space-y-3">
          <p>{intro}</p>
          {doc?.formulas?.length ? <div className="space-y-2">
            <div className="text-[12px] font-bold text-[#FFA028]">{t('help.formulas')}</div>
            {doc.formulas.map((f, i) => <div key={i} className="border border-[#222] bg-[#070707] px-3 py-1">
              <div className="overflow-x-auto text-white katex-qt" dangerouslySetInnerHTML={{ __html: tex(f.tex) }} />
              {(pt ? f.pt : f.en) && <div className="pb-1 text-[12px] text-[#9a9a9a]">{pt ? f.pt : f.en}</div>}
            </div>)}
          </div> : null}
          {hasChart && <div data-help-chart><div className="text-[12px] font-bold text-[#FFA028]">{t('help.chart')}</div><div className="text-[12px] text-[#bdbdbd]">{t('help.chartHint')}</div></div>}
          {note && <div><div className="text-[12px] font-bold text-[#FFA028]">{t('help.notes')}</div><div className="text-[12px] text-[#bdbdbd]">{tr(note)}</div></div>}
          {refs.length > 0 && <div data-help-refs><div className="text-[12px] font-bold text-[#FFA028]">{t('ref.title')}</div>
            <ul className="text-[12px] text-[#bdbdbd]">{refs.map(r => <li key={r.path}>
              <span className="text-[#8a8a8a]">{refLabel(r.path)}</span>: {r.kind === 'generated' ? `${t('ref.generated')} ` : ''}<span className="text-white">{fmtDateFull(r.date)}</span>{r.official ? <span className="text-[#3DDC84]"> — {t('ref.official')}</span> : null}
            </li>)}</ul></div>}
          <div className="border-t border-[#222] pt-2 text-[11px] text-[#777]">{t('fn.edu')}</div>
        </div>
      </div>
    </div>
  )
}
