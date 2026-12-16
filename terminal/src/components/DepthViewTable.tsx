import { useEffect, useMemo, useRef } from 'react'
import type { HeatmapData } from '../api'
import { usePanelFullscreen } from '../lib/panelFullscreen'

const BAND = 0.025

/**
 * GEX per strike and expiry as numbers, in $M of hedging per 1 point of the
 * futures. The heatmap values are per 1% move of the ETF, so per futures
 * point they are divided by (ETF spot × 1%) × ratio.
 */
export function DepthViewTable({ data, ratio, fmtStrike, unit }: { data: HeatmapData; ratio: number | null; fmtStrike: (s: number) => string; unit: string }) {
  const isFull = usePanelFullscreen()
  const perPoint = ratio ? 1 / (data.spot * 0.01 * ratio) / 1e6 : 1 / (data.spot * 0.01) / 1e6

  const { strikes, cells, maxAbs, totals } = useMemo(() => {
    const cells = new Map<string, number>()
    const strikeSet = new Set<number>()
    const totals = new Map<string, number>()
    let maxAbs = 0
    for (const r of data.rows) {
      if (Math.abs(r.strike / data.spot - 1) > BAND) continue
      const v = r.gex * perPoint
      strikeSet.add(r.strike)
      cells.set(`${r.expiry}|${r.strike}`, v)
      totals.set(r.expiry, (totals.get(r.expiry) ?? 0) + v)
      maxAbs = Math.max(maxAbs, Math.abs(v))
    }
    return { strikes: [...strikeSet].sort((a, b) => b - a), cells, maxAbs: maxAbs || 1, totals }
  }, [data, perPoint])

  const nearest = strikes.reduce((best, s) => (Math.abs(s - data.spot) < Math.abs(best - data.spot) ? s : best), strikes[0] ?? 0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const spotRowRef = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    const box = scrollRef.current
    const row = spotRowRef.current
    if (box && row) box.scrollTop = row.offsetTop - box.clientHeight / 2
  }, [nearest, isFull])

  const bg = (v: number | undefined) => {
    if (v === undefined) return undefined
    const a = 0.08 + Math.min(1, Math.sqrt(Math.abs(v) / maxAbs)) * 0.72
    return v >= 0 ? `rgba(33,120,200,${a.toFixed(2)})` : `rgba(200,30,40,${a.toFixed(2)})`
  }
  const fmt = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2))

  if (!strikes.length) return <div className="text-[11px] text-term-muted py-3">Sem dados.</div>

  return (
    <div>
      <div ref={scrollRef} className="overflow-auto" style={{ maxHeight: isFull ? '75vh' : 440 }}>
        <table className="border-collapse text-[10px] tabular-nums w-full">
          <thead>
            <tr>
              <th className="sticky top-0 left-0 z-20 bg-term-panel2 text-term-muted font-normal text-left px-2 py-1 border border-term-border">strike</th>
              {data.expiries.map((e) => (
                <th key={e} className="sticky top-0 z-10 bg-term-panel2 text-term-muted font-normal px-2 py-1 border border-term-border whitespace-nowrap">
                  {e.slice(8)}/{e.slice(5, 7)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {strikes.map((s) => {
              const atSpot = s === nearest
              return (
                <tr key={s} ref={atSpot ? spotRowRef : undefined}>
                  <td
                    className={`sticky left-0 z-10 bg-term-panel px-2 border border-term-border whitespace-nowrap ${atSpot ? 'text-term-amber font-bold' : 'text-term-muted'}`}
                  >
                    {fmtStrike(s)}
                    {atSpot ? ' ◀' : ''}
                  </td>
                  {data.expiries.map((e) => {
                    const v = cells.get(`${e}|${s}`)
                    return (
                      <td key={e} className="px-2 py-[2px] text-right border border-term-border text-term-text" style={{ background: bg(v) }}>
                        {v === undefined ? '' : fmt(v)}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="sticky bottom-0 left-0 z-20 bg-term-panel2 text-term-muted px-2 py-1 border border-term-border">soma ±{BAND * 100}%</td>
              {data.expiries.map((e) => {
                const v = totals.get(e) ?? 0
                return (
                  <td key={e} className={`sticky bottom-0 bg-term-panel2 px-2 py-1 text-right border border-term-border ${v >= 0 ? 'text-term-blue' : 'text-term-red'}`}>
                    {fmt(v)}
                  </td>
                )
              })}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-1.5 text-[10px] text-term-muted leading-snug">
        $M que os dealers compram/vendem por cada 1 ponto {unit} de movimento, por strike e expiração (azul = amortece, vermelho = amplifica). Mesma convenção pública do resto do
        terminal (dealers long calls / short puts, a partir do OI) — não é a posição real dos market makers.
      </p>
    </div>
  )
}
