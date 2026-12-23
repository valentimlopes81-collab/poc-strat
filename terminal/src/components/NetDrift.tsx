import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { DataZoomComponent, GridComponent, MarkLineComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { usePanelFullscreen } from '../lib/panelFullscreen'
import { fmtDayMonth, nyNow } from '../lib/time'
import { useJson } from '../lib/useJson'

echarts.use([LineChart, GridComponent, TooltipComponent, DataZoomComponent, MarkLineComponent, CanvasRenderer])

export type FlowPoint = { t: number; spot: number; call: number; put: number; netVol: number; callVol: number; putVol: number }
type FlowFile = { symbol: string; expiry: string; updated_utc: string; method: string; points: FlowPoint[] }

// cores e tipografia tiradas da referência
const BG = '#0b1730'
const TEXT = '#e8ecf4'
const GREEN = '#3dff3d'
const RED = '#ff2b2b'
const BLUE = '#2f6bff'
const ZERO = '#3557d6'
const FONT = "Inter, 'Helvetica Neue', Arial, sans-serif"

const money = (v: number, dec: number) => {
  const a = Math.abs(v)
  const s = v < 0 ? '-' : ''
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(dec)} M`
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(dec)} K`
  return `${s}$${a.toFixed(0)}`
}
const axisMoney = (v: number) => {
  const a = Math.abs(v)
  const s = v < 0 ? '-' : ''
  if (a >= 1e6) return `${s}$${+(a / 1e6).toFixed(2)} M`
  if (a >= 1e3) return `${s}$${+(a / 1e3).toFixed(0)} K`
  return `${s}$${a.toFixed(0)}`
}
const axisVol = (v: number) => (v === 0 ? '0' : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)} K` : String(v))

const etTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })
const etDate = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' })
const fmtExpiry = (iso: string) => etDate.format(new Date(`${iso}T17:00:00Z`))

function niceAbs(v: number) {
  const steps = [200e3, 400e3, 1e6, 2e6, 4e6, 1e7, 2e7, 4e7]
  return steps.find((s) => s >= v) ?? Math.ceil(v / 1e7) * 1e7
}

type TipItem = { seriesName: string; value: [number, number]; color: string }

function buildOption(points: FlowPoint[]): echarts.EChartsCoreOption {
  const ts = (p: FlowPoint) => p.t * 1000
  const lim = niceAbs(Math.max(1, ...points.map((p) => Math.max(Math.abs(p.call), Math.abs(p.put)))) * 1.05)
  const axisLabel = { color: TEXT, fontFamily: FONT, fontSize: 11, fontWeight: 600 as const }
  const axisName = { color: TEXT, fontFamily: FONT, fontSize: 11, fontWeight: 600 as const }
  const noLine = { show: false }
  const tick = 30 * 60_000
  // eixo de valores (não de tempo) para as marcas ficarem certas às :00 e :30, a começar nas 9:30 ET
  const first = points.length ? ts(points[0]) : 0
  const xMin = Math.floor(first / tick) * tick
  const xMax = points.length ? ts(points[points.length - 1]) : 0
  const zeroLine = { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: ZERO, width: 1.2, type: 'solid' }, data: [{ yAxis: 0 }] }
  return {
    backgroundColor: 'transparent',
    animation: false,
    textStyle: { fontFamily: FONT },
    grid: [
      { left: 80, right: 72, top: 8, bottom: 128 },
      { left: 80, right: 72, height: 56, bottom: 50 },
    ],
    xAxis: [
      { type: 'value', gridIndex: 0, min: xMin, max: xMax, interval: tick, axisLabel: { show: false }, axisLine: noLine, axisTick: noLine, splitLine: noLine },
      {
        type: 'value',
        gridIndex: 1,
        min: xMin,
        max: xMax,
        interval: tick,
        axisLine: noLine,
        axisTick: noLine,
        splitLine: noLine,
        axisLabel: { ...axisLabel, formatter: (v: number) => etTime.format(v), hideOverlap: true },
      },
    ],
    yAxis: [
      {
        type: 'value',
        gridIndex: 0,
        min: -lim,
        max: lim,
        interval: lim / 4,
        name: 'Premium ($)',
        nameLocation: 'middle',
        nameGap: 62,
        nameTextStyle: axisName,
        axisLabel: { ...axisLabel, formatter: axisMoney },
        axisLine: noLine,
        axisTick: noLine,
        splitLine: noLine,
      },
      {
        type: 'value',
        gridIndex: 0,
        scale: true,
        minInterval: 1,
        position: 'right',
        name: 'Underlying ($)',
        nameLocation: 'middle',
        nameGap: 52,
        nameRotate: -90,
        nameTextStyle: axisName,
        axisLabel: { ...axisLabel, formatter: (v: number) => `$${Math.round(v)}` },
        axisLine: noLine,
        axisTick: noLine,
        splitLine: noLine,
      },
      {
        type: 'value',
        gridIndex: 1,
        splitNumber: 2,
        name: 'Volume',
        nameLocation: 'middle',
        nameGap: 62,
        nameTextStyle: axisName,
        axisLabel: { ...axisLabel, formatter: axisVol },
        axisLine: noLine,
        axisTick: noLine,
        splitLine: noLine,
      },
    ],
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#101e3d',
      borderColor: '#2a3d6b',
      textStyle: { color: TEXT, fontFamily: FONT, fontSize: 11 },
      axisPointer: { type: 'line', lineStyle: { color: '#8a96b3', width: 1 } },
      formatter: (items: TipItem[]) => {
        if (!items.length) return ''
        const rows = items.map((i) => {
          const v = i.value[1]
          const txt = i.seriesName === 'QQQ' ? `$${v.toFixed(2)}` : i.seriesName === 'Volume' ? axisVol(Math.round(v)) : money(v, 2)
          return `<span style="color:${i.color}">●</span> ${i.seriesName}: <b>${txt}</b>`
        })
        return `${etTime.format(items[0].value[0])} ET<br/>${rows.join('<br/>')}`
      },
    },
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    dataZoom: [
      // the plain wheel and a finger drag scroll the page; Ctrl+wheel zooms
      { type: 'inside', xAxisIndex: [0, 1], zoomOnMouseWheel: 'ctrl', moveOnMouseMove: false, preventDefaultMouseMove: false },
      {
        type: 'slider',
        xAxisIndex: [0, 1],
        bottom: 6,
        height: 20,
        left: 52,
        right: 60,
        borderColor: 'transparent',
        backgroundColor: '#1a2233',
        fillerColor: 'rgba(47,107,255,0.18)',
        dataBackground: { lineStyle: { color: '#3f5fa8', width: 1 }, areaStyle: { color: 'rgba(47,107,255,0.35)' } },
        selectedDataBackground: { lineStyle: { color: BLUE, width: 1 }, areaStyle: { color: 'rgba(47,107,255,0.55)' } },
        handleIcon: 'path://M0,0 h6 v24 h-6 Z',
        handleSize: '120%',
        handleStyle: { color: '#ffffff', borderColor: '#ffffff' },
        moveHandleSize: 0,
        showDetail: false,
        brushSelect: false,
      },
    ],
    series: [
      {
        name: 'Calls',
        type: 'line',
        xAxisIndex: 0,
        yAxisIndex: 0,
        showSymbol: false,
        lineStyle: { color: GREEN, width: 1.6 },
        itemStyle: { color: GREEN },
        data: points.map((p) => [ts(p), p.call]),
        markLine: zeroLine,
        z: 3,
      },
      {
        name: 'Puts',
        type: 'line',
        xAxisIndex: 0,
        yAxisIndex: 0,
        showSymbol: false,
        lineStyle: { color: RED, width: 1.6 },
        itemStyle: { color: RED },
        data: points.map((p) => [ts(p), p.put]),
        z: 3,
      },
      {
        name: 'QQQ',
        type: 'line',
        xAxisIndex: 0,
        yAxisIndex: 1,
        showSymbol: false,
        lineStyle: { color: BLUE, width: 1.6 },
        itemStyle: { color: BLUE },
        data: points.map((p) => [ts(p), p.spot]),
        z: 4,
      },
      {
        name: 'Volume',
        type: 'line',
        xAxisIndex: 1,
        yAxisIndex: 2,
        showSymbol: false,
        lineStyle: { color: RED, width: 1.4 },
        itemStyle: { color: RED },
        areaStyle: { color: 'rgba(150,12,12,0.85)', origin: 0 },
        data: points.map((p) => [ts(p), p.netVol]),
        markLine: zeroLine,
      },
    ],
  }
}

function DriftChart({ points }: { points: FlowPoint[] }) {
  const isFull = usePanelFullscreen()
  const ref = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)
  const option = useMemo(() => buildOption(points), [points])

  useEffect(() => {
    if (!ref.current) return
    const c = echarts.init(ref.current, undefined, { renderer: 'canvas' })
    chart.current = c
    const ro = new ResizeObserver(() => c.resize())
    ro.observe(ref.current)
    return () => {
      ro.disconnect()
      c.dispose()
      chart.current = null
    }
  }, [])

  useEffect(() => {
    // series replaced, zoom kept: new points don't reset what the viewer selected
    chart.current?.setOption(option, { replaceMerge: ['series'] })
  }, [option])

  return <div ref={ref} className="w-full" style={{ height: isFull ? '72vh' : 420 }} />
}

const PILL = {
  dark: 'bg-[#1b2740] text-[#e8ecf4] border-[#2a3a5c]',
  green: 'bg-[#1f8f3a] text-white border-[#27a847]',
  blue: 'bg-[#13265a] text-[#cfe0ff] border-[#2f6bff]',
}
const Pill = ({ children, tone }: { children: ReactNode; tone: keyof typeof PILL }) => (
  <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-[12px] font-semibold ${PILL[tone]}`}>{children}</span>
)

function DatePill({ day, days, onDay }: { day: string; days: string[]; onDay: (d: string) => void }) {
  return (
    <label className="relative cursor-pointer">
      <Pill tone="green">📅 {fmtExpiry(day)}</Pill>
      <select
        aria-label="Sessão a mostrar"
        value={day}
        onChange={(e) => onDay(e.target.value)}
        className="absolute inset-0 w-full opacity-0 cursor-pointer peer"
      >
        {[...days].reverse().map((d) => (
          <option key={d} value={d}>
            {fmtExpiry(d)}
          </option>
        ))}
      </select>
      <span className="absolute inset-0 rounded-full pointer-events-none peer-focus-visible:ring-2 ring-white" />
    </label>
  )
}

function DriftView({ file, datePill }: { file: FlowFile; datePill: ReactNode }) {
  const last = file.points.at(-1)
  return (
    <div className="rounded-md" style={{ background: `linear-gradient(180deg, #0e1d3c 0%, ${BG} 55%, #08122a 100%)`, fontFamily: FONT, color: TEXT }}>
      <div className="flex flex-wrap items-center gap-2 px-3 pt-2.5">
        <Pill tone="dark">{file.symbol} ▾</Pill>
        {datePill}
        <Pill tone="blue">🔒 OTM</Pill>
      </div>
      <div className="pt-1 text-center text-[14px] font-bold">Net Drift (Premium) - {file.symbol}</div>
      {last ? (
        <>
          <div className="flex flex-wrap justify-center gap-x-4 pb-1 text-[12px] font-semibold">
            <span>
              <span style={{ color: GREEN }}>●</span> Calls ({money(last.call, 2)})
            </span>
            <span>
              <span style={{ color: RED }}>●</span> Puts ({money(last.put, 2)})
            </span>
            <span>
              <span style={{ color: BLUE }}>●</span> {file.symbol} (${last.spot.toFixed(2)})
            </span>
          </div>
          <DriftChart points={file.points} />
        </>
      ) : (
        <div className="py-16 text-center text-[12px] opacity-70">Linha de base guardada; o primeiro ponto chega no próximo minuto.</div>
      )}
    </div>
  )
}

function DriftDay({ path, datePill }: { path: string; datePill: ReactNode }) {
  const state = useJson<FlowFile>(path)
  if (state.status === 'loading') return <div className="text-term-muted text-[11px]">a carregar…</div>
  if (state.status === 'error') return <div className="text-term-muted text-[11px]">Sem dados de fluxo para hoje.</div>
  return <DriftView file={state.data} datePill={datePill} />
}

export default function NetDrift({ symbol = 'qqq' }: { symbol?: string }) {
  const latest = useJson<{ file: string; day: string; days?: string[] }>(`/data/flow/${symbol}_latest.json`)
  const [picked, setPicked] = useState<string | null>(null)
  if (latest.status === 'loading') return <div className="text-term-muted text-[11px]">a carregar…</div>
  if (latest.status === 'error') return <div className="text-term-muted text-[11px]">O fluxo começa a ser gravado na próxima sessão (9:29 ET).</div>
  const { day: last, days = [last] } = latest.data
  const day = picked && days.includes(picked) ? picked : last
  return (
    <>
      {day !== nyNow(Date.now()).date && (
        <div className="mb-1.5 text-[11px] text-term-amber">
          Sessão de {fmtDayMonth(day)}.{day === last && ' A de hoje aparece aqui pouco depois da abertura (9:30 ET).'}
        </div>
      )}
      <DriftDay path={`/data/flow/${symbol}_${day}.json`} datePill={<DatePill day={day} days={days} onDay={setPicked} />} />
    </>
  )
}
