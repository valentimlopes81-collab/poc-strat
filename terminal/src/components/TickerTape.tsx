import type { NqCore } from '../api'
import { fmtInt, signed } from '../lib/levels'
import type { CotRow } from '../types'

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span>
      <span className="text-term-muted mr-1.5">{label}</span>
      {children}
    </span>
  )
}

const tone = (v: number) => (v >= 0 ? 'text-term-green' : 'text-term-red')

function dayPct(core: NqCore | null) {
  const px = core?.level.price_qqq
  const prev = core?.meta.prev_close_qqq
  return px && prev ? (px / prev - 1) * 100 : null
}

function IndexItem({ label, core }: { label: string; core: NqCore }) {
  const pct = core.level.change_pct ?? dayPct(core)
  return (
    <Item label={label}>
      <span className="font-semibold">{fmtInt(core.level.price)}</span>
      {pct != null && <span className={`ml-1.5 ${tone(pct)}`}>{signed(pct)}%</span>}
      <span className={`ml-1.5 ${tone(core.level.gex_total_b)}`}>GEX {signed(core.level.gex_total_b)}B</span>
    </Item>
  )
}

export function TickerTape({ nq, es, cot }: { nq: NqCore | null; es: NqCore | null; cot: CotRow[] | null }) {
  const cotRow = cot?.[0] ?? null

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] tabular-nums py-1">
      {nq && <IndexItem label="NQ" core={nq} />}
      {es && <IndexItem label="ES" core={es} />}
      {nq?.level.vix != null && (
        <Item label="VIX">
          <span className="font-semibold">{nq.level.vix.toFixed(2)}</span>
          {nq.level.vix_change_pct != null && <span className={`ml-1.5 ${nq.level.vix_change_pct >= 0 ? 'text-term-red' : 'text-term-green'}`}>{signed(nq.level.vix_change_pct, 1)}%</span>}
        </Item>
      )}
      {cotRow && (
        <Item label="COT NQ">
          <span className={tone(cotRow.lf_net)}>
            {cotRow.lf_net >= 0 ? '+' : ''}
            {cotRow.lf_net.toLocaleString('en-US')}
          </span>
        </Item>
      )}
    </div>
  )
}
