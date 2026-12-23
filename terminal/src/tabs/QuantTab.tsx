import { fmtDayMonth } from '../lib/time'
import { useMemo } from 'react'
import type { CrossData, MacroData, VolView } from '../api'
import { CotBar } from '../components/CotBar'
import { DepthViewTable } from '../components/DepthViewTable'
import { AssetPerformance, CorrMatrix, RollingCorrelation, VolModels } from '../components/CrossAsset'
import { EconCalendar } from '../components/EconCalendar'
import { FomcList } from '../components/FomcList'
import { GammaByExpiry } from '../components/GammaByExpiry'
import { GexHeatmap } from '../components/GexHeatmap'
import { IvSkew } from '../components/IvSkew'
import { LevelHistory } from '../components/LevelHistory'
import { IvSurface3D } from '../components/IvSurface3D'
import { IvTermStructure } from '../components/IvTermStructure'
import { LineChart, SERIES_COLORS } from '../components/LineChart'
import { Panel, PanelGrid, StatRow } from '../components/Panel'
import { BiasTable } from '../components/BiasTable'
import type { HistoryRow, VolDay } from '../lib/history'
import { qqqStrikeLabel } from '../lib/levels'
import { useJson } from '../lib/useJson'
import { useLive, type LiveState } from '../lib/useLive'
import type { CotRow, EconEvent, FomcRow, BiasDay } from '../types'

const VOL_POLL_MS = 5 * 60_000
const MAX_SNAPSHOT_AGE_MS = 36 * 3600_000

// A fallback copy older than a trading day shows expiries that are long gone.
function usableVol(state: LiveState<VolView>): VolView | null {
  const d = state.data
  if (!d) return null
  if (state.source === 'live') return d
  return Date.now() - Date.parse(d.as_of_utc) <= MAX_SNAPSHOT_AGE_MS ? d : null
}

type CotHistory = NonNullable<MacroData['cot']>['history']
const ZERO = [{ value: 0, label: 'neutro' }]
const fmtContracts = (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v / 1000)}K`

// The most recent saved day that is not the day of the live data.
function previousVolDay(days: Record<string, VolDay> | undefined, liveAsOf: string | undefined) {
  if (!days || !liveAsOf) return null
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(liveAsOf))
  // only a recent day is a fair "before": a gap in the saved history would otherwise compare with weeks ago
  const oldest = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.parse(liveAsOf) - 5 * 86_400_000))
  const key = Object.keys(days)
    .sort()
    .filter((d) => d < today && d >= oldest)
    .at(-1)
  if (!key) return null
  const day = days[key]
  const label = `${key.slice(8)}/${key.slice(5, 7)}`
  const byExpiry = new Map<string, number>()
  for (const [dte, iv] of day.term) {
    const expiry = new Date(Date.parse(`${key}T00:00:00Z`) + dte * 86_400_000).toISOString().slice(0, 10)
    byExpiry.set(expiry, iv)
  }
  return { label, byExpiry, skew: { label: `${label} (mesma maturidade)`, points: day.skew } }
}

export default function QuantTab({
  cot,
  cotHistory,
  econ,
  history,
  nqRatio,
  esRatio,
}: {
  cot: CotRow[] | null
  cotHistory: CotHistory | null
  econ: EconEvent[] | null
  history: HistoryRow[]
  nqRatio: number | null
  esRatio: number | null
}) {
  const volHistory = useJson<{ days: Record<string, VolDay> }>('/data/history/vol.json')
  const cotSeries = useMemo(
    () =>
      cotHistory
        ? [
            { label: 'Leveraged funds (especulativo)', color: SERIES_COLORS[0], data: cotHistory.map((h) => ({ time: h.time, value: h.lf_net })) },
            { label: 'Asset managers (institucional)', color: SERIES_COLORS[1], data: cotHistory.map((h) => ({ time: h.time, value: h.am_net })) },
          ]
        : [],
    [cotHistory],
  )
  const fomc = useJson<FomcRow[]>('/data/fomc.json')
  const biasDays = useJson<BiasDay[]>('/data/bias_diaria.json')
  const cross = useLive<CrossData>('/api/cross', { fallback: '/data/snap/cross.json', intervalMs: 15 * 60_000 })
  const nqVol = useLive<VolView>('/api/nq?view=vol', { fallback: '/data/snap/nq_vol.json', intervalMs: VOL_POLL_MS })
  const esVol = useLive<VolView>('/api/es?view=vol', { fallback: '/data/snap/es_vol.json', intervalMs: VOL_POLL_MS })
  const c = cot?.[0]
  const nv = usableVol(nqVol)
  const ev = usableVol(esVol)
  const fmtQqq = qqqStrikeLabel(nqRatio)
  const fmtSpy = qqqStrikeLabel(esRatio)
  const x = cross.data
  const prevVol = useMemo(() => previousVolDay(volHistory.data?.days, nv?.as_of_utc), [volHistory.data, nv?.as_of_utc])

  return (
    <>
      <PanelGrid cols={3}>
        {c && (
          <Panel title="COT Nasdaq-100" src="CFTC · leveraged funds">
            <StatRow label="Semana do relatório" value={fmtDayMonth(c.report_date)} />
            <CotBar cot={c} />
            <StatRow label="Net" value={`${c.lf_net >= 0 ? '+' : ''}${c.lf_net.toLocaleString('en-US')}`} valueClass={c.lf_net >= 0 ? 'text-term-green' : 'text-term-red'} />
            {c.lf_net_prev != null && (
              <StatRow label="Variação vs semana anterior" value={`${c.lf_net - c.lf_net_prev >= 0 ? '+' : ''}${(c.lf_net - c.lf_net_prev).toLocaleString('en-US')}`} />
            )}
            <p className="mt-2 text-[12px] leading-relaxed">{c.reading}</p>
          </Panel>
        )}
        {fomc.data && (
          <Panel title="FOMC" src="Federal Reserve">
            <FomcList fomc={fomc.data} />
          </Panel>
        )}
        {econ && (
          <Panel title="Calendário Macro" src="ForexFactory · hora local">
            <EconCalendar events={econ} />
          </Panel>
        )}
        {biasDays.data && (
          <Panel title="Bias diária · previsto vs real" src="NQ · amplitude do dia" span2>
            <BiasTable days={biasDays.data} />
          </Panel>
        )}
        {cotSeries.length > 0 && (
          <Panel title="COT · Posição líquida" src="contratos · 60 semanas">
            <LineChart series={cotSeries} refLines={ZERO} format={fmtContracts} height={200} />
          </Panel>
        )}
      </PanelGrid>

      {x && (
        <PanelGrid cols={3}>
          <Panel title="Cross-asset · Desempenho" src="fechos diários · Yahoo">
            <AssetPerformance data={x} />
          </Panel>
          <Panel title="Cross-asset · Matriz de correlação">
            <CorrMatrix data={x} />
          </Panel>
          <Panel title="NQ · Correlação móvel" src={`${x.roll_window} dias`}>
            <RollingCorrelation data={x} />
          </Panel>
        </PanelGrid>
      )}

      <PanelGrid>
        <Panel title="Histórico de GEX e níveis" src="hora local">
          <LevelHistory rows={history} />
        </Panel>
      </PanelGrid>

      {(!nv || !ev) && (
        <div className="mb-3 border border-term-border bg-term-panel px-3 py-2 text-[11px] text-term-muted">
          {!nv && <div><span className="text-term-amber font-semibold">NQ</span> · {nqVol.error ? `vol/heatmap indisponíveis agora (${nqVol.error})` : 'a carregar vol/heatmap…'}</div>}
          {!ev && <div><span className="text-term-amber font-semibold">ES</span> · {esVol.error ? `vol/heatmap indisponíveis agora (${esVol.error})` : 'a carregar vol/heatmap…'}</div>}
        </div>
      )}

      {(nv || ev) && (
        <PanelGrid cols={nv && ev ? 2 : 1}>
          {nv && (
            <Panel title="NQ · Depth View" src="GEX $M por ponto NQ · strike × expiração · QQQ">
              <GammaByExpiry data={nv.heatmap} />
              <DepthViewTable data={nv.heatmap} ratio={nqRatio} fmtStrike={fmtQqq} unit="NQ" />
            </Panel>
          )}
          {ev && (
            <Panel title="ES · Depth View" src="GEX $M por ponto ES · strike × expiração · SPY">
              <GammaByExpiry data={ev.heatmap} />
              <DepthViewTable data={ev.heatmap} ratio={esRatio} fmtStrike={fmtSpy} unit="ES" />
            </Panel>
          )}
        </PanelGrid>
      )}

      {(nv || ev) && (
        <PanelGrid cols={nv && ev ? 2 : 1}>
          {nv && (
            <Panel title="NQ · GEX Heatmap" src="strike QQQ × expiração">
              <GexHeatmap data={nv.heatmap} fmtStrike={fmtQqq} />
            </Panel>
          )}
          {ev && (
            <Panel title="ES · GEX Heatmap" src="strike SPY × expiração">
              <GexHeatmap data={ev.heatmap} fmtStrike={fmtSpy} />
            </Panel>
          )}
        </PanelGrid>
      )}

      {ev?.iv_surface && (
        <PanelGrid>
          <Panel title="S&P · IV Surface 3D" src="SPY→ES · strike × dias até expirar · lado OTM · inclui 0DTE">
            <IvSurface3D data={ev.iv_surface} ratio={esRatio} />
          </Panel>
        </PanelGrid>
      )}

      <PanelGrid cols={3}>
        {nv && (
          <Panel title="NQ · IV Term Structure" src="QQQ · ATM por expiração">
            <IvTermStructure data={nv.iv_term} previous={prevVol} />
          </Panel>
        )}
        {nv?.iv_skew.expiry && (
          <Panel title="NQ · IV Skew" src={`QQQ · exp. ${fmtDayMonth(nv.iv_skew.expiry)}`}>
            <IvSkew data={{ ...nv.iv_skew, expiry: nv.iv_skew.expiry }} previous={prevVol?.skew} />
          </Panel>
        )}
        {x && (
          <Panel title="NQ · Vol realizada vs prevista vs implícita" src="NQ=F diário · IV30 QQQ">
            <VolModels data={x} />
          </Panel>
        )}
      </PanelGrid>

      {ev && (
        <PanelGrid cols={2}>
          <Panel title="ES · IV Term Structure" src="SPY · ATM por expiração">
            <IvTermStructure data={ev.iv_term} />
          </Panel>
          {ev.iv_skew.expiry && (
            <Panel title="ES · IV Skew" src={`SPY · exp. ${fmtDayMonth(ev.iv_skew.expiry)}`}>
              <IvSkew data={{ ...ev.iv_skew, expiry: ev.iv_skew.expiry }} />
            </Panel>
          )}
        </PanelGrid>
      )}
    </>
  )
}
