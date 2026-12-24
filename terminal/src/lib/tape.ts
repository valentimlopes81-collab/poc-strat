// Order flow from public perpetual-futures feeds (no key, no cost). They track the
// Nasdaq-100 but are NOT the CME book: they show who is aggressing in a smaller market.
import { nyNow } from './time'

export interface TapeTrade {
  /** unique per feed, to drop the trades replayed on reconnection */
  id: string
  /** epoch ms */
  time: number
  /** signed notional in $: + the buyer was the aggressor, − the seller */
  usd: number
}

export interface MinuteBar {
  /** epoch ms of the minute start */
  t: number
  open: number
  high: number
  low: number
  close: number
}

export interface Flow {
  buy: number
  sell: number
}

export type FlowByMinute = Record<number, Flow>
/** key = price bucket as text, in QQQ */
export type FlowByPrice = Record<string, Flow>

export const MINUTE = 60_000
export const minuteOf = (ms: number) => Math.floor(ms / MINUTE) * MINUTE

const add = (f: Flow | undefined, usd: number): Flow => ({ buy: (f?.buy ?? 0) + Math.max(usd, 0), sell: (f?.sell ?? 0) + Math.max(-usd, 0) })

export function addToMinutes(map: FlowByMinute, trades: TapeTrade[]): FlowByMinute {
  const out = { ...map }
  for (const t of trades) out[minuteOf(t.time)] = add(out[minuteOf(t.time)], t.usd)
  return out
}

export function addToPrices(map: FlowByPrice, bucket: string, usd: number): FlowByPrice {
  return { ...map, [bucket]: add(map[bucket], usd) }
}

/** Hyperliquid: `side` is the aggressor, B = buy, A = sell; size in index units. */
export function parseHyperliquid(msg: unknown): Array<TapeTrade & { px: number }> {
  const m = msg as { channel?: string; data?: Array<{ side: string; px: string; sz: string; time: number; tid: number }> }
  if (m?.channel !== 'trades' || !Array.isArray(m.data)) return []
  return m.data.map((d) => ({ id: `h${d.tid}`, time: d.time, px: +d.px, usd: (d.side === 'B' ? 1 : -1) * +d.px * +d.sz })).filter((t) => Number.isFinite(t.usd))
}

/** OKX REST list, newest first: `side` is the taker's; one contract = 1 QQQ. */
export function parseOkx(body: unknown): TapeTrade[] {
  const m = body as { data?: Array<{ side: string; px: string; sz: string; ts: string; tradeId: string }> }
  if (!Array.isArray(m?.data)) return []
  return m.data.map((d) => ({ id: `o${d.tradeId}`, time: +d.ts, usd: (d.side === 'buy' ? 1 : -1) * +d.px * +d.sz })).filter((t) => Number.isFinite(t.usd))
}

/** Minutes recorded by the GitHub loop (scripts/tape.mjs) fill in what this page did not hear in full. */
export function withRecorded(live: FlowByMinute, covered: Record<number, boolean>, recorded: Record<string, [number, number]>) {
  const minutes = { ...live }
  const full = { ...covered }
  for (const [t, [buy, sell]] of Object.entries(recorded)) {
    if (full[+t]) continue
    minutes[+t] = { buy, sell }
    full[+t] = true
  }
  return { minutes, covered: full }
}

const CALIBRATION_MIN = 20

/**
 * Factor from the perpetual's price to QQQ: median, over the latest minutes both have, of
 * real QQQ close / perpetual close. The premium moves slowly, so this stays good for the
 * minutes the real feed is behind.
 */
export function qqqFactor(bars: MinuteBar[], qqq: Array<{ time: number; close: number }>): number | null {
  const perp = new Map(bars.map((b) => [b.t, b.close]))
  const ratios = qqq
    // the last row is still forming, or stamped with a trade inside its minute
    .slice(0, -1)
    .flatMap((c) => {
      const p = perp.get(c.time * 1000)
      return p && c.close ? [c.close / p] : []
    })
    .slice(-CALIBRATION_MIN)
    .sort((a, b) => a - b)
  return ratios.length ? ratios[ratios.length >> 1] : null
}

export type LevelState =
  | { kind: 'espera' }
  | { kind: 'anulado' }
  | { kind: 'teste'; side: 'long' | 'short'; at: number }
  | { kind: 'quebrou'; side: 'long' | 'short'; at: number }
  | { kind: 'expirou'; side: 'long' | 'short'; at: number }
  | { kind: 'rejeitou'; side: 'long' | 'short'; at: number; flow: 'a favor' | 'contra' | 'sem dados'; share: number | null }

const WINDOW_MIN = 120
const FIRST_CANDLE_MIN = 5
const CONFIRM_MIN = 10

/** Finished 1-minute bars of today's session, from 9:30 New York, oldest first. */
export function sessionBars(bars: MinuteBar[], now: number): MinuteBar[] {
  const open = minuteOf(now) - (nyNow(now).minutes - (9 * 60 + 30)) * MINUTE
  return bars.filter((b) => b.t >= open && b.t + MINUTE <= now)
}

/**
 * Same rule as backtest/edge/confirmacao.py. First touch of the level between 9:35 and
 * 11:30 ET (a first 5-minute candle that reaches it cancels it), then within 10 minutes a
 * 1-minute close back >= 0.1k on the side it came from, never having gone > k through.
 * Flow = aggressive buys - sells from the touch to that close; `covered` lists the minutes
 * heard in full, and without all of them there is no verdict on the flow.
 * `day` comes from sessionBars, with prices in QQQ.
 */
export function levelState(level: number, k: number, day: MinuteBar[], flow: FlowByMinute, covered: Record<number, boolean>): LevelState {
  if (!day.length) return { kind: 'espera' }
  const min = (b: MinuteBar) => (b.t - day[0].t) / MINUTE
  const open = day[0].open
  if (Math.abs(level - open) < 0.25 * k || day.some((b) => min(b) < FIRST_CANDLE_MIN && b.low <= level && b.high >= level)) return { kind: 'anulado' }
  const above = level > open
  const side = above ? 'short' : 'long'
  const dir = above ? -1 : 1
  const i = day.findIndex((b) => min(b) >= FIRST_CANDLE_MIN && min(b) < WINDOW_MIN && (above ? b.high >= level : b.low <= level))
  if (i < 0) return { kind: 'espera' }
  const at = day[i].t
  for (let j = i; j < Math.min(i + CONFIRM_MIN + 1, day.length); j++) {
    const b = day[j]
    if ((above ? b.high - level : level - b.low) > k) return { kind: 'quebrou', side, at }
    if (dir * (b.close - level) < 0.1 * k) continue
    const span = day.slice(i, j + 1).map((x) => x.t)
    const buy = span.reduce((n, t) => n + (flow[t]?.buy ?? 0), 0)
    const sell = span.reduce((n, t) => n + (flow[t]?.sell ?? 0), 0)
    if (!span.every((t) => covered[t]) || buy + sell === 0) return { kind: 'rejeitou', side, at: b.t, flow: 'sem dados', share: null }
    const share = (dir * (buy - sell)) / (buy + sell)
    return { kind: 'rejeitou', side, at: b.t, flow: share > 0 ? 'a favor' : 'contra', share }
  }
  return day.length - i > CONFIRM_MIN ? { kind: 'expirou', side, at } : { kind: 'teste', side, at }
}
