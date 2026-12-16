import { lazy, Suspense, useEffect, useMemo } from 'react'
import type { MacroData, NqCore } from './api'
import { ErrorBoundary } from './components/ErrorBoundary'
import { LiveStatus } from './components/LiveStatus'
import { NextEvent } from './components/NextEvent'
import { TickerTape } from './components/TickerTape'
import { useAutoAlerts } from './lib/autoAlerts'
import { useLevelHistory, type HistoryRow } from './lib/history'
import { useJson } from './lib/useJson'
import { useLive } from './lib/useLive'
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

export default function App() {
  const [tab, setTab] = usePersistentState<Tab>('tab', 'hoje', isTab)

  const nq = useLive<NqCore>('/api/nq', { fallback: '/data/snap/nq.json' })
  const es = useLive<NqCore>('/api/es', { fallback: '/data/snap/es.json' })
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
  const liveNq = nq.source === 'live' ? nq.data : null
  const liveEs = es.source === 'live' ? es.data : null
  const autoAlerts = useAutoAlerts(liveNq, liveEs, notify)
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
            { label: 'NQ', source: nq.source, asOf: nq.data?.level.as_of_utc, error: nq.error },
            { label: 'ES', source: es.source, asOf: es.data?.level.as_of_utc, error: es.error },
          ]}
        />
      </div>

      <ErrorBoundary label={TABS.find((t) => t.id === tab)?.label ?? ''} key={tab}>
        <Suspense fallback={<div className="text-[11px] text-term-muted py-6">A carregar…</div>}>
          {tab === 'hoje' && <HojeTab nq={nq} es={es} narrative={narrative.data} alerts={allAlerts} notify={notify} onToggleNotify={toggleNotify} econ={econ} trades={trades.data} />}
          {tab === 'quant' && <QuantTab cot={cot} cotHistory={macro.data?.cot?.history ?? null} econ={econ} history={history} nqRatio={nq.data?.meta.ratio ?? null} esRatio={es.data?.meta.ratio ?? null} />}
        </Suspense>
      </ErrorBoundary>

      <footer className="mt-4 pt-2 border-t border-term-border text-[10px] text-term-muted">
        NQ/ES Terminal · níveis e preços calculados ao vivo a cada minuto (opções QQQ e SPY via Cboe ou Nasdaq com ~15 min de atraso, NQ=F e ES=F via Yahoo) · bias,
        scorecard e alertas são julgamento manual · poc-strat
      </footer>
    </div>
  )
}
