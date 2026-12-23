import { usePanelFullscreen } from '../lib/panelFullscreen'
import { fmtDayMonth } from '../lib/time'
import type { BiasDay } from '../types'
import { Badge } from './Panel'

const pct = (v: number | null) => (v == null ? '—' : `${v.toFixed(2)}%`)

function tally(days: BiasDay[]) {
  const done = days.filter((d) => d.hit != null)
  return `${done.filter((d) => d.hit).length}/${done.length}`
}

/** Daily numeric bias (range above/below its 20-day median) against what the session did. */
export function BiasTable({ days }: { days: BiasDay[] }) {
  const isFull = usePanelFullscreen()
  const rows = [...days].sort((a, b) => (a.date < b.date ? 1 : -1))
  const live = days.filter((d) => d.live)
  return (
    <div>
      <div className="flex flex-wrap gap-x-5 text-[11px] text-term-muted mb-1.5">
        <span>
          Ao vivo <b className="text-term-text">{tally(live)}</b> certas
        </span>
        <span>
          Backtest <b className="text-term-text">{tally(days.filter((d) => !d.live))}</b> certas
        </span>
      </div>
      <div className="overflow-auto" style={{ maxHeight: isFull ? '75vh' : 260 }}>
        <table className="w-full text-[11px] border-collapse tabular-nums">
          <thead>
            <tr className="text-term-muted uppercase text-[10px] tracking-wide">
              {['Data', 'Bias', 'Esperada', 'Mediana', 'Real', 'Veredicto'].map((h, i) => (
                <th key={h} className={`py-1 pr-2 sticky top-0 bg-term-panel font-semibold ${i >= 2 && i <= 4 ? 'text-right' : 'text-left'}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.date} className="border-t border-term-border">
                <td className="py-1 pr-2 whitespace-nowrap">
                  {fmtDayMonth(d.date)}
                  {!d.live && <span className="ml-1.5 text-[10px] text-term-muted">backtest</span>}
                </td>
                <td className="py-1 pr-2">{d.call === 'ABAIXO' ? 'abaixo' : 'acima'}</td>
                <td className="py-1 pr-2 text-right">{pct(d.expected_pct)}</td>
                <td className="py-1 pr-2 text-right text-term-muted">{pct(d.median_pct)}</td>
                <td className="py-1 pr-3 text-right font-semibold">{pct(d.real_pct)}</td>
                <td className="py-1">
                  <Badge tone={d.hit == null ? 'warn' : d.hit ? 'ok' : 'bad'}>{d.hit == null ? 'Por avaliar' : d.hit ? 'Certa' : 'Falhou'}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 text-[10px] text-term-muted">
        A bias prevê só a amplitude do dia face à mediana de 20 dias, não a direção. A amostra ainda é pequena.
      </p>
    </div>
  )
}
