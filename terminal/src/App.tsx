import { lazy, Suspense, useEffect, useMemo } from 'react'
import type { CandlesResp, MacroData, NqCore } from './api'
import { ErrorBoundary } from './components/ErrorBoundary'
import { LiveStatus } from './components/LiveStatus'
import { NextEvent } from './components/NextEvent'
import { TickerTape } from './components/TickerTape'
import { useAutoAlerts } from './lib/autoAlerts'
import { useLevelHistory, type HistoryRow } from './lib/history'
import { coreAtPrice, quoteFrom } from './lib/livePrice'
import { useJson } from './lib/useJson'
import { useLive, type LiveState } from './lib/useLive'
import { oneOf, usePersistentState } from './lib/usePersistentState'
import { HojeTab } from './tabs/HojeTab'
import type { AlertRow, CotRow, EconEvent, LevelRow, TradeRow } from './types'

const QuantTab = lazy(() => import('./tabs/QuantTab'))
// Performance tab removida (06/11, conta encerrada) -- volta quando houver
// uma conta nova para mostrar. PerfTab.tsx e os dados de trades ficam intactos.

type Tab = 'hoje' | 'quant'
const isTab = oneOf<Tab>('hoje', 'quant')
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'hoje', label: 'Hoje' },
  { id: 'quant', label: 'Quant' },
]

/** The options reading with the current futures price on it, which has its own feed and outlives an options outage. */
function useIndex(key: 'nq' | 'es') {
  const core = useLive<NqCore>(`/api/${key}`, { fallback: `/data/snap/${key}.json` })
  const candles = useLive<CandlesResp>(`/api/candles?symbol=${key}&tf=5m`, { fallback: `/data/snap/candles_${key}_5m.json` })
  const quote = useMemo(() => (candles.source === 'live' ? quoteFrom(candles.data) : null), [candles.source, candles.data])
  const state = useMemo<LiveState<NqCore>>(() => ({ ...core, data: coreAtPrice(core.data, quote) }), [core, quote])
  return { core, state, quote, candles }
}

export default function App() {
  const [tab, setTab] = usePersistentState<Tab>('tab', 'hoje', isTab)

  const nqIndex = useIndex('nq')
  const esIndex = useIndex('es')
  const nq = nqIndex.state
  const es = esIndex.state
  const narrative = useJson<LevelRow[]>('/data/levels.json')
  const macro = useLive<MacroData>('/api/macro', { fallback: '/data/snap/macro.json', intervalMs: 30 * 60_000 })
  // last export of the slower Python job, shown until (or if) the live copy arrives
  const cotStatic = useJson<CotRow[]>('/data/cot.json')
  const econStatic = useJson<EconEvent[]>('/data/econ_calendar.json')
  const cot = macro.data?.cot ? [macro.data.cot.latest] : cotStatic.data
  const econ = macro.data?.calendar ?? econStatic.data
  const alerts = useJson<AlertRow[]>('/data/alerts.json')
  const trades = useJson<TradeRow[]>('/data/trades.json')
  const savedHistory = useJson<{ rows: HistoryRow[] }>('/data/history/levels.json')
  const [notify, setNotify] = usePersistentState<boolean>('notify', false)
  const liveNq = nq.source === 'live' ? nqIndex.core.data : null
  const liveEs = es.source === 'live' ? esIndex.core.data : null
  // the rules compare consecutive prices, so they wait for a current one: starting from
  // the price saved with an old reading would raise crosses that did not just happen
  const autoAlerts = useAutoAlerts(nqIndex.quote ? nq.data : liveNq, esIndex.quote ? es.data : liveEs, notify)
  const allAlerts = useMemo(() => [...autoAlerts, ...(alerts.data ?? [])], [autoAlerts, alerts.data])

  const toggleNotify = () => {
    // the permission prompt has to come from a click
    if (!notify && typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission()
    setNotify(!notify)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.ctrlKey || e.metaKey || e.altKey || el?.closest('input, textarea, select')) return
      const hit = TABS[Number(e.key) - 1]
      if (hit) setTab(hit.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setTab])

  const history = useLevelHistory(savedHistory.data?.rows ?? null, liveNq, liveEs)

  return (
    <div className="min-h-screen bg-term-bg text-term-text font-mono text-[13px] p-3 md:p-4 max-w-[1400px] mx-auto">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-term-border pb-2 mb-3">
        <div className="text-base font-bold tracking-wide">
          <span className="text-term-amber">NQ</span>/<span className="text-term-amber">ES</span> TERMINAL
        </div>
        <TickerTape nq={nq.data} es={es.data} cot={cot} />
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <nav className="inline-flex border border-term-border">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              title={`Atalho: tecla ${i + 1}`}
              className={`px-4 py-1.5 text-[11px] uppercase tracking-wider font-semibold border-r border-term-border last:border-r-0 ${
                tab === t.id ? 'bg-term-amber text-black' : 'bg-term-panel text-term-muted hover:text-term-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <NextEvent events={econ} />
        <LiveStatus
          feeds={[
            { label: 'Preço', source: nqIndex.candles.source, asOf: nqIndex.quote ? new Date(nqIndex.quote.time * 1000).toISOString() : undefined, error: nqIndex.candles.error, maxAgeMs: 20 * 60_000 },
            { label: 'Opções NQ', source: nq.source, asOf: nq.data?.level.as_of_utc, error: nq.error },
            { label: 'Opções ES', source: es.source, asOf: es.data?.level.as_of_utc, error: es.error },
          ]}
        />
      </div>

      <ErrorBoundary label={TABS.find((t) => t.id === tab)?.label ?? ''} key={tab}>
        <Suspense fallback={<div className="text-[11px] text-term-muted py-6">A carregar…</div>}>
          {tab === 'hoje' && <HojeTab nq={nq} es={es} nqQuote={nqIndex.quote} esQuote={esIndex.quote} narrative={narrative.data} alerts={allAlerts} notify={notify} onToggleNotify={toggleNotify} econ={econ} trades={trades.data} />}
          {tab === 'quant' && <QuantTab cot={cot} cotHistory={macro.data?.cot?.history ?? null} econ={econ} history={history} nqRatio={nq.data?.meta.ratio ?? null} esRatio={es.data?.meta.ratio ?? null} />}
        </Suspense>
      </ErrorBoundary>

      <footer className="mt-4 pt-2 border-t border-term-border text-[10px] text-term-muted">
        NQ/ES Terminal · preço NQ=F e ES=F (Yahoo, ~10 min de atraso; variação desde o fecho das 16:00 ET) · níveis de opções QQQ e SPY (Cboe ou Nasdaq, ~15 min de atraso) ao vivo ou da última cópia, com a
        hora indicada em cima · bias e cenários são julgamento manual · poc-strat
      </footer>
    </div>
  )
}
