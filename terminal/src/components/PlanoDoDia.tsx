import type { ReactNode } from 'react'
import type { LevelRow } from '../types'
import { fmtDayMonth, nyNow } from '../lib/time'
import { fmtAgo } from '../lib/useJson'

interface LevelPoint {
  label: string
  value: number
  ref: string | null
}

function levelsFor(row: LevelRow): LevelPoint[] {
  const candidates: Array<[string, number | null, string | null]> = [
    ['Call Wall', row.call_wall, row.call_wall_ref],
    ['Put Wall', row.put_wall, row.put_wall_ref],
    ['Zero-gamma', row.zero_gamma, row.zero_gamma_ref],
    ['0DTE dominante', row.dte0_dominant, row.dte0_dominant_ref],
  ]
  const points: LevelPoint[] = []
  for (const [label, value, ref] of candidates) if (value != null) points.push({ label, value, ref })
  return points.sort((a, b) => Math.abs(a.value - row.price) - Math.abs(b.value - row.price))
}

const priceLabel = (row: LevelRow) => `${row.asset} ${Math.round(row.price).toLocaleString('en-US')} · ${row.price_ref}`

const fmtDist = (d: number) => `${Math.round(Math.abs(d))}pts`

/** Written plans from an earlier session stay readable, but folded and dated so they are not taken for today's. */
function WrittenPlan({ row, children }: { row: LevelRow; children: ReactNode }) {
  const day = row.narrative_as_of ? nyNow(Date.parse(row.narrative_as_of)).date : null
  if (!day || day === nyNow(Date.now()).date) return <>{children}</>
  return (
    <details>
      <summary className="cursor-pointer text-[11px] text-term-amber py-1">Ainda não há plano escrito para hoje. Ver o de {fmtDayMonth(day)}</summary>
      <div className="mt-1 opacity-70">{children}</div>
    </details>
  )
}

function AssetPlanStructured({ row }: { row: LevelRow }) {
  const tone = row.gex_total_b >= 0 ? 'text-term-green' : 'text-term-red'
  const borderTone = row.gex_total_b >= 0 ? 'border-term-green/50' : 'border-term-red/50'
  const points = levelsFor(row)

  return (
    <div className={`flex-1 border-l-2 ${borderTone} pl-3`}>
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <span className="text-[12px] font-bold text-term-amber tracking-wide">{row.asset}</span>
        <span className={`text-[11px] font-semibold ${tone}`}>{row.gex_regime}</span>
        <span className="text-[10px] text-term-muted ml-auto">níveis {fmtAgo(row.as_of_utc)}</span>
      </div>

      <div className="mb-2">
        <div className="text-[10px] uppercase tracking-wide text-term-muted">Preço agora</div>
        <div className="text-[14px] font-bold tabular-nums">{priceLabel(row)}</div>
      </div>

      <div className="mb-2">
        <div className="text-[10px] uppercase tracking-wide text-term-muted mb-1">Níveis a vigiar</div>
        <div className="flex flex-col gap-0.5">
          {points.map((p) => {
            const d = p.value - row.price
            return (
              <div key={p.label} className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="text-term-text">
                  {p.label} <span className="text-term-muted">{p.ref ?? ''}</span>
                </span>
                <span className={`tabular-nums shrink-0 ${d >= 0 ? 'text-term-green' : 'text-term-red'}`}>
                  {d >= 0 ? '+' : '-'}
                  {fmtDist(d)} {d >= 0 ? 'acima' : 'abaixo'}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      <WrittenPlan row={row}>
      <div className="mb-2">
        <div className="text-[10px] uppercase tracking-wide text-term-muted">Bias</div>
        <p className="text-[13px] leading-relaxed">{row.bias}</p>
      </div>

      {row.scenarios && row.scenarios.length > 0 && (
        <div className="mb-2">
          <div className="text-[10px] uppercase tracking-wide text-term-muted mb-1">Cenários</div>
          <ul className="flex flex-col gap-1">
            {row.scenarios.map((s, i) => (
              <li key={i} className="text-[11px] leading-snug pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-term-amber">
                {s}
              </li>
            ))}
          </ul>
        </div>
      )}

      {row.confirmation && (
        <div className="mt-2 pt-2 border-t border-term-border/60">
          <div className="text-[10px] uppercase tracking-wide text-term-amber">Esperar</div>
          <p className="text-[11px] text-term-muted leading-snug">{row.confirmation}</p>
        </div>
      )}

      {row.note && <p className="mt-2 text-[11px] text-term-muted">{row.note}</p>}
      </WrittenPlan>
    </div>
  )
}

function AssetPlanNarrative({ row }: { row: LevelRow }) {
  const tone = row.gex_total_b >= 0 ? 'text-term-green' : 'text-term-red'
  const borderTone = row.gex_total_b >= 0 ? 'border-term-green/50' : 'border-term-red/50'
  return (
    <div className={`flex-1 border-l-2 ${borderTone} pl-3`}>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="text-[12px] font-bold text-term-amber tracking-wide">{row.asset}</span>
        <span className={`text-[11px] font-semibold ${tone}`}>{row.gex_regime}</span>
        <span className="text-[10px] text-term-muted ml-auto">{fmtAgo(row.as_of_utc)}</span>
      </div>
      <WrittenPlan row={row}>
        <p className="text-[13px] leading-relaxed text-term-text">{row.bias}</p>
        {row.note && <p className="mt-1 text-[11px] text-term-muted">{row.note}</p>}
      </WrittenPlan>
    </div>
  )
}

export function PlanoDoDia({ levels }: { levels: LevelRow[] }) {
  const nq = levels.find((r) => r.asset === 'NQ')
  const es = levels.find((r) => r.asset === 'ES')
  if (!nq && !es) return null
  return (
    <div className="flex flex-col md:flex-row gap-4">
      {nq && (nq.scenarios?.length ? <AssetPlanStructured row={nq} /> : <AssetPlanNarrative row={nq} />)}
      {es && (es.scenarios?.length ? <AssetPlanStructured row={es} /> : <AssetPlanNarrative row={es} />)}
    </div>
  )
}
