import { useEffect, useLayoutEffect, useRef } from 'react'
import { createChart, LineStyle, TickMarkType, type IChartApi, type ISeriesApi, type Time, type UTCTimestamp } from 'lightweight-charts'
import { usePanelFullscreen } from '../lib/panelFullscreen'
import { fmtLocalFull, fmtLocalTime } from '../lib/time'
import { useJson } from '../lib/useJson'

export type FlowPoint = { t: number; spot: number; call: number; put: number; netVol: number; callVol: number; putVol: number }
type FlowFile = { symbol: string; expiry: string; updated_utc: string; method: string; points: FlowPoint[] }

const GREEN = '#39d353'
const RED = '#ff4d4d'
const BLUE = '#4f8cff'

const fmtPrem = (v: number) => {
  const a = Math.abs(v)
  const s = v < 0 ? '-' : ''
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(2)}M`
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(2)}K`
  return `${s}$${a.toFixed(0)}`
}
const fmtVol = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}K` : v.toFixed(0))

function DriftChart({ points }: { points: FlowPoint[] }) {
  const isFull = usePanelFullscreen()
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const series = useRef<{ call: ISeriesApi<'Line'>; put: ISeriesApi<'Line'>; spot: ISeriesApi<'Line'>; vol: ISeriesApi<'Baseline'> } | null>(null)

  // layout effect: teardown must run before React detaches the node (see VixChart)
  useLayoutEffect(() => {
    if (!ref.current) return
    const chart = createChart(ref.current, {
      layout: { background: { color: '#0a0a0a' }, textColor: '#7a7a7a', fontFamily: "'IBM Plex Mono', ui-monospace, monospace", fontSize: 10, attributionLogo: false },
      grid: { vertLines: { color: '#141414' }, horzLines: { color: '#1a1a1a' } },
      leftPriceScale: { visible: true, borderColor: '#242424', scaleMargins: { top: 0.05, bottom: 0.3 } },
      rightPriceScale: { visible: true, borderColor: '#242424', scaleMargins: { top: 0.05, bottom: 0.3 } },
      localization: { timeFormatter: (t: Time) => fmtLocalFull(Number(t)) },
      timeScale: {
        borderColor: '#242424',
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (t: Time, type: TickMarkType) => (type <= TickMarkType.DayOfMonth ? '' : fmtLocalTime(Number(t))),
      },
      crosshair: {
        vertLine: { color: '#7a7a7a', width: 1, style: LineStyle.Solid, labelBackgroundColor: '#3a3a3a' },
        horzLine: { color: '#7a7a7a', width: 1, style: LineStyle.Dashed, labelBackgroundColor: '#3a3a3a' },
      },
      autoSize: true,
    })
    const prem = { priceScaleId: 'left', lineWidth: 2 as const, priceLineVisible: false, priceFormat: { type: 'custom' as const, formatter: fmtPrem, minMove: 1 } }
    const call = chart.addLineSeries({ ...prem, color: GREEN, title: 'Calls' })
    const put = chart.addLineSeries({ ...prem, color: RED, title: 'Puts' })
    call.createPriceLine({ price: 0, color: '#3a5a9a', lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: false, title: '' })
    const spot = chart.addLineSeries({ priceScaleId: 'right', color: BLUE, lineWidth: 2, priceLineVisible: false, title: 'QQQ' })
    const vol = chart.addBaselineSeries({
      priceScaleId: 'vol',
      baseValue: { type: 'price', price: 0 },
      topLineColor: GREEN,
      topFillColor1: '#39d35366',
      topFillColor2: '#39d35322',
      bottomLineColor: RED,
      bottomFillColor1: '#ff4d4d22',
      bottomFillColor2: '#ff4d4d66',
      lineWidth: 1,
      priceLineVisible: false,
      priceFormat: { type: 'custom', formatter: fmtVol, minMove: 1 },
    })
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.76, bottom: 0.02 }, visible: false })
    chartRef.current = chart
    series.current = { call, put, spot, vol }
    return () => chart.remove()
  }, [])

  useEffect(() => {
    const s = series.current
    if (!s || !points.length) return
    const at = (p: FlowPoint) => p.t as UTCTimestamp
    s.call.setData(points.map((p) => ({ time: at(p), value: p.call })))
    s.put.setData(points.map((p) => ({ time: at(p), value: p.put })))
    s.spot.setData(points.map((p) => ({ time: at(p), value: p.spot })))
    s.vol.setData(points.map((p) => ({ time: at(p), value: p.netVol })))
    chartRef.current?.timeScale().fitContent()
  }, [points])

  return <div ref={ref} className="w-full" style={{ height: isFull ? '70vh' : 340 }} />
}

function DriftDay({ file }: { file: string }) {
  const state = useJson<FlowFile>(file)
  if (state.status === 'loading') return <div className="text-term-muted text-[11px]">a carregar…</div>
  if (state.status === 'error') return <div className="text-term-muted text-[11px]">Sem dados de fluxo para hoje.</div>
  const f = state.data
  const last = f.points.at(-1)
  if (!last) return <div className="text-term-muted text-[11px]">Linha de base guardada; o primeiro ponto chega no próximo minuto.</div>
  const ageMin = Math.round((Date.now() - Date.parse(f.updated_utc)) / 60_000)
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] mb-1">
        <span style={{ color: GREEN }}>● Calls ({fmtPrem(last.call)})</span>
        <span style={{ color: RED }}>● Puts ({fmtPrem(last.put)})</span>
        <span style={{ color: BLUE }}>● {f.symbol} (${last.spot.toFixed(2)})</span>
        <span className="text-term-muted">volume líquido {fmtVol(last.netVol)} · expiração {f.expiry} · OTM</span>
        {ageMin > 10 && <span className="text-term-amber">atualizado há {ageMin} min</span>}
      </div>
      <DriftChart points={f.points} />
      <div className="mt-1 text-[10px] text-term-muted">
        Estimativa: o volume negociado entre fotografias (a cada minuto) é valorizado ao último preço e marcado como compra ou venda conforme esteja perto do ask ou do bid. Não é fita negócio a negócio. Em baixo: volume líquido (calls compradas − puts compradas).
      </div>
    </div>
  )
}

export function NetDrift({ symbol = 'qqq' }: { symbol?: string }) {
  const latest = useJson<{ file: string; day: string }>(`/data/flow/${symbol}_latest.json`)
  if (latest.status === 'loading') return <div className="text-term-muted text-[11px]">a carregar…</div>
  if (latest.status === 'error') return <div className="text-term-muted text-[11px]">O fluxo começa a ser gravado na próxima sessão (9:29 ET).</div>
  return <DriftDay file={latest.data.file} />
}
