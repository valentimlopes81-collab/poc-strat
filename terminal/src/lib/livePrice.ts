import type { ApiCandle, CandlesResp, NqCore, PlaysResp } from '../api'
import { nyNow } from './time'

/** Current futures price, which keeps updating when the options feed is only a saved copy. */
export interface Quote {
  price: number
  /** epoch seconds of the trade */
  time: number
  /** % change since the previous cash close (16:00 New York) */
  changePct: number | null
}

const RTH_OPEN = 9 * 60 + 30
const RTH_CLOSE = 16 * 60
const GLOBEX_OPEN = 18 * 60

/** Last price of the previous cash session (16:00 New York, or earlier on a half day). */
export function previousClose(candles: ApiCandle[]): number | null {
  const lastBar = candles.at(-1)
  if (!lastBar) return null
  const now = nyNow(lastBar.time * 1000)
  // after 18:00 the futures are already in the next day's session, so today's close is "previous"
  const nextSession = now.minutes >= GLOBEX_OPEN
  for (let i = candles.length - 1; i >= 0; i--) {
    const t = nyNow(candles[i].time * 1000)
    const earlier = t.date < now.date || (nextSession && t.date === now.date)
    if (earlier && t.minutes >= RTH_OPEN && t.minutes < RTH_CLOSE) return candles[i].close
  }
  return null
}

export function quoteFrom(resp: CandlesResp | null): Quote | null {
  const bar = resp?.candles.at(-1)
  if (!resp || !bar) return null
  const price = resp.last ?? bar.close
  const prev = previousClose(resp.candles)
  return { price, time: resp.last_time ?? bar.time, changePct: prev ? (price / prev - 1) * 100 : null }
}

const isNewer = (q: Quote | null, iso: string): q is Quote => q != null && q.time * 1000 > Date.parse(iso)

/** Puts the current price on an options reading; strikes and GEX stay as computed. */
export function coreAtPrice(core: NqCore | null, quote: Quote | null): NqCore | null {
  if (!core || !isNewer(quote, core.level.as_of_utc)) return core
  const { ratio } = core.meta
  const etf = ratio ? quote.price / ratio : core.level.price_qqq
  return {
    ...core,
    level: {
      ...core.level,
      price: quote.price,
      price_qqq: etf,
      price_ref: etf != null ? `${core.meta.etf ?? (core.level.asset === 'ES' ? 'SPY' : 'QQQ')} ${etf.toFixed(2)}` : core.level.price_ref,
      price_time_utc: new Date(quote.time * 1000).toISOString(),
      change_pct: quote.changePct,
    },
  }
}

/**
 * Same for the plays: distances and reach are redone from the current price.
 * The side of each play was chosen from the price at calculation time, so one
 * whose level has since been crossed is marked instead of silently kept.
 */
export function playsAtPrice(d: PlaysResp, quote: Quote | null): PlaysResp {
  if (!isNewer(quote, d.as_of_utc)) return d
  const { price } = quote
  const range = d.bias.expected_range_pts
  return {
    ...d,
    price,
    price_etf: d.ratio ? price / d.ratio : d.price_etf,
    price_time_utc: new Date(quote.time * 1000).toISOString(),
    bias: { ...d.bias, gap_pts: d.bias.pd_close != null ? price - d.bias.pd_close : null },
    plays: d.plays.map((p) => {
      const dist = p.entry - price
      return {
        ...p,
        dist_pts: dist,
        dist_atr: d.atr14 ? Math.abs(dist) / d.atr14 : null,
        reachable: range ? Math.abs(dist) <= range * 0.6 : true,
        crossed: dist !== 0 && p.dist_pts !== 0 && dist > 0 !== p.dist_pts > 0,
      }
    }),
  }
}

export type PlayWindow = PlaysResp['window'] | 'expired'

/** Where the 9:30-11:30 New York entry window stands now, for plays computed for `session`. */
export function playWindow(session: string, ny: { date: string; minutes: number }): PlayWindow {
  if (ny.date > session) return 'expired'
  if (ny.date < session || ny.minutes < 9 * 60 + 30) return 'pre'
  return ny.minutes < 11 * 60 + 30 ? 'open' : 'closed'
}
