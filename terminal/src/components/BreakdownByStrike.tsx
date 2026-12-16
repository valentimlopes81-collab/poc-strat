import { useEffect, useMemo, useRef, useState } from 'react'
import type { ZeroDte } from '../api'
import { usePanelFullscreen } from '../lib/panelFullscreen'
import { fmtCompact } from '../lib/useJson'
import { oneOf, usePersistentState } from '../lib/usePersistentState'
import { Segmented } from './Panel'

type Row = NonNullable<ZeroDte['by_strike']>[number]
type Metric = 'vol' | 'oi'
const isMetric = oneOf<Metric>('vol', 'oi')
const LAG_MS = 10 * 60_000
const KEEP_MS = 30 * 60_000

/**
 * The value of `rows` as it was about 10 minutes ago, from the readings seen
 * in this browser. Until 10 minutes have passed it returns the oldest one.
 */
function useLagged(rows: Row[] | undefined, expiry: string | undefined) {
  const seen = useRef<Array<{ t: number; expiry: string; byStrike: Map<number, Row> }>>([])
  const [lagged, setLagged] = useState<{ byStrike: Map<number, Row>; ageMin: number } | null>(null)

  useEffect(() => {
    if (!rows || !expiry) return
    const now = Date.now()
    const list = seen.current.filter((s) => s.expiry === expiry && now - s.t <= KEEP_MS)
    list.push({ t: now, expiry, byStrike: new Map(rows.map((r) => [r.strike, r])) })
    seen.current = list
    const older = list.filter((s) => now - s.t >= LAG_MS)
    const pick = older.at(-1) ?? list.find((s) => now - s.t >= 60_000) ?? null
    setLagged(pick ? { byStrike: pick.byStrike, ageMin: Math.round((now - pick.t) / 60_000) } : null)
  }, [rows, expiry])

  return lagged
}

function Side({
  rows,
  side,
  metric,
  prev,
  spot,
  max,
  fmtStrike,
}: {
  rows: Row[]
  side: 'P' | 'C'
  metric: Metric
  prev: Map<number, Row> | null
  spot: number
  max: number
  fmtStrike: (s: number) => string
}) {
  const get = (r: Row) => (side === 'P' ? (metric === 'vol' ? r.put_vol : r.put_oi) : metric === 'vol' ? r.call_vol : r.call_oi)
  const color = side === 'P' ? 'bg-term-red' : 'bg-term-green'
  const spotIdx = rows.findIndex((r) => r.strike < spot)

  return (
    <div className="flex-1 min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-term-muted mb-1">{side === 'P' ? 'Puts' : 'Calls'}</div>
      <div className="flex flex-col">
        {rows.map((r, i) => {
          const v = get(r)
          const p = prev?.get(r.strike)
          const pv = p ? get(p) : null
          const grew = pv != null && v > pv
          return (
            <div key={r.strike}>
              {i === spotIdx && (
                <div className="flex items-center gap-1.5 h-[13px] text-[10px] text-term-amber font-bold tabular-nums">
                  <span className="w-[86px] shrink-0 text-right whitespace-nowrap">▸ {fmtStrike(spot)}</span>
                  <div className="flex-1 border-t border-term-amber" />
                </div>
              )}
              <div
                className="flex items-center gap-1.5 text-[10px] tabular-nums h-[13px]"
                title={`${fmtStrike(r.strike)} · ${fmtCompact(v)}${pv != null ? ` (há 10 min: ${fmtCompact(pv)})` : ''}`}
              >
                <span className="w-[86px] shrink-0 text-right text-term-muted whitespace-nowrap">{fmtStrike(r.strike)}</span>
                <div className="relative flex-1 h-[9px] bg-black/40">
                  <div className={`h-full ${color} ${grew ? '' : 'opacity-70'}`} style={{ width: `${(v / max) * 100}%` }} />
                  {pv != null && pv !== v && (
                    <span className="absolute top-1/2 w-[7px] h-[7px] -mt-[3.5px] -ml-[3.5px] rounded-full bg-[#b5b09a]" style={{ left: `${(pv / max) * 100}%` }} />
                  )}
                </div>
                <span className="w-10 shrink-0 text-term-muted">{v ? fmtCompact(v) : ''}</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** 0DTE puts and calls per strike, side by side, with where each bar stood ~10 minutes ago. */
export function BreakdownByStrike({ zeroDte, spot, fmtStrike }: { zeroDte: ZeroDte; spot: number; fmtStrike: (s: number) => string }) {
  const isFull = usePanelFullscreen()
  const [metric, setMetric] = usePersistentState<Metric>('breakdown-metric', 'vol', isMetric)
  const lagged = useLagged(zeroDte.by_strike, zeroDte.expiry)
  const rows = useMemo(() => [...(zeroDte.by_strike ?? [])].sort((a, b) => b.strike - a.strike), [zeroDte.by_strike])
  const max = useMemo(
    () => Math.max(1, ...rows.map((r) => (metric === 'vol' ? Math.max(r.put_vol, r.call_vol) : Math.max(r.put_oi, r.call_oi)))),
    [rows, metric],
  )

  if (!rows.length) return <div className="text-[11px] text-term-muted py-3">Sem dados por strike para esta expiração.</div>
  const prev = metric === 'vol' ? (lagged?.byStrike ?? null) : null

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <Segmented
          options={[
            { value: 'vol', label: 'Volume hoje' },
            { value: 'oi', label: 'OI abertura' },
          ]}
          value={metric}
          onChange={setMetric}
        />
        <span className="text-[10px] text-term-muted">
          {metric === 'vol'
            ? lagged
              ? `● = há ${lagged.ageMin} min (neste browser)`
              : '● aparece após 1 min aberto'
            : 'OI só muda de um dia para o outro'}
        </span>
      </div>
      <div className="overflow-y-auto" style={{ maxHeight: isFull ? '75vh' : 460 }}>
        <div className="flex gap-4">
          <Side rows={rows} side="P" metric={metric} prev={prev} spot={spot} max={max} fmtStrike={fmtStrike} />
          <Side rows={rows} side="C" metric={metric} prev={prev} spot={spot} max={max} fmtStrike={fmtStrike} />
        </div>
      </div>
      <p className="mt-1.5 text-[10px] text-term-muted leading-snug">
        Contratos, não posição líquida: os dados públicos (Cboe/Nasdaq) não dizem se quem negociou comprou ou vendeu, por isso não há &quot;net customer
        position&quot; como nas plataformas pagas. Leitura: onde a atividade 0DTE se está a concentrar e a acelerar (barra a afastar-se do ●).
      </p>
    </div>
  )
}
