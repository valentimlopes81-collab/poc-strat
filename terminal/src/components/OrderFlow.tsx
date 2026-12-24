import { useMemo } from 'react'
import type { PlaysResp } from '../api'
import { MINUTE, levelState, minuteOf, withRecorded, sessionBars, type FlowByMinute, type LevelState } from '../lib/tape'
import { nyNow } from '../lib/time'
import { useJson } from '../lib/useJson'
import { useTape } from '../lib/useTape'
import { Badge } from './Panel'

const usd = (v: number) => {
  const a = Math.abs(v)
  const s = v < 0 ? '−' : '+'
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(1)}M`
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(0)}K`
  return `${s}$${a.toFixed(0)}`
}
const color = (v: number) => (v >= 0 ? 'text-term-green' : 'text-term-red')
const clock = (ms: number) => {
  const m = nyNow(ms).minutes
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

const SPAN = 60

function DeltaBars({ minutes, now }: { minutes: FlowByMinute; now: number }) {
  const last = minuteOf(now)
  const rows = Array.from({ length: SPAN }, (_, i) => {
    const t = last - (SPAN - 1 - i) * MINUTE
    const f = minutes[t]
    return { t, delta: f ? f.buy - f.sell : 0 }
  })
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.delta)))
  return (
    <div>
      <div className="flex h-24 items-stretch gap-px" role="img" aria-label="Delta por minuto na última hora">
        {rows.map((r) => (
          <div key={r.t} className="relative flex-1 bg-black/30" title={`${clock(r.t)} ET · ${usd(r.delta)}`}>
            <div
              className={`absolute inset-x-0 ${r.delta >= 0 ? 'bg-term-green' : 'bg-term-red'}`}
              style={{ height: `${(Math.abs(r.delta) / max) * 50}%`, [r.delta >= 0 ? 'bottom' : 'top']: '50%' }}
            />
          </div>
        ))}
      </div>
      <div className="mt-0.5 flex justify-between text-[10px] text-term-muted tabular-nums">
        <span>{clock(rows[0].t)} ET</span>
        <span>{clock(last)} ET</span>
      </div>
    </div>
  )
}

function StateCell({ s }: { s: LevelState }) {
  if (s.kind === 'espera') return <span className="text-term-muted">Sem toque</span>
  if (s.kind === 'anulado') return <span className="text-term-muted">Anulado: aberto em cima ou tocado na 1.ª vela de 5 min</span>
  const side = s.side === 'long' ? 'LONG' : 'SHORT'
  const at = `${clock(s.at)} ET`
  if (s.kind === 'teste') return <Badge tone="warn">A TESTAR {side} · {at}</Badge>
  if (s.kind === 'quebrou') return <span className="text-term-muted">Tocado às {at} e quebrado (mais de 1k para lá)</span>
  if (s.kind === 'expirou') return <span className="text-term-muted">Tocado às {at}, sem rejeição em 10 min</span>
  if (s.flow === 'sem dados') return <span>{side}: preço rejeitou às {at}, sem fluxo gravado nesses minutos</span>
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Badge tone={s.flow === 'a favor' ? 'ok' : 'bad'}>
        {side} · FLUXO {s.flow === 'a favor' ? 'A FAVOR' : 'CONTRA'}
      </Badge>
      <span className="text-term-muted">
        {at} · {Math.round(Math.abs(s.share ?? 0) * 100)}% do volume
      </span>
    </span>
  )
}

const NEAR = 0.75

export function OrderFlow({ plays }: { plays: PlaysResp | null }) {
  const ready = plays && Array.isArray(plays.gex_levels) ? plays : null
  const { tape, factor } = useTape()
  const now = tape.at
  const today = nyNow(now).date
  const saved = useJson<{ minutes: Record<string, [number, number]> }>(`/data/tape/qqq_${today}.json`).data
  const { minutes, covered } = useMemo(() => withRecorded(tape.minutes, tape.covered, saved?.minutes ?? {}), [tape.minutes, tape.covered, saved])
  const k = ready?.k_etf ?? null

  const day = useMemo(
    () => (factor ? sessionBars(tape.bars, now).map((b) => ({ ...b, open: b.open * factor, high: b.high * factor, low: b.low * factor, close: b.close * factor })) : []),
    [tape.bars, now, factor],
  )
  const levels = useMemo(() => {
    const by = new Map<number, string[]>()
    for (const g of ready?.gex_levels ?? []) by.set(g.etf, [...(by.get(g.etf) ?? []), g.label])
    return [...by].map(([etf, names]) => ({ etf, names: names.join(' + ') })).sort((a, b) => b.etf - a.etf)
  }, [ready?.gex_levels])

  const lastBar = tape.bars.at(-1)
  const price = factor && lastBar ? lastBar.close * factor : null
  const sum = (from: number) =>
    Object.entries(minutes).reduce((n, [t, f]) => (Number(t) >= from ? n + f.buy - f.sell : n), 0)
  const session = Object.values(minutes).reduce((n, f) => n + f.buy - f.sell, 0)
  const near = (etf: number) =>
    Object.entries(tape.prices).reduce((n, [p, f]) => (Math.abs(+p - etf) <= NEAR ? { buy: n.buy + f.buy, sell: n.sell + f.sell } : n), { buy: 0, sell: 0 })
  const up = tape.feeds.hyperliquid

  return (
    <div className="text-[11px]">
      {up && !tape.feeds.okx && <div className="mb-2 text-term-muted">OKX sem resposta: o delta é só da Hyperliquid.</div>}
      {!up && <div className="mb-2 text-term-amber">A ligar ao fluxo ao vivo… Se isto não passar, a tua rede pode estar a bloquear a Hyperliquid.</div>}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div>
          <div className="mb-2 grid grid-cols-3 gap-2 tabular-nums">
            {[
              { label: 'QQQ estimado', value: price ? price.toFixed(2) : '—', cls: 'text-term-text' },
              { label: 'Delta 5 min', value: usd(sum(minuteOf(now) - 4 * MINUTE)), cls: color(sum(minuteOf(now) - 4 * MINUTE)) },
              { label: 'Delta gravado', value: usd(session), cls: color(session) },
            ].map((x) => (
              <div key={x.label}>
                <div className="text-[10px] text-term-muted">{x.label}</div>
                <div className={`text-[14px] font-semibold ${x.cls}`}>{x.value}</div>
              </div>
            ))}
          </div>
          <DeltaBars minutes={minutes} now={now} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left tabular-nums">
            <thead className="text-[10px] text-term-muted">
              <tr>
                <th className="pb-1 pr-3 font-normal">Strike QQQ</th>
                <th className="pb-1 pr-3 font-normal">Delta a ±{NEAR.toFixed(2).replace('.', ',')}</th>
                <th className="pb-1 font-normal">Estado hoje (9:30–11:30 ET)</th>
              </tr>
            </thead>
            <tbody>
              {levels.map((l) => {
                const n = near(l.etf)
                return (
                  <tr key={l.etf} className="border-t border-term-border align-top">
                    <td className="py-1.5 pr-3">
                      <b>{l.etf}</b> <span className="text-term-muted">{l.names}</span>
                    </td>
                    <td className={`whitespace-nowrap py-1.5 pr-3 ${n.buy + n.sell ? color(n.buy - n.sell) : 'text-term-muted'}`}>{n.buy + n.sell ? usd(n.buy - n.sell) : '—'}</td>
                    <td className="py-1.5">{k && factor ? <StateCell s={levelState(l.etf, k, day, minutes, covered)} /> : <span className="text-term-muted">À espera de preço</span>}</td>
                  </tr>
                )
              })}
              {!levels.length && (
                <tr>
                  <td colSpan={3} className="py-2 text-term-muted">
                    Sem strikes de hoje.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <p className="mt-2 text-[10px] text-term-muted">
        Delta = compras agressoras − vendas agressoras. Ao vivo enquanto a página está aberta; o resto da sessão vem do gravador do GitHub, com cerca de 10 minutos de atraso. O delta por strike conta só o que esta página ouviu. Testado com os trades reais do QQQ (601 rejeições
        desde novembro de 2022), o fluxo não separou os bons dos maus trades: a favor −0,31R, contra −0,19R. E o fluxo dos perpétuos
        não replica o do QQQ: o da Binance só teve o mesmo sinal em 51% dos toques. Não uses este painel para confirmar nem para saltar entradas.
      </p>
    </div>
  )
}
