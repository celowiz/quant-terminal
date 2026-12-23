'use client'
import React, { useMemo, useRef, useState } from 'react'
import { C, MONO, nf, pf, short } from './kit'
import { tc } from '../../lib/themeRuntime'
import { lang } from '../../lib/settings'
import type { PoptModelKey, PoptResult, PortfolioStats } from '../../lib/port.mjs'

const L = (en: string, pt: string) => (lang() === 'pt' ? pt : en)

export const MODEL_META: Record<PoptModelKey, { en: string; pt: string; shortEn: string; shortPt: string; color: string }> = {
  ms: { en: 'Max Sharpe', pt: 'Máx. Sharpe', shortEn: 'Max Sharpe', shortPt: 'Máx. Sharpe', color: C.amber },
  mv: { en: 'Min Variance', pt: 'Mín. Variância', shortEn: 'Min Var', shortPt: 'Mín. Var', color: C.cyan },
  rp: { en: 'Risk Parity', pt: 'Risk Parity', shortEn: 'Risk Parity', shortPt: 'Risk Parity', color: C.up },
  eq: { en: 'Equal Weight', pt: 'Pesos Iguais', shortEn: '1/N', shortPt: '1/N', color: C.white },
}

const MODEL_ORDER: PoptModelKey[] = ['ms', 'mv', 'rp', 'eq']

// ==================== EFFICIENT FRONTIER CHART ====================
export function FrontierChart({
  data,
  selected,
  onSelect,
}: {
  data: PoptResult
  selected: PoptModelKey
  onSelect: (m: PoptModelKey) => void
}) {
  const [hover, setHover] = useState<{
    x: number
    y: number
    title: string
    ret: number
    vol: number
    sharpe: number
    weights?: number[]
  } | null>(null)

  const W = 720
  const H = 285
  const pad = { l: 48, r: 22, t: 16, b: 30 }
  const pw = W - pad.l - pad.r
  const ph = H - pad.t - pad.b

  const bounds = useMemo(() => {
    const vols: number[] = []
    const rets: number[] = []
    for (const p of data.frontier) { vols.push(p.vol * 100); rets.push(p.ret * 100) }
    for (const a of data.assets) { vols.push(a.vol * 100); rets.push(a.ret * 100) }
    for (const k of MODEL_ORDER) {
      vols.push(data.models[k].vol * 100)
      rets.push(data.models[k].ret * 100)
    }
    const minV = Math.min(...vols), maxV = Math.max(...vols)
    const minR = Math.min(...rets, data.rf * 100), maxR = Math.max(...rets)
    const spanV = Math.max(2, maxV - minV)
    const spanR = Math.max(2, maxR - minR)
    return {
      x0: Math.max(0, minV - spanV * 0.12),
      x1: maxV + spanV * 0.14,
      y0: minR - spanR * 0.14,
      y1: maxR + spanR * 0.14,
    }
  }, [data])

  const sx = (v: number) => pad.l + ((v - bounds.x0) / (bounds.x1 - bounds.x0)) * pw
  const sy = (r: number) => pad.t + ph - ((r - bounds.y0) / (bounds.y1 - bounds.y0)) * ph

  const xTicks = useMemo(() => {
    const out: number[] = []
    for (let i = 0; i <= 5; i++) out.push(bounds.x0 + ((bounds.x1 - bounds.x0) * i) / 5)
    return out
  }, [bounds])

  const yTicks = useMemo(() => {
    const out: number[] = []
    for (let i = 0; i <= 4; i++) out.push(bounds.y0 + ((bounds.y1 - bounds.y0) * i) / 4)
    return out
  }, [bounds])

  const frontierPath = useMemo(() => {
    if (!data.frontier.length) return ''
    return data.frontier
      .map((p, i) => (i === 0 ? 'M' : 'L') + sx(p.vol * 100).toFixed(1) + ',' + sy(p.ret * 100).toFixed(1))
      .join(' ')
  }, [data.frontier, bounds]) // eslint-disable-line react-hooks/exhaustive-deps

  const cml = useMemo(() => {
    const ms = data.models.ms
    if (ms.sharpe <= 0 || ms.vol <= 0) return null
    const rfPct = data.rf * 100
    const slope = ms.sharpe
    return {
      xA: sx(bounds.x0),
      yA: sy(rfPct + slope * bounds.x0),
      xB: sx(bounds.x1),
      yB: sy(rfPct + slope * bounds.x1),
    }
  }, [data, bounds]) // eslint-disable-line react-hooks/exhaustive-deps

  const topWeightsText = (weights?: number[]) => {
    if (!weights) return ''
    return weights
      .map((w, i) => ({ t: short(data.tickers[i]), w }))
      .filter(x => x.w >= 0.01)
      .sort((a, b) => b.w - a.w)
      .slice(0, 4)
      .map(x => x.t + ' ' + nf(x.w * 100, 0) + '%')
      .join(' · ')
  }

  return (
    <div className="relative w-full h-full min-h-[200px] select-none" style={{ fontFamily: MONO }}>
      <svg
        viewBox={'0 0 ' + W + ' ' + H}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block"
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <clipPath id="popt-ef-clip">
            <rect x={pad.l} y={pad.t} width={pw} height={ph} />
          </clipPath>
        </defs>

        {yTicks.map((r, i) => {
          const y = sy(r)
          return (
            <g key={'y-' + i}>
              <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} stroke={C.line} strokeWidth={0.7} strokeDasharray="2 3" />
              <text x={pad.l - 6} y={y + 3} textAnchor="end" fontSize={9.5} fill={C.muted}>
                {nf(r, 0)}%
              </text>
            </g>
          )
        })}
        {xTicks.map((v, i) => {
          const x = sx(v)
          return (
            <g key={'x-' + i}>
              <line x1={x} x2={x} y1={pad.t} y2={H - pad.b} stroke={C.line} strokeWidth={0.7} strokeDasharray="2 3" />
              <text x={x} y={H - pad.b + 12} textAnchor="middle" fontSize={9.5} fill={C.muted}>
                {nf(v, 0)}%
              </text>
            </g>
          )
        })}

        <rect x={pad.l} y={pad.t} width={pw} height={ph} fill="none" stroke={C.line} strokeWidth={1} />
        <text x={pad.l + pw / 2} y={H - 4} textAnchor="middle" fontSize={9.5} fill={C.muted}>
          {L('Annualized Volatility (%)', 'Volatilidade Anualizada (%)')}
        </text>
        <text
          x={12}
          y={pad.t + ph / 2}
          textAnchor="middle"
          fontSize={9.5}
          fill={C.muted}
          transform={'rotate(-90 12 ' + (pad.t + ph / 2) + ')'}
        >
          {L('Expected Return (%)', 'Retorno Esperado (%)')}
        </text>

        <g clipPath="url(#popt-ef-clip)">
          <line
            x1={pad.l}
            x2={W - pad.r}
            y1={sy(data.rf * 100)}
            y2={sy(data.rf * 100)}
            stroke={C.muted}
            strokeWidth={0.8}
            strokeDasharray="3 3"
            opacity={0.5}
          />

          {cml && (
            <line
              x1={cml.xA}
              y1={cml.yA}
              x2={cml.xB}
              y2={cml.yB}
              stroke={C.amber}
              strokeWidth={1}
              strokeDasharray="4 4"
              opacity={0.45}
            />
          )}

          <path d={frontierPath} fill="none" stroke={C.amber} strokeWidth={2.2} strokeLinejoin="round" />

          {data.frontier.map((p: PortfolioStats, idx: number) => {
            const cx = sx(p.vol * 100)
            const cy = sy(p.ret * 100)
            return (
              <circle
                key={'fr-' + idx}
                cx={cx}
                cy={cy}
                r={5}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() =>
                  setHover({
                    x: cx,
                    y: cy,
                    title: L('Frontier Portfolio', 'Carteira na Fronteira'),
                    ret: p.ret * 100,
                    vol: p.vol * 100,
                    sharpe: p.sharpe,
                    weights: p.weights,
                  })
                }
              />
            )
          })}

          {data.assets.map(a => {
            const cx = sx(a.vol * 100)
            const cy = sy(a.ret * 100)
            const lbl = short(a.ticker)
            return (
              <g
                key={a.ticker}
                className="cursor-pointer"
                onMouseEnter={() =>
                  setHover({
                    x: cx,
                    y: cy,
                    title: lbl,
                    ret: a.ret * 100,
                    vol: a.vol * 100,
                    sharpe: a.sharpe,
                  })
                }
              >
                <circle cx={cx} cy={cy} r={3.5} fill={tc('#94a3b8')} stroke={C.bg} strokeWidth={1} />
                <text x={cx + 6} y={cy + 3} fontSize={9.5} fill={C.text} opacity={0.88}>
                  {lbl}
                </text>
              </g>
            )
          })}

          {MODEL_ORDER.map(k => {
            const m = data.models[k]
            const meta = MODEL_META[k]
            const cx = sx(m.vol * 100)
            const cy = sy(m.ret * 100)
            const isSel = selected === k
            return (
              <g
                key={k}
                className="cursor-pointer"
                onClick={() => onSelect(k)}
                onMouseEnter={() =>
                  setHover({
                    x: cx,
                    y: cy,
                    title: L(meta.en, meta.pt),
                    ret: m.ret * 100,
                    vol: m.vol * 100,
                    sharpe: m.sharpe,
                    weights: m.weights,
                  })
                }
              >
                {isSel && (
                  <circle cx={cx} cy={cy} r={9.5} fill="none" stroke={meta.color} strokeWidth={1.6} opacity={0.85} />
                )}
                {k === 'ms' && (
                  <polygon
                    points={cx + ',' + (cy - 6.5) + ' ' + (cx + 6.5) + ',' + cy + ' ' + cx + ',' + (cy + 6.5) + ' ' + (cx - 6.5) + ',' + cy}
                    fill={meta.color}
                    stroke={C.bg}
                    strokeWidth={1.2}
                  />
                )}
                {k === 'mv' && (
                  <circle cx={cx} cy={cy} r={5.5} fill={meta.color} stroke={C.bg} strokeWidth={1.2} />
                )}
                {k === 'rp' && (
                  <rect x={cx - 5} y={cy - 5} width={10} height={10} fill={meta.color} stroke={C.bg} strokeWidth={1.2} />
                )}
                {k === 'eq' && (
                  <polygon
                    points={cx + ',' + (cy - 6) + ' ' + (cx + 6) + ',' + (cy + 5) + ' ' + (cx - 6) + ',' + (cy + 5)}
                    fill={meta.color}
                    stroke={C.bg}
                    strokeWidth={1.2}
                  />
                )}
              </g>
            )
          })}
        </g>

        <g transform={'translate(' + (pad.l + 8) + ', ' + (pad.t + 12) + ')'}>
          {MODEL_ORDER.map((k, idx) => {
            const meta = MODEL_META[k]
            const ox = idx * 104
            const isSel = selected === k
            return (
              <g key={k} transform={'translate(' + ox + ', 0)'} className="cursor-pointer" onClick={() => onSelect(k)}>
                <circle cx={0} cy={-3} r={3.5} fill={meta.color} />
                <text x={7} y={0} fontSize={9.5} fontWeight={isSel ? 'bold' : 'normal'} fill={isSel ? meta.color : C.text}>
                  {L(meta.shortEn, meta.shortPt)}
                </text>
              </g>
            )
          })}
        </g>
      </svg>

      {hover && (
        <div
          className="pointer-events-none absolute z-10 border px-2 py-1 text-[11px] leading-tight"
          style={{
            left: hover.x > W * 0.58 ? undefined : Math.min(72, (hover.x / W) * 100 + 2) + '%',
            right: hover.x > W * 0.58 ? Math.max(4, 100 - (hover.x / W) * 100 + 2) + '%' : undefined,
            top: Math.max(4, Math.min(62, (hover.y / H) * 100 - 10)) + '%',
            background: tc('#0a0a0a'),
            borderColor: C.amber,
            color: C.text,
          }}
        >
          <div className="font-bold" style={{ color: C.amber }}>{hover.title}</div>
          <div>
            {L('Ret', 'Ret')}: <span style={{ color: C.white }}>{pf(hover.ret, 1)}</span> ·{' '}
            {L('Vol', 'Vol')}: <span style={{ color: C.white }}>{nf(hover.vol, 1)}%</span> ·{' '}
            Sharpe: <span style={{ color: C.white }}>{nf(hover.sharpe, 2)}</span>
          </div>
          {hover.weights && (
            <div className="text-[10px] mt-0.5" style={{ color: C.muted }}>
              {topWeightsText(hover.weights)}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ==================== CUMULATIVE RETURN CHART ====================
export function CumReturnChart({
  data,
  selected,
  benchmarkTicker,
}: {
  data: PoptResult
  selected: PoptModelKey
  benchmarkTicker: string
}) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const W = 720
  const H = 215
  const pad = { l: 48, r: 16, t: 12, b: 24 }
  const pw = W - pad.l - pad.r
  const ph = H - pad.t - pad.b

  const selSeries = data.models[selected].series
  const eqSeries = data.models.eq.series
  const bmSeries = data.benchmark?.series || null
  const n = selSeries.length

  const { y0, y1 } = useMemo(() => {
    let lo = Infinity
    let hi = -Infinity
    for (const p of selSeries) { if (p.value < lo) lo = p.value; if (p.value > hi) hi = p.value }
    for (const p of eqSeries) { if (p.value < lo) lo = p.value; if (p.value > hi) hi = p.value }
    if (bmSeries) for (const p of bmSeries) { if (p.value < lo) lo = p.value; if (p.value > hi) hi = p.value }
    const span = Math.max(5, hi - lo)
    return { y0: lo - span * 0.08, y1: hi + span * 0.08 }
  }, [selSeries, eqSeries, bmSeries])

  const sx = (i: number) => pad.l + (i / Math.max(1, n - 1)) * pw
  const sy = (v: number) => pad.t + ph - ((v - y0) / (y1 - y0)) * ph

  const mkPath = (series: { value: number }[]) =>
    series.map((p, i) => (i === 0 ? 'M' : 'L') + sx(i).toFixed(1) + ',' + sy(p.value).toFixed(1)).join(' ')

  const selPath = useMemo(() => mkPath(selSeries), [selSeries, y0, y1]) // eslint-disable-line react-hooks/exhaustive-deps
  const eqPath = useMemo(() => mkPath(eqSeries), [eqSeries, y0, y1]) // eslint-disable-line react-hooks/exhaustive-deps
  const bmPath = useMemo(() => (bmSeries ? mkPath(bmSeries) : ''), [bmSeries, y0, y1]) // eslint-disable-line react-hooks/exhaustive-deps

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map(f => y0 + (y1 - y0) * f)
  const xTickIdx = [0, Math.floor((n - 1) * 0.25), Math.floor((n - 1) * 0.5), Math.floor((n - 1) * 0.75), n - 1]

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect || n < 2) return
    const relX = ((e.clientX - rect.left) / rect.width) * W
    const frac = Math.max(0, Math.min(1, (relX - pad.l) / pw))
    setHoverIdx(Math.round(frac * (n - 1)))
  }

  const selMeta = MODEL_META[selected]
  const hPt = hoverIdx != null ? selSeries[hoverIdx] : null
  const hEq = hoverIdx != null ? eqSeries[hoverIdx] : null
  const hBm = hoverIdx != null && bmSeries ? bmSeries[hoverIdx] : null

  return (
    <div className="relative w-full h-full min-h-[165px] select-none" style={{ fontFamily: MONO }}>
      <svg
        ref={svgRef}
        viewBox={'0 0 ' + W + ' ' + H}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block cursor-crosshair"
        onMouseMove={onMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {yTicks.map((v, i) => {
          const y = sy(v)
          return (
            <g key={'cy-' + i}>
              <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} stroke={C.line} strokeWidth={0.7} strokeDasharray="2 3" />
              <text x={pad.l - 6} y={y + 3} textAnchor="end" fontSize={9.5} fill={C.muted}>
                {nf(v, 0)}
              </text>
            </g>
          )
        })}

        {100 >= y0 && 100 <= y1 && (
          <line x1={pad.l} x2={W - pad.r} y1={sy(100)} y2={sy(100)} stroke={C.muted} strokeWidth={0.8} opacity={0.45} />
        )}

        {xTickIdx.map((idx, i) => (
          <text key={'cx-' + i} x={sx(idx)} y={H - 6} textAnchor="middle" fontSize={9.5} fill={C.muted}>
            {selSeries[idx]?.time.slice(0, 7)}
          </text>
        ))}

        <rect x={pad.l} y={pad.t} width={pw} height={ph} fill="none" stroke={C.line} strokeWidth={1} />

        {bmPath && <path d={bmPath} fill="none" stroke={C.muted} strokeWidth={1.4} opacity={0.9} />}
        {selected !== 'eq' && (
          <path d={eqPath} fill="none" stroke={C.cyan} strokeWidth={1.4} strokeDasharray="4 3" opacity={0.85} />
        )}
        <path d={selPath} fill="none" stroke={selMeta.color} strokeWidth={2.2} />

        {hoverIdx != null && hPt && (
          <g>
            <line x1={sx(hoverIdx)} x2={sx(hoverIdx)} y1={pad.t} y2={H - pad.b} stroke={C.amber} strokeWidth={0.9} strokeDasharray="2 2" />
            <circle cx={sx(hoverIdx)} cy={sy(hPt.value)} r={3.5} fill={selMeta.color} stroke={C.bg} strokeWidth={1} />
            {selected !== 'eq' && hEq && (
              <circle cx={sx(hoverIdx)} cy={sy(hEq.value)} r={3} fill={C.cyan} stroke={C.bg} strokeWidth={1} />
            )}
            {hBm && (
              <circle cx={sx(hoverIdx)} cy={sy(hBm.value)} r={3} fill={C.muted} stroke={C.bg} strokeWidth={1} />
            )}
          </g>
        )}
      </svg>

      {hoverIdx != null && hPt && (
        <div
          className="pointer-events-none absolute top-1 left-14 border px-2 py-0.5 text-[10.5px] flex flex-wrap gap-x-3"
          style={{ background: tc('#0a0a0a'), borderColor: C.line, color: C.text }}
        >
          <span style={{ color: C.muted }}>{hPt.time}</span>
          <span style={{ color: selMeta.color }}>
            {L(selMeta.shortEn, selMeta.shortPt)}: {nf(hPt.value, 1)} ({pf(hPt.value - 100, 1)})
          </span>
          {selected !== 'eq' && hEq && (
            <span style={{ color: C.cyan }}>
              1/N: {nf(hEq.value, 1)} ({pf(hEq.value - 100, 1)})
            </span>
          )}
          {hBm && (
            <span style={{ color: C.muted }}>
              {short(benchmarkTicker)}: {nf(hBm.value, 1)} ({pf(hBm.value - 100, 1)})
            </span>
          )}
        </div>
      )}
    </div>
  )
}

// ==================== CORRELATION MATRIX HEATMAP ====================
function corrBg(v: number, diag: boolean) {
  if (diag) return 'rgba(255, 160, 40, 0.16)'
  const a = Math.min(1, Math.abs(v))
  if (v >= 0) return 'rgba(61, 220, 132, ' + (0.08 + a * 0.42).toFixed(2) + ')'
  return 'rgba(255, 77, 77, ' + (0.08 + a * 0.42).toFixed(2) + ')'
}

export function CorrMatrix({ tickers, corr }: { tickers: string[]; corr: number[][] }) {
  const n = tickers.length
  const compact = n > 8
  return (
    <div className="w-full h-full overflow-auto p-1.5" style={{ fontFamily: MONO }}>
      <table className="w-full border-collapse text-center" style={{ fontSize: compact ? 10 : 11 }}>
        <thead>
          <tr>
            <th className="p-1 text-left font-normal" style={{ color: C.muted }}></th>
            {tickers.map(tk => (
              <th key={tk} className="p-1 font-bold" style={{ color: C.amber }}>
                {short(tk)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tickers.map((tk, i) => (
            <tr key={tk}>
              <td className="p-1 text-left font-bold whitespace-nowrap" style={{ color: C.amber }}>
                {short(tk)}
              </td>
              {tickers.map((tk2, j) => {
                const v = corr[i]?.[j] ?? 0
                const diag = i === j
                return (
                  <td
                    key={tk2}
                    className="border p-1 tabular-nums"
                    style={{
                      borderColor: C.line,
                      background: corrBg(v, diag),
                      color: diag ? C.amber : C.white,
                    }}
                    title={short(tk) + ' × ' + short(tk2) + ': ' + nf(v, 3)}
                  >
                    {nf(v, 2)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
