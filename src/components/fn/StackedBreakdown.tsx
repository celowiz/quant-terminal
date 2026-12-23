'use client'
import { tc } from '../../lib/themeRuntime'
/** Barras empilhadas de um detalhamento (ex.: vendas de casas novas por região) com a linha do total por cima,
 *  legenda com o último valor de cada série e eixo à direita. SVG próprio: leve e sem depender do gráfico de linhas. */
import React, { useEffect, useRef, useState } from 'react'
import { C, MONO, useFit, useFitH } from './kit'

export type StackPart = { key: string; label: string; color: string; values: (number | null)[] }

function niceStep(range: number, n = 5) {
  const raw = range / n, pow = Math.pow(10, Math.floor(Math.log10(raw) || 0)), r = raw / pow
  return (r >= 5 ? 5 : r >= 2 ? 2 : 1) * pow
}

export default function StackedBreakdown({ dates, total, parts, height = 300, totalLabel, totalColor = C.white, yLabel, locale = 'pt-BR', years = 5 }: {
  dates: string[]; total: (number | null)[]; parts: StackPart[]; height?: number; totalLabel: string; totalColor?: string; yLabel?: string; locale?: string; years?: number
}) {
  const box = useRef<HTMLDivElement | null>(null)
  const [W, setW] = useState(600)
  useEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(() => setW(Math.max(240, el.clientWidth)))
    ro.observe(el); setW(Math.max(240, el.clientWidth))
    return () => ro.disconnect()
  }, [])
  const fitH = useFitH(height, 140), { active } = useFit()
  const H = active ? fitH : Math.min(height, 300)
  // janela: últimos `years` anos
  const last = dates[dates.length - 1] || ''
  const from = last ? `${+last.slice(0, 4) - years}${last.slice(4)}` : ''
  const i0 = Math.max(0, dates.findIndex(d => d >= from))
  const D = dates.slice(i0), T = total.slice(i0), P = parts.map(p => ({ ...p, values: p.values.slice(i0) }))
  const n = D.length
  const m = { l: 8, r: 46, t: yLabel ? 18 : 8, b: 22 }
  const stackTop = (i: number) => P.reduce((a, p) => a + (p.values[i] ?? 0), 0)
  const hiRaw = Math.max(1, ...D.map((_, i) => Math.max(stackTop(i), T[i] ?? 0)))
  const step = niceStep(hiRaw, 5), hi = Math.ceil(hiRaw * 1.04 / step) * step
  const pw = W - m.l - m.r, ph = H - m.t - m.b
  const bw = n ? pw / n : pw
  const x = (i: number) => m.l + bw * (i + 0.5)
  const y = (v: number) => m.t + (1 - v / hi) * ph
  const ticks: number[] = []
  for (let v = 0; v <= hi + 1e-9; v += step) ticks.push(v)
  const fmt = (v: number | null | undefined) => v == null || !Number.isFinite(v) ? '—' : v.toLocaleString(locale, { maximumFractionDigits: 0 })
  const lastIdx = (() => { for (let i = n - 1; i >= 0; i--) if (T[i] != null) return i; return -1 })()
  // rótulos do eixo do tempo: janeiro de cada ano (ou o primeiro ponto do ano)
  const xt: { i: number; l: string }[] = []
  D.forEach((d, i) => { if (d.slice(5, 7) === '01' || i === 0) { if (!xt.length || xt[xt.length - 1].l !== d.slice(0, 4)) xt.push({ i, l: d.slice(0, 4) }) } })
  const line = T.map((v, i) => v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`).filter(Boolean).join(' ')
  const legend: [string, string, number | null | undefined][] = [[totalLabel, totalColor, lastIdx >= 0 ? T[lastIdx] : null], ...P.map(p => [p.label, p.color, lastIdx >= 0 ? p.values[lastIdx] : null] as [string, string, number | null | undefined])]
  return (
    <div data-stacked-breakdown>
      <div data-stacked-legend className="flex flex-wrap gap-x-3 gap-y-[2px] px-1 pb-[2px] text-[11px]">
        {legend.map(([l, c, v], k) => <span key={l} className="whitespace-nowrap" style={{ color: c }}>{k === 0 ? '—' : '■'} <span style={{ color: C.text }}>{l}</span> <span style={{ color: C.white }}>{fmt(v)}</span></span>)}
      </div>
      <div ref={box} style={{ height: H, position: 'relative' }}>
        <svg width={W} height={H} style={{ display: 'block', fontFamily: MONO, fontSize: 11 }}>
          {yLabel && <text x={W - 4} y={12} textAnchor="end" fill={C.muted}>{yLabel}</text>}
          {ticks.map(v => <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke={tc('#262626')} strokeDasharray="1 3" />
            <text x={W - m.r + 5} y={y(v) + 4} fill={C.muted}>{fmt(v)}</text>
          </g>)}
          {D.map((_, i) => {
            let acc = 0
            return <g key={i}>{P.map(p => {
              const v = p.values[i]
              if (v == null || !(v > 0)) return null
              const y1 = y(acc + v), hgt = y(acc) - y1
              acc += v
              return <rect key={p.key} x={x(i) - bw * 0.4} y={y1} width={Math.max(1, bw * 0.8)} height={Math.max(0, hgt)} fill={p.color} />
            })}</g>
          })}
          {line && <polyline points={line} fill="none" stroke={totalColor} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />}
          {xt.map(t => <text key={t.l} x={x(t.i)} y={H - 6} textAnchor="middle" fill={C.muted}>{t.l}</text>)}
          <line x1={W - m.r} x2={W - m.r} y1={m.t} y2={H - m.b} stroke={tc('#3a3a3a')} />
        </svg>
      </div>
    </div>
  )
}
