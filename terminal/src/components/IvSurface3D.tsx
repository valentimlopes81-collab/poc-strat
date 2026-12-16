import { useMemo, useRef, useState } from 'react'
import { usePanelFullscreen } from '../lib/panelFullscreen'
import { useWidth } from '../lib/useWidth'
import type { IvSurfaceData } from '../types'

/**
 * Superficie de volatilidade implicita em 3D, no estilo "Options Depth":
 * superficie preenchida (colormap plasma), caixa com paredes/grelha,
 * eixos Strike / Days to Expiration / Implied Volatility (%).
 * SVG puro com painter's algorithm; arrastar roda, duplo clique repoe.
 */

const NX = 40 // colunas de strike na grelha regular
const NY = 24 // linhas de DTE na grelha regular
const STRIKE_BAND = 0.02 // +-2% do spot (onde ha dados do 0DTE)
const DEFAULT_AZ = (152 * Math.PI) / 180
const DEFAULT_EL = (22 * Math.PI) / 180
const Z_HEIGHT = 1.25 // altura da caixa (x e y vao de -1 a 1)
const CAM_DIST = 6

const PLASMA = ['#0d0887', '#5c01a6', '#9c179e', '#cc4778', '#ed7953', '#fdb42f', '#f0f921']

function plasma(t: number) {
  const c = Math.min(1, Math.max(0, t)) * (PLASMA.length - 1)
  const i = Math.min(PLASMA.length - 2, Math.floor(c))
  const f = c - i
  const a = parseInt(PLASMA[i].slice(1), 16)
  const b = parseInt(PLASMA[i + 1].slice(1), 16)
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - f) + ((b >> s) & 255) * f)
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`
}

function niceStep(range: number, target: number) {
  const raw = range / Math.max(1, target)
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const m = raw / p
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p
}

function ticks(min: number, max: number, target: number) {
  const step = niceStep(max - min, target)
  const out: number[] = []
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + 1e-9; v += step) out.push(Number(v.toFixed(6)))
  return out
}

function median3(a: number, b: number, c: number) {
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c))
}

/** interpola linearmente y(x) em xs (ordenado), extrapolacao plana nas pontas */
function interp(px: number[], py: number[], x: number) {
  if (x <= px[0]) return py[0]
  const n = px.length - 1
  if (x >= px[n]) return py[n]
  let lo = 0
  let hi = n
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (px[mid] <= x) lo = mid
    else hi = mid
  }
  const t = (x - px[lo]) / (px[hi] - px[lo] || 1)
  return py[lo] + (py[hi] - py[lo]) * t
}

interface Surface {
  sMin: number
  sMax: number
  dMin: number
  dMax: number
  zMin: number
  zMax: number
  ivLo: number
  ivHi: number
  strikes: number[] // NX valores (unidades ETF)
  dtes: number[] // NY valores
  iv: number[][] // [NY][NX]
}

function buildSurface(data: IvSurfaceData): Surface | null {
  const lo = data.spot * (1 - STRIKE_BAND)
  const hi = data.spot * (1 + STRIKE_BAND)
  // curva por expiracao: pontos ordenados por strike, despicados (mediana de 3)
  const curves: { dte: number; xs: number[]; ys: number[] }[] = []
  for (const e of data.expiries) {
    const pts = data.rows
      .filter((r) => r.expiry === e.expiry && Number.isFinite(r.iv) && r.iv > 0)
      .sort((a, b) => a.strike - b.strike)
    if (pts.length < 4) continue
    const xs = pts.map((p) => p.strike)
    const raw = pts.map((p) => p.iv)
    const ys = raw.map((v, i) => (i === 0 || i === raw.length - 1 ? v : median3(raw[i - 1], v, raw[i + 1])))
    curves.push({ dte: Math.max(0, e.dte), xs, ys })
  }
  if (curves.length < 2) return null
  curves.sort((a, b) => a.dte - b.dte)

  // gama de strikes comum: +-3% limitado ao que os dados cobrem
  const sMin = Math.max(lo, Math.min(...curves.map((c) => c.xs[0])))
  const sMax = Math.min(hi, Math.max(...curves.map((c) => c.xs[c.xs.length - 1])))
  if (!(sMax > sMin)) return null
  const strikes = Array.from({ length: NX }, (_, i) => sMin + ((sMax - sMin) * i) / (NX - 1))

  // cada expiracao numa grelha regular de strikes + suavizacao leve
  const rowsAt = curves.map((c) => {
    const v = strikes.map((s) => interp(c.xs, c.ys, s))
    return v.map((x, i) => (i === 0 || i === v.length - 1 ? x : (v[i - 1] + 2 * x + v[i + 1]) / 4))
  })

  const dMin = curves[0].dte
  const dMax = curves[curves.length - 1].dte
  const dtes = Array.from({ length: NY }, (_, j) => dMin + ((dMax - dMin) * j) / (NY - 1))
  const cd = curves.map((c) => c.dte)
  const iv = dtes.map((d) => strikes.map((_, i) => interp(cd, rowsAt.map((r) => r[i]), d)))

  let ivLo = Infinity
  let ivHi = -Infinity
  for (const row of iv)
    for (const v of row) {
      if (v < ivLo) ivLo = v
      if (v > ivHi) ivHi = v
    }
  const zMin = Math.max(0, Math.floor(ivLo / 5) * 5)
  const zMax = Math.max(zMin + 5, Math.ceil(ivHi / 5) * 5)
  return { sMin, sMax, dMin, dMax, zMin, zMax, ivLo, ivHi, strikes, dtes, iv }
}

type Vec3 = [number, number, number]

export function IvSurface3D({ data, ratio }: { data: IvSurfaceData; ratio?: number | null }) {
  const isFull = usePanelFullscreen()
  const [setNode, width] = useWidth<HTMLDivElement>(700)
  const [view, setView] = useState({ az: DEFAULT_AZ, el: DEFAULT_EL })
  const [hover, setHover] = useState<{ x: number; y: number; strike: number; dte: number; iv: number } | null>(null)
  const drag = useRef<{ x: number; y: number; az: number; el: number } | null>(null)

  const surf = useMemo(() => buildSurface(data), [data])
  const mult = ratio && ratio > 0 ? ratio : 1
  const height = isFull ? Math.max(420, Math.round((typeof window !== 'undefined' ? window.innerHeight : 800) * 0.72)) : 560

  // caixa mais larga em paineis largos (strike ocupa a largura)
  const xHalf = Math.min(2, Math.max(1, (width / height) * 0.75))
  // escala fixa: calculada na vista por defeito para nao "saltar" ao rodar
  const fit = useMemo(() => {
    const ca = Math.cos(DEFAULT_AZ)
    const sa = Math.sin(DEFAULT_AZ)
    const ce = Math.cos(DEFAULT_EL)
    const se = Math.sin(DEFAULT_EL)
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        for (const z of [0, Z_HEIGHT]) {
          const xr = x * xHalf * ca - y * sa
          const yr = x * xHalf * sa + y * ca
          const zz = z - Z_HEIGHT / 2
          const f = CAM_DIST / (CAM_DIST + yr * ce - zz * se)
          const sx = xr * f
          const sy = -(zz * ce + yr * se) * f
          minX = Math.min(minX, sx)
          maxX = Math.max(maxX, sx)
          minY = Math.min(minY, sy)
          maxY = Math.max(maxY, sy)
        }
    const padX = 90
    const padTop = 24
    const padBottom = 70
    const scale = Math.min((width - padX * 2) / (maxX - minX), (height - padTop - padBottom) / (maxY - minY))
    const cx = width / 2 - ((minX + maxX) / 2) * scale
    const cy = padTop + (height - padTop - padBottom) / 2 - ((minY + maxY) / 2) * scale
    return { scale, cx, cy }
  }, [width, height, xHalf])

  if (!surf) return <div className="text-[10px] text-term-muted py-6 text-center">sem dados suficientes para a superfície</div>

  const { sMin, sMax, dMin, dMax, zMin, zMax } = surf
  // coordenadas normalizadas: x strike (-1..1), y DTE (-1 = front .. 1), z IV (0..Z_HEIGHT)
  const nx = (s: number) => -1 + (2 * (s - sMin)) / (sMax - sMin || 1)
  const ny = (d: number) => -1 + (2 * (d - dMin)) / (dMax - dMin || 1)
  const nz = (v: number) => (Z_HEIGHT * (v - zMin)) / (zMax - zMin || 1)

  const cosA = Math.cos(view.az)
  const sinA = Math.sin(view.az)
  const cosE = Math.cos(view.el)
  const sinE = Math.sin(view.el)
  const zc = Z_HEIGHT / 2
  // depth > 0 = mais longe da camara
  const rot = (p: Vec3) => {
    const px = p[0] * xHalf
    const xr = px * cosA - p[1] * sinA
    const yr = px * sinA + p[1] * cosA
    const z = p[2] - zc
    return { sx: xr, sy: -(z * cosE + yr * sinE), depth: yr * cosE - z * sinE }
  }

  const project = (p: Vec3) => {
    const r = rot(p)
    const f = CAM_DIST / (CAM_DIST + r.depth)
    return { x: fit.cx + r.sx * f * fit.scale, y: fit.cy + r.sy * f * fit.scale, depth: r.depth }
  }

  // paredes do fundo: as que ficam mais longe da camara
  const backX = rot([1, 0, zc]).depth > rot([-1, 0, zc]).depth ? 1 : -1
  const backY = rot([0, 1, zc]).depth > rot([0, -1, zc]).depth ? 1 : -1
  const frontX = -backX
  const frontY = -backY

  const strikeTicks = ticks(sMin * mult, sMax * mult, 5).filter((v) => v / mult >= sMin && v / mult <= sMax)
  const dteTicks = ticks(dMin, dMax, 5).filter((v) => v >= dMin && v <= dMax)
  const ivTicks = ticks(zMin, zMax, 5)

  const pt = (p: Vec3) => {
    const q = project(p)
    return `${q.x.toFixed(1)},${q.y.toFixed(1)}`
  }
  const poly = (ps: Vec3[]) => ps.map(pt).join(' ')
  const line = (a: Vec3, b: Vec3) => {
    const p = project(a)
    const q = project(b)
    return `M${p.x.toFixed(1)},${p.y.toFixed(1)}L${q.x.toFixed(1)},${q.y.toFixed(1)}`
  }

  // grelha das paredes/chao
  const gridPaths: string[] = []
  for (const v of strikeTicks) {
    const x = nx(v / mult)
    gridPaths.push(line([x, -1, 0], [x, 1, 0]))
    gridPaths.push(line([x, backY, 0], [x, backY, Z_HEIGHT]))
  }
  for (const d of dteTicks) {
    const y = ny(d)
    gridPaths.push(line([-1, y, 0], [1, y, 0]))
    gridPaths.push(line([backX, y, 0], [backX, y, Z_HEIGHT]))
  }
  for (const v of ivTicks) {
    const z = nz(v)
    gridPaths.push(line([backX, -1, z], [backX, 1, z]))
    gridPaths.push(line([-1, backY, z], [1, backY, z]))
  }

  // quads da superficie, ordenados do mais longe para o mais perto
  const quads: { pts: string; depth: number; color: string; i: number; j: number }[] = []
  const P = surf.iv.map((row, j) => row.map((v, i) => project([nx(surf.strikes[i]), ny(surf.dtes[j]), nz(v)])))
  const span = surf.ivHi - surf.ivLo || 1
  for (let j = 0; j < NY - 1; j++) {
    for (let i = 0; i < NX - 1; i++) {
      const a = P[j][i]
      const b = P[j][i + 1]
      const c = P[j + 1][i + 1]
      const d = P[j + 1][i]
      const avgIv = (surf.iv[j][i] + surf.iv[j][i + 1] + surf.iv[j + 1][i + 1] + surf.iv[j + 1][i]) / 4
      quads.push({
        pts: `${a.x.toFixed(1)},${a.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)} ${c.x.toFixed(1)},${c.y.toFixed(1)} ${d.x.toFixed(1)},${d.y.toFixed(1)}`,
        depth: (a.depth + b.depth + c.depth + d.depth) / 4,
        color: plasma((avgIv - surf.ivLo) / span),
        i,
        j,
      })
    }
  }
  quads.sort((p, q) => q.depth - p.depth)

  // posicao dos rotulos: arestas da frente do chao e aresta vertical lateral
  const off = 0.14
  const strikeLabelY = frontY + frontY * off
  const dteLabelX = frontX + frontX * off
  const label = (p: Vec3) => project(p)
  const titleStrike = label([0, frontY * 1.42, 0])
  const titleDte = label([frontX * 1.42, 0, 0])
  // eixo IV na aresta vertical (backX, frontY) -- a lateral visivel
  const ivEdge: [number, number] = [backX, frontY]
  const ivSide = project([ivEdge[0], ivEdge[1], 0]).x < fit.cx ? -1 : 1
  const titleIv = label([ivEdge[0] + (ivEdge[0] * off * 2.2), ivEdge[1] + ivEdge[1] * off * 2.2, Z_HEIGHT / 2])

  const fmtStrike = (v: number) => (mult === 1 ? v.toFixed(0) : Math.round(v).toLocaleString('en-US'))

  const onDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, az: view.az, el: view.el }
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    setHover(null)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const az = d.az - (e.clientX - d.x) * 0.008
    const el = Math.min(Math.PI / 2 - 0.05, Math.max(0.02, d.el + (e.clientY - d.y) * 0.006))
    setView({ az, el })
  }
  const onUp = () => {
    drag.current = null
  }

  const gradId = 'ivs-plasma'

  return (
    <div ref={setNode} className="relative select-none" style={{ touchAction: 'none' }}>
      <svg
        width={width}
        height={height}
        className="block cursor-grab active:cursor-grabbing"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => {
          onUp()
          setHover(null)
        }}
        onDoubleClick={() => setView({ az: DEFAULT_AZ, el: DEFAULT_EL })}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="1" x2="0" y2="0">
            {PLASMA.map((c, i) => (
              <stop key={c} offset={i / (PLASMA.length - 1)} stopColor={c} />
            ))}
          </linearGradient>
        </defs>

        {/* chao e paredes do fundo */}
        <polygon points={poly([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]])} fill="rgba(255,255,255,0.025)" stroke="#3a3a3a" />
        <polygon
          points={poly([[backX, -1, 0], [backX, 1, 0], [backX, 1, Z_HEIGHT], [backX, -1, Z_HEIGHT]])}
          fill="rgba(255,255,255,0.035)"
          stroke="#3a3a3a"
        />
        <polygon
          points={poly([[-1, backY, 0], [1, backY, 0], [1, backY, Z_HEIGHT], [-1, backY, Z_HEIGHT]])}
          fill="rgba(255,255,255,0.045)"
          stroke="#3a3a3a"
        />
        <path d={gridPaths.join('')} stroke="#4a4a4a" strokeWidth={0.6} fill="none" opacity={0.7} />

        {/* superficie */}
        <g>
          {quads.map((q) => (
            <polygon
              key={`${q.j}-${q.i}`}
              points={q.pts}
              fill={q.color}
              stroke="rgba(255,255,255,0.16)"
              strokeWidth={0.35}
              strokeLinejoin="round"
              onMouseEnter={(e) => {
                if (drag.current) return
                const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect()
                const iv = (surf.iv[q.j][q.i] + surf.iv[q.j][q.i + 1] + surf.iv[q.j + 1][q.i] + surf.iv[q.j + 1][q.i + 1]) / 4
                setHover({
                  x: e.clientX - box.left,
                  y: e.clientY - box.top,
                  strike: ((surf.strikes[q.i] + surf.strikes[q.i + 1]) / 2) * mult,
                  dte: (surf.dtes[q.j] + surf.dtes[q.j + 1]) / 2,
                  iv,
                })
              }}
            />
          ))}
        </g>

        {/* rotulos de strike (aresta da frente) */}
        {strikeTicks.map((v) => {
          const p = label([nx(v / mult), strikeLabelY, 0])
          return (
            <text key={`s${v}`} x={p.x} y={p.y} fontSize={10} fill="#9a9a9a" textAnchor="middle" dominantBaseline="middle">
              {fmtStrike(v)}
            </text>
          )
        })}
        {/* rotulos de DTE (aresta lateral do chao) */}
        {dteTicks.map((d) => {
          const p = label([dteLabelX, ny(d), 0])
          return (
            <text key={`d${d}`} x={p.x} y={p.y} fontSize={10} fill="#9a9a9a" textAnchor="middle" dominantBaseline="middle">
              {d}
            </text>
          )
        })}
        {/* rotulos de IV (aresta vertical) */}
        {ivTicks.map((v) => {
          const p = label([ivEdge[0] + ivEdge[0] * off * 0.6, ivEdge[1] + ivEdge[1] * off * 0.6, nz(v)])
          return (
            <text key={`z${v}`} x={p.x + ivSide * 4} y={p.y} fontSize={10} fill="#9a9a9a" textAnchor={ivSide < 0 ? 'end' : 'start'} dominantBaseline="middle">
              {v}
            </text>
          )
        })}

        <text x={titleStrike.x} y={titleStrike.y} fontSize={12} fill="#cfcfcf" textAnchor="middle" dominantBaseline="middle">
          Strike
        </text>
        <text x={titleDte.x} y={titleDte.y} fontSize={12} fill="#cfcfcf" textAnchor="middle" dominantBaseline="middle">
          Days to Expiration
        </text>
        <text
          x={titleIv.x + ivSide * 18}
          y={titleIv.y}
          fontSize={12}
          fill="#cfcfcf"
          textAnchor="middle"
          dominantBaseline="middle"
          transform={`rotate(-90 ${titleIv.x + ivSide * 18} ${titleIv.y})`}
        >
          Implied Volatility (%)
        </text>

        {/* barra de cor */}
        <g transform={`translate(${width - 34}, ${Math.round(height * 0.18)})`}>
          <rect width={10} height={Math.round(height * 0.5)} fill={`url(#${gradId})`} rx={2} />
          <text x={-4} y={0} fontSize={9} fill="#9a9a9a" textAnchor="end" dominantBaseline="hanging">
            {surf.ivHi.toFixed(0)}%
          </text>
          <text x={-4} y={Math.round(height * 0.5)} fontSize={9} fill="#9a9a9a" textAnchor="end" dominantBaseline="auto">
            {surf.ivLo.toFixed(0)}%
          </text>
        </g>
      </svg>

      {hover && (
        <div
          className="pointer-events-none absolute z-10 rounded border border-term-border bg-term-panel/95 px-2 py-1 text-[10px] leading-tight text-term-text"
          style={{ left: Math.min(hover.x + 12, width - 130), top: Math.max(0, hover.y - 44) }}
        >
          <div>Strike {fmtStrike(hover.strike)}</div>
          <div>DTE {hover.dte.toFixed(1)}</div>
          <div className="text-term-accent">IV {hover.iv.toFixed(1)}%</div>
        </div>
      )}

      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[9px] text-term-muted">
        <span>spot {fmtStrike(data.spot * mult)}</span>
        <span>
          IV {surf.ivLo.toFixed(1)}% – {surf.ivHi.toFixed(1)}%
        </span>
        <span className="ml-auto">arrastar para rodar · duplo clique repõe · lado OTM, interpolado</span>
      </div>
    </div>
  )
}
