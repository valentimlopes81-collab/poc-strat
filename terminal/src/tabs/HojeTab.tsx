import { lazy, Suspense, useMemo, useState } from 'react'
import type { IChartApi } from 'lightweight-charts'
import type { CandlesResp, NqCore, PlaysResp, StrikeValue, Timeframe } from '../api'
import { AlertsFeed } from '../components/AlertsFeed'
import { ExpectedMove } from '../components/ExpectedMove'
import { BreakdownByStrike } from '../components/BreakdownByStrike'
import { GexDepthChart } from '../components/GexDepthChart'
import { GexProfile } from '../components/GexProfile'
import { Badge, Panel, PanelGrid, Segmented, StatRow } from '../components/Panel'
import { OrderFlow } from '../components/OrderFlow'
import { PlanoDoDia } from '../components/PlanoDoDia'
import { PlaysDoDia } from '../components/PlaysDoDia'
import { SectionNav, type Section } from '../components/SectionNav'
import { PriceChart, type EconMarker, type PriceLevel, type TradeMarker } from '../components/PriceChart'
import { VixChart } from '../components/VixChart'
import { VolumeByStrike } from '../components/VolumeByStrike'
import { VolumeChart, type VolumeBar } from '../components/VolumeChart'
import { fmtInt, gexAt, qqqStrikeLabel, signed, withNarrative } from '../lib/levels'
import type { Quote } from '../lib/livePrice'
import { fmtDayMonth } from '../lib/time'
import { fmtCompact } from '../lib/useJson'
import { useLive, type LiveState } from '../lib/useLive'
import { oneOf, usePersistentState } from '../lib/usePersistentState'
import type { AlertRow, EconEvent, LevelRow, TradeRow } from '../types'

const NetDrift = lazy(() => import('../components/NetDrift'))

const TF_OPTIONS: Array<{ value: Timeframe; label: string }> = [
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '1h', label: '1h' },
  { value: '1d', label: '1D' },
]
const isTf = oneOf<Timeframe>('5m', '15m', '1h', '1d')
const DEFAULT_BARS: Record<Timeframe, number> = { '5m': 190, '15m': 200, '1h': 240, '1d': 130 }

type Metric = 'gex' | 'dex' | 'vanna' | 'charm'
const isMetric = oneOf<Metric>('gex', 'dex', 'vanna', 'charm')
const METRICS: Array<{ value: Metric; label: string }> = [
  { value: 'gex', label: 'Gamma' },
  { value: 'dex', label: 'Delta' },
  { value: 'vanna', label: 'Vanna' },
  { value: 'charm', label: 'Charm' },
]
const METRIC_INFO: Record<Metric, { label: string; pos: string; neg: string; help: string }> = {
  gex: {
    label: 'GEX',
    pos: 'call-heavy · pin',
    neg: 'put-heavy · acelera',
    help: 'Gamma por strike: onde o hedging dos dealers trava o preço (verde) ou o acelera (vermelho).',
  },
  dex: {
    label: 'DEX',
    pos: 'pende p/ calls',
    neg: 'pende p/ puts',
    help: 'Delta do open interest por strike, em $ de subjacente. Proxy do skew direcional do OI, não da posição dos dealers.',
  },
  vanna: {
    label: 'Vanna',
    pos: 'dealers compram',
    neg: 'dealers vendem',
    help: 'Fluxo de hedge estimado por strike se a volatilidade implícita cair 1 ponto (com vol a subir, o sinal inverte). Sem as opções que expiram nas próximas 24h.',
  },
  charm: {
    label: 'Charm',
    pos: 'dealers compram',
    neg: 'dealers vendem',
    help: 'Fluxo de hedge estimado por strike só pela passagem de 1 dia, com preço e vol parados. Sem as opções que expiram nas próximas 24h.',
  },
}

function buildEconMarkers(events: EconEvent[] | null): EconMarker[] {
  const marks: EconMarker[] = []
  for (const e of events ?? []) {
    if (e.impact !== 'High' && e.impact !== 'Medium') continue
    const time = Math.floor(new Date(e.date).getTime() / 1000)
    if (!Number.isNaN(time)) marks.push({ time, label: e.title, impact: e.impact })
  }
  return marks
}

function buildTradeMarkers(trades: TradeRow[] | null, daily: CandlesResp['candles']): TradeMarker[] {
  if (!trades || !daily.length) return []
  const byDate = new Map(daily.map((c) => [new Date(c.time * 1000).toISOString().slice(5, 10), c.time]))
  const markers: TradeMarker[] = []
  for (const t of trades) {
    const [dd, mm] = t.date.split('/')
    if (!dd || !mm) continue
    const time = byDate.get(`${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`)
    if (time != null) markers.push({ time, result: t.result, label: `${t.id} ${t.pnl_usd >= 0 ? '+' : ''}${t.pnl_usd.toFixed(0)}` })
  }
  return markers
}

const volumeBars = (candles: CandlesResp['candles']): VolumeBar[] =>
  candles.map((c) => ({ time: c.time, value: c.volume ?? 0, color: c.close >= c.open ? '#00d96488' : '#ff3b3088' }))

function strikesFor(core: NqCore, metric: Metric): StrikeValue[] {
  return { gex: core.gex_strikes, dex: core.dex_strikes, vanna: core.vanna_strikes, charm: core.charm_strikes }[metric]
}

function FlowStats({ core }: { core: NqCore }) {
  const v = core.flows.vanna_per_volpt_b
  const c = core.flows.charm_per_day_b
  const side = (x: number) => (x >= 0 ? 'compra' : 'venda')
  return (
    <>
      {v != null && <StatRow label="Vanna · se a IV cair 1pt" value={`${signed(v)}B (${side(v)})`} valueClass={v >= 0 ? 'text-term-green' : 'text-term-red'} />}
      {c != null && <StatRow label="Charm · por dia que passa" value={`${signed(c)}B (${side(c)})`} valueClass={c >= 0 ? 'text-term-green' : 'text-term-red'} />}
    </>
  )
}

function ChartLoading({ state, height = 280 }: { state: LiveState<unknown>; height?: number }) {
  return (
    <div className="flex items-center justify-center text-[11px] text-term-muted" style={{ height }}>
      {state.error ? `Sem dados de preço: ${state.error}` : 'A carregar preço…'}
    </div>
  )
}

interface IndexDef {
  key: 'nq' | 'es'
  label: 'NQ' | 'ES'
  futures: string
  etf: string
  flow: string
  fallback5m: string
  defaultTf: Timeframe
}

const NQ_DEF: IndexDef = { key: 'nq', label: 'NQ', futures: 'NQ=F', etf: 'QQQ', flow: 'qqqflow', fallback5m: '/data/snap/candles_nq_5m.json', defaultTf: '5m' }
const ES_DEF: IndexDef = { key: 'es', label: 'ES', futures: 'ES=F', etf: 'SPY', flow: 'spyflow', fallback5m: '/data/snap/candles_es_5m.json', defaultTf: '5m' }

function IndexChartPanel({ def, core, econ, trades }: { def: IndexDef; core: NqCore | null; econ: EconEvent[] | null; trades?: TradeRow[] | null }) {
  const [tf, setTf] = usePersistentState<Timeframe>(`${def.key}-tf`, def.defaultTf, isTf)
  const [chart, setChart] = useState<IChartApi | null>(null)
  const candles = useLive<CandlesResp>(`/api/candles?symbol=${def.key}&tf=${tf}`, { fallback: tf === '5m' ? def.fallback5m : undefined })
  const flow = useLive<CandlesResp>(tf === '5m' ? `/api/candles?symbol=${def.flow}` : null)
  const ratio = core?.meta.ratio ?? null
  const bars = candles.data?.candles

  const econMarkers = useMemo(() => buildEconMarkers(econ), [econ])
  const tradeMarkers = useMemo(() => (trades && tf === '1d' && bars ? buildTradeMarkers(trades, bars) : undefined), [tf, bars, trades])
  const volume = useMemo(() => (bars ? volumeBars(bars) : []), [bars])
  const flowBars = useMemo<VolumeBar[]>(() => {
    if (!bars || !flow.data?.candles.length) return []
    const byTime = new Map(flow.data.candles.map((c) => [c.time, (c.calls_volume ?? 0) - (c.puts_volume ?? 0)]))
    return bars.map((c) => {
      const delta = byTime.get(c.time)
      return delta == null ? { time: c.time, value: null } : { time: c.time, value: delta, color: delta >= 0 ? '#00d964' : '#ff3b30' }
    })
  }, [bars, flow.data])

  const levels = useMemo<PriceLevel[]>(() => {
    if (!core) return []
    const l = core.level
    const out: PriceLevel[] = []
    if (l.call_wall != null) out.push({ value: l.call_wall, color: '#00d964', title: 'Call Wall' })
    if (l.zero_gamma != null) out.push({ value: l.zero_gamma, color: '#ff9f1c', title: 'Zero-γ', style: 'dashed' })
    if (l.put_wall != null) out.push({ value: l.put_wall, color: '#ff3b30', title: 'Put Wall' })
    const wall0 = core.zero_dte?.gamma_wall
    if (wall0 != null && wall0 !== l.call_wall && wall0 !== l.put_wall) out.push({ value: wall0, color: '#4fc3f7', title: '0DTE', style: 'dotted' })
    const em = core.expected_moves[0]
    if (ratio && em?.upper != null && em.lower != null && tf !== '1d') {
      out.push({ value: Math.round(em.upper * ratio), color: '#7a7a7a', title: 'EM+', style: 'dotted' })
      out.push({ value: Math.round(em.lower * ratio), color: '#7a7a7a', title: 'EM−', style: 'dotted' })
    }
    return out
  }, [core, ratio, tf])

  return (
    <Panel
      title={`${def.label} · Preço + Confluências`}
      src={`${def.futures} futuros · ${tf === '1d' ? 'diário' : 'hora local'}${tf === '5m' || tf === '15m' ? ' · killzones' : ''}`}
      right={<Segmented options={TF_OPTIONS} value={tf} onChange={setTf} />}
    >
      {bars?.length ? (
        <>
          <PriceChart
            candles={bars}
            levels={levels}
            viewKey={`${def.key}-${tf}`}
            defaultBars={DEFAULT_BARS[tf]}
            tradeMarkers={tradeMarkers}
            killzones={tf === '5m' || tf === '15m'}
            econEvents={tf === '1d' ? undefined : econMarkers}
            onChartApi={setChart}
          />
          <div className="mt-1 text-[10px] text-term-muted uppercase tracking-wide">Volume</div>
          <VolumeChart data={volume} syncWith={chart} />
          {tf === '5m' && flowBars.length > 0 && (
            <>
              <div className="mt-1 text-[10px] text-term-muted uppercase tracking-wide">Volume de opções {def.etf} · calls − puts (sessão de hoje)</div>
              <VolumeChart data={flowBars} syncWith={chart} />
            </>
          )}
        </>
      ) : (
        <ChartLoading state={candles} />
      )}
    </Panel>
  )
}

function GexPanel({ def, core }: { def: IndexDef; core: NqCore }) {
  const l = core.level
  const ratio = core.meta.ratio
  const fmtEtf = qqqStrikeLabel(ratio)
  const gexNow = l.price_time_utc ? gexAt(core.profile, l.price_qqq) : null
  return (
    <Panel title={`${def.label} · Gamma Exposure`} src={`opções ${def.etf} ≤21d${core.meta.source === 'nasdaq' ? ' · via Nasdaq' : ''}`} right={<Badge tone={l.gex_total_b >= 0 ? 'ok' : 'bad'}>{l.gex_total_b >= 0 ? 'GEX+' : 'GEX−'}</Badge>}>
      <StatRow label="Preço" value={`${def.label} ${fmtInt(l.price)} · ${def.etf} ${l.price_qqq?.toFixed(2)}`} />
      {gexNow != null && gexNow < 0 !== l.gex_total_b < 0 && (
        <p className="my-1 text-[11px] text-term-amber">
          ⚠ O GEX foi calculado com outro preço. Pela curva abaixo, ao preço atual seria {signed(gexNow)}B: o regime pode já ter mudado.
        </p>
      )}
      <StatRow label="GEX total" value={`${signed(l.gex_total_b)}B`} valueClass={l.gex_total_b >= 0 ? 'text-term-green' : 'text-term-red'} />
      {core.zero_dte && <StatRow label="GEX só 0DTE" value={`${signed(core.zero_dte.gex_total_b)}B`} valueClass={core.zero_dte.gex_total_b >= 0 ? 'text-term-green' : 'text-term-red'} />}
      <StatRow label="Call Wall" value={l.call_wall_ref ?? '—'} />
      <StatRow label="Put Wall" value={l.put_wall_ref ?? '—'} />
      <StatRow label="Zero-gamma" value={l.zero_gamma_ref ?? '—'} />
      <StatRow label={`Max pain (${fmtDayMonth(core.max_pain_expiry)})`} value={core.max_pain_qqq != null ? fmtEtf(core.max_pain_qqq) : '—'} />
      <StatRow label="Put/Call · OI próx. exp. / volume hoje" value={`${core.pcr_oi?.toFixed(2) ?? '—'} / ${core.pcr_volume?.toFixed(2) ?? '—'}`} />
      <StatRow label={`VIX · IV30 ${def.etf}`} value={`${l.vix?.toFixed(2) ?? '—'}${l.vix_reading ? ` (${l.vix_reading})` : ''} · ${core.meta.iv30?.toFixed(1) ?? '—'}%`} />
      <div className="mt-3 text-[10px] uppercase tracking-wide text-term-muted">Perfil de GEX · como muda o regime se o preço mexer</div>
      <GexProfile
        points={core.profile}
        spot={l.price_qqq ?? 0}
        fmtPrice={(p) => (ratio ? fmtInt(p * ratio) : p.toFixed(0))}
        markers={[
          ...(l.zero_gamma_qqq != null ? [{ value: l.zero_gamma_qqq, label: 'Zero-γ', color: '#ff9f1c' }] : []),
          ...(l.put_wall_qqq != null ? [{ value: l.put_wall_qqq, label: 'Put Wall', color: '#ff3b30' }] : []),
          ...(l.call_wall_qqq != null ? [{ value: l.call_wall_qqq, label: 'Call Wall', color: '#00d964' }] : []),
        ]}
      />
    </Panel>
  )
}

function ExposurePanel({ def, core }: { def: IndexDef; core: NqCore }) {
  const [metric, setMetric] = usePersistentState<Metric>(`${def.key}-metric`, 'gex', isMetric)
  return (
    <Panel title={`${def.label} · Exposição por strike`} src={`${def.etf} · pontos ${def.label}`} right={<Segmented options={METRICS} value={metric} onChange={setMetric} />}>
      {(metric === 'vanna' || metric === 'charm') && <FlowStats core={core} />}
      {metric === 'dex' && core.level.dex_total_b != null && (
        <StatRow label="DEX total" value={`${signed(core.level.dex_total_b)}B`} valueClass={core.level.dex_total_b >= 0 ? 'text-term-green' : 'text-term-red'} />
      )}
      <GexDepthChart
        rows={strikesFor(core, metric)}
        priceVal={core.level.price_qqq ?? null}
        fmtStrike={qqqStrikeLabel(core.meta.ratio)}
        label={METRIC_INFO[metric].label}
        positiveHint={METRIC_INFO[metric].pos}
        negativeHint={METRIC_INFO[metric].neg}
      />
      <p className="mt-1 text-[10px] text-term-muted">{METRIC_INFO[metric].help}</p>
    </Panel>
  )
}

const expiryLabel = (e: string) => `expira ${fmtDayMonth(e)}`

function BreakdownPanel({ def, core }: { def: IndexDef; core: NqCore }) {
  const z = core.zero_dte
  return (
    <Panel title={`${def.label} · 0DTE por strike`} src={z ? `${def.etf} · ${expiryLabel(z.expiry)} · ±3% do preço` : undefined}>
      {z ? (
        <BreakdownByStrike zeroDte={z} spot={core.level.price_qqq ?? 0} fmtStrike={qqqStrikeLabel(core.meta.ratio)} />
      ) : (
        <div className="text-[11px] text-term-muted py-3">Sem expiração nas próximas 24h (mercado fechado).</div>
      )}
    </Panel>
  )
}

function ZeroDteRow({ def, core }: { def: IndexDef; core: NqCore }) {
  const ratio = core.meta.ratio
  const fmtEtf = qqqStrikeLabel(ratio)
  const z = core.zero_dte
  return (
    <PanelGrid cols={3}>
      <Panel title={`${def.label} · 0DTE`} src={z ? expiryLabel(z.expiry) : undefined}>
        {z ? (
          <>
            <StatRow label="Gamma Wall 0DTE" value={z.gamma_wall_qqq != null ? fmtEtf(z.gamma_wall_qqq) : '—'} />
            <StatRow label="Call Resistance" value={z.call_resistance_qqq != null ? fmtEtf(z.call_resistance_qqq) : '—'} />
            <StatRow label="Put Support" value={z.put_support_qqq != null ? fmtEtf(z.put_support_qqq) : '—'} />
            <StatRow label="Volume calls / puts" value={`${fmtCompact(z.volume_calls)} / ${fmtCompact(z.volume_puts)}`} />
            <div className="mt-2">
              <GexDepthChart rows={z.strikes} priceVal={core.level.price_qqq ?? null} fmtStrike={fmtEtf} label="GEX 0DTE" />
            </div>
          </>
        ) : (
          <div className="text-[11px] text-term-muted py-3">Sem expiração nas próximas 24h (mercado fechado).</div>
        )}
      </Panel>
      <Panel title={`${def.label} · Expected Move`} src="1 desvio-padrão implícito nas opções">
        <ExpectedMove moves={core.expected_moves} spot={core.level.price_qqq ?? 0} toDisplay={(v) => (ratio ? v * ratio : v)} fmtMove={(v) => `${v} ${ratio ? 'pts' : def.etf}`} />
      </Panel>
      <Panel title={`${def.label} · Volume de opções por strike`} src={`${def.etf} · todas as expirações`}>
        <VolumeByStrike rows={core.volume_strikes} spot={core.level.price_qqq ?? 0} fmtStrike={fmtEtf} />
        <StatRow label="Prémio negociado hoje · calls / puts" value={`$${fmtCompact(core.premium_traded.calls)} / $${fmtCompact(core.premium_traded.puts)}`} />
        <p className="mt-1 text-[10px] text-term-muted">Volume não distingue compra de venda: mostra onde está a atividade, não a direção.</p>
      </Panel>
    </PanelGrid>
  )
}

function MissingFeeds({ feeds }: { feeds: Array<{ label: string; state: LiveState<NqCore> }> }) {
  const missing = feeds.filter((f) => !f.state.data)
  if (!missing.length) return null
  return (
    <div className="mb-3 border border-term-border bg-term-panel px-3 py-2 text-[11px] text-term-muted">
      {missing.map((f) => (
        <div key={f.label}>
          <span className="text-term-amber font-semibold">{f.label}</span> · {f.state.error ? `opções indisponíveis agora (${f.state.error}) — tenta de novo a cada minuto` : 'a carregar opções…'}
        </div>
      ))}
    </div>
  )
}

const SECTIONS: Section[] = [
  { id: 'plays', label: 'Plays' },
  { id: 'orderflow', label: 'Order flow' },
  { id: 'fluxo', label: 'Opções' },
  { id: 'plano', label: 'Plano' },
  { id: 'alertas', label: 'Alertas' },
  { id: 'preco', label: 'Gráficos' },
  { id: 'gex', label: 'GEX' },
  { id: 'strikes', label: 'Strikes' },
  { id: 'exposicao', label: 'Exposição' },
  { id: 'zerodte', label: '0DTE' },
  { id: 'vix', label: 'VIX' },
]

export function HojeTab({
  nq,
  es,
  nqQuote,
  esQuote,
  narrative,
  alerts,
  notify,
  onToggleNotify,
  econ,
  trades,
}: {
  nq: LiveState<NqCore>
  es: LiveState<NqCore>
  nqQuote: Quote | null
  esQuote: Quote | null
  narrative: LevelRow[] | null
  alerts: AlertRow[]
  notify: boolean
  onToggleNotify: () => void
  econ: EconEvent[] | null
  trades: TradeRow[] | null
}) {
  const n = nq.data
  const e = es.data
  const cols = n && e ? 2 : 1
  const vix = useLive<CandlesResp>('/api/candles?symbol=vix&tf=1d', { intervalMs: 15 * 60_000 })
  const nqPlays = useLive<PlaysResp>('/api/nq?view=plays', { fallback: '/data/snap/plays_nq.json', intervalMs: 60_000 })
  const esPlays = useLive<PlaysResp>('/api/es?view=plays', { fallback: '/data/snap/plays_es.json', intervalMs: 60_000 })
  const vixSeries = useMemo(() => (vix.data?.candles ?? []).map((c) => ({ time: c.time, value: c.close })), [vix.data])
  const planRows = useMemo(() => {
    const rows: LevelRow[] = []
    if (n) rows.push(withNarrative(n.level, narrative))
    if (e) rows.push(withNarrative(e.level, narrative))
    return rows
  }, [n, e, narrative])

  return (
    <>
      <SectionNav sections={SECTIONS} nq={nqQuote} es={esQuote} />
      <PanelGrid id="plays">
        <Panel title="Plays do Dia" src="setups numéricos do paper · entrada / stop / alvos / tamanho · atualiza a cada minuto · nunca sinal isolado">
          <PlaysDoDia nq={nqPlays} es={esPlays} nqQuote={nqQuote} esQuote={esQuote} />
        </Panel>
      </PanelGrid>
      <PanelGrid id="orderflow">
        <Panel title="Order flow nos strikes" src="perpétuos do Nasdaq-100 (Hyperliquid) e do QQQ (OKX) · ao vivo · não é o livro da CME">
          <OrderFlow plays={nqPlays.data} />
        </Panel>
      </PanelGrid>
      <PanelGrid id="fluxo">
        <Panel title="Fluxo de opções" src="QQQ 0DTE OTM · premium comprado − vendido (estimativa a partir de fotografias por minuto) · até ~12 min de atraso">
          <Suspense fallback={<div className="text-term-muted text-[11px]">a carregar…</div>}>
            <NetDrift />
          </Suspense>
        </Panel>
      </PanelGrid>
      {planRows.length > 0 && (
        <PanelGrid id="plano">
          <Panel title="Plano do Dia" src="níveis ao vivo · bias e cenários são julgamento manual, nunca sinal de entrada">
            <PlanoDoDia levels={planRows} />
          </Panel>
        </PanelGrid>
      )}
      <PanelGrid id="alertas">
        <Panel
          title="Alertas"
          src="manuais + automáticos enquanto o terminal está aberto"
          right={
            <button
              onClick={onToggleNotify}
              className={`px-2 py-0.5 border text-[10px] whitespace-nowrap ${notify ? 'border-term-amber text-term-amber' : 'border-term-border text-term-muted hover:text-term-text'}`}
              title="Notificação do sistema e som a cada alerta automático"
            >
              {notify ? '🔔 Notificações ligadas' : '🔕 Notificações desligadas'}
            </button>
          }
        >
          <AlertsFeed alerts={alerts} />
        </Panel>
      </PanelGrid>

      {(!n || !e) && <MissingFeeds feeds={[{ label: 'NQ', state: nq }, { label: 'ES', state: es }]} />}

      <PanelGrid cols={2} id="preco">
        <IndexChartPanel def={NQ_DEF} core={n} econ={econ} trades={trades} />
        <IndexChartPanel def={ES_DEF} core={e} econ={econ} />
      </PanelGrid>

      <PanelGrid cols={cols} id="gex">
        {n && <GexPanel def={NQ_DEF} core={n} />}
        {e && <GexPanel def={ES_DEF} core={e} />}
      </PanelGrid>

      <PanelGrid cols={cols} id="strikes">
        {n && <BreakdownPanel def={NQ_DEF} core={n} />}
        {e && <BreakdownPanel def={ES_DEF} core={e} />}
      </PanelGrid>

      <PanelGrid cols={cols} id="exposicao">
        {n && <ExposurePanel def={NQ_DEF} core={n} />}
        {e && <ExposurePanel def={ES_DEF} core={e} />}
      </PanelGrid>

      <div id="zerodte" className="scroll-mt-20 md:scroll-mt-12">
        {n && <ZeroDteRow def={NQ_DEF} core={n} />}
        {e && <ZeroDteRow def={ES_DEF} core={e} />}
      </div>

      {vix.data && (
        <PanelGrid id="vix">
          <Panel title="VIX · Volatilidade" src="1 ano · referências em 20 e 30">
            <VixChart data={vixSeries} height={170} />
          </Panel>
        </PanelGrid>
      )}

      <p className="text-[11px] text-term-muted mt-2">
        Níveis de contexto apenas — nunca um sinal de entrada. GEX, vanna e charm assumem a convenção pública de posicionamento dos dealers (long calls / short puts); é uma
        aproximação a partir do open interest, não fluxo observado.
      </p>
    </>
  )
}
