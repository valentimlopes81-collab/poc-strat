// Fallback chain source for when Cboe refuses the request (its CDN started
// returning 403 to Vercel's and GitHub's IPs in Dec 2026). Nasdaq's public
// option-chain API gives bid/ask, volume and OI per contract but no IV or
// greeks, so IV is backed out of the out-of-the-money mid with Black-Scholes
// and shared with the in-the-money contract of the same strike.

import { RATE, delta, price } from './bs.js'
import { getJson } from './http.js'
import { YEAR_MS, daysBetween, expiryCloseUtcMs, nyDateStr, nyWallToUtcMs } from './time.js'

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
  accept: 'application/json, text/plain, */*',
  origin: 'https://www.nasdaq.com',
  referer: 'https://www.nasdaq.com/',
}
const WINDOW_DAYS = 50
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

export async function fetchNasdaqChain(symbol, nowMs = Date.now(), windowDays = WINDOW_DAYS) {
  const from = nyDateStr(nowMs)
  const to = nyDateStr(nowMs + windowDays * 86_400_000)
  const url = `https://api.nasdaq.com/api/quote/${symbol}/option-chain?assetclass=etf&limit=6000&money=all&fromdate=${from}&todate=${to}`
  try {
    return await getJson(url, { timeoutMs: 12000, headers: HEADERS })
  } catch {
    // occasional throttling when several views ask at once; one retry is enough
    await new Promise((r) => setTimeout(r, 800))
    return getJson(url, { timeoutMs: 12000, headers: HEADERS })
  }
}

const num = (v) => {
  if (v == null || v === '--' || v === '') return 0
  const n = Number(String(v).replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

// "December 16, 2026" -> "2026-12-16"
function groupDate(label) {
  const m = /^([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(label?.trim() ?? '')
  const mo = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1
  return mo < 0 ? null : `${m[3]}-${String(mo + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`
}

// "LAST TRADE: $693.68 (AS OF DEC 16, 2026 12:53 PM ET)" -> { spot, timeMs }
export function parseLastTrade(text) {
  // depois do fecho a Nasdaq omite a hora ("AS OF DEC 16, 2026"): assume o fecho das 16:00 ET
  const m = /\$([\d,.]+)\s*\(AS OF ([A-Z]{3}) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d{2}) (AM|PM))?/i.exec(text ?? '')
  if (!m) return { spot: null, timeMs: null }
  const mo = MONTHS.findIndex((x) => x.startsWith(m[2].toLowerCase()))
  let h = 16
  let mi = 0
  if (m[5]) {
    h = Number(m[5]) % 12
    if (m[7].toUpperCase() === 'PM') h += 12
    mi = Number(m[6])
  }
  return { spot: num(m[1]), timeMs: mo < 0 ? null : nyWallToUtcMs(Number(m[4]), mo + 1, Number(m[3]), h, mi) }
}

export function impliedVol(target, S, K, T, cp) {
  if (!(target > 0) || !(T > 0)) return 0
  let lo = 0.01
  let hi = 5
  if (target <= price(S, K, T, lo, cp) || target >= price(S, K, T, hi, cp)) return 0
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (price(S, K, T, mid, cp) > target) hi = mid
    else lo = mid
  }
  return (lo + hi) / 2
}

const midOf = (bid, ask, last) => (bid > 0 && ask >= bid ? (bid + ask) / 2 : last > 0 && ask === 0 && bid === 0 ? last : ask > 0 ? ask / 2 : 0)

// The "last trade" Nasdaq prints is not taken at the same moment as the option
// quotes; a few tenths of a dollar off is enough to skew the IV of every
// near-the-money 0DTE contract. Each expiry's underlying is therefore implied
// from its own quotes by put-call parity at the strike where C and P are closest.
function parityUnderlying(quotes, T, fallback) {
  let best = null
  for (const q of quotes) {
    const c = midOf(q.call.bid, q.call.ask, 0)
    const p = midOf(q.put.bid, q.put.ask, 0)
    if (!(c > 0 && p > 0)) continue
    if (!best || Math.abs(c - p) < best.gap) best = { gap: Math.abs(c - p), s: c - p + q.strike * Math.exp(-RATE * T) }
  }
  return best && Math.abs(best.s / fallback - 1) < 0.02 ? best.s : fallback
}

/** The chain's rows grouped by expiry: [{ expiry, T, quotes: [{ strike, call, put }] }]. */
export function nasdaqGroups(json, nowMs = Date.now()) {
  const groups = []
  for (const row of json?.data?.table?.rows ?? []) {
    if (row.expirygroup) {
      const expiry = groupDate(row.expirygroup)
      groups.push({ expiry, T: expiry ? (expiryCloseUtcMs(expiry) - nowMs) / YEAR_MS : 0, quotes: [] })
      continue
    }
    const g = groups.at(-1)
    const strike = num(row.strike)
    if (!g || !strike) continue
    g.quotes.push({
      strike,
      call: { bid: num(row.c_Bid), ask: num(row.c_Ask), last: num(row.c_Last), oi: num(row.c_Openinterest), volume: num(row.c_Volume) },
      put: { bid: num(row.p_Bid), ask: num(row.p_Ask), last: num(row.p_Last), oi: num(row.p_Openinterest), volume: num(row.p_Volume) },
    })
  }
  return groups
}

/** Nasdaq JSON -> the same shape as cboe.parseChain. */
export function parseNasdaqChain(json, nowMs = Date.now()) {
  const data = json?.data ?? {}
  const parsed = parseLastTrade(data.lastTrade)
  const { spot: lastTrade } = parsed
  // de madrugada a Nasdaq já mostra a data do dia seguinte sem hora ("AS OF DEC 18"), e o
  // fecho assumido (16:00 ET) cai no futuro: recua para o fecho do dia útil anterior
  let timeMs = parsed.timeMs
  while (timeMs != null && timeMs > nowMs) {
    timeMs -= 86_400_000
    while ([0, 6].includes(new Date(timeMs - 5 * 3_600_000).getUTCDay())) timeMs -= 86_400_000
  }
  const today = nyDateStr(nowMs)
  const groups = nasdaqGroups(json, nowMs)

  const contracts = []
  let spot = null
  for (const g of groups) {
    if (!g.expiry || g.T <= 0 || !lastTrade) continue
    const S = parityUnderlying(g.quotes, g.T, lastTrade)
    spot ??= S
    const dte = daysBetween(today, g.expiry)
    for (const q of g.quotes) {
      const otmCp = q.strike <= S ? 'P' : 'C'
      const otm = otmCp === 'P' ? q.put : q.call
      const iv = impliedVol(midOf(otm.bid, otm.ask, otm.last), S, q.strike, g.T, otmCp)
      for (const [cp, side] of [
        ['C', q.call],
        ['P', q.put],
      ]) {
        contracts.push({
          strike: q.strike,
          T: g.T,
          iv,
          oi: side.oi,
          cp,
          expiry: g.expiry,
          dte,
          volume: side.volume,
          mid: midOf(side.bid, side.ask, side.last),
          delta: iv > 0 ? delta(S, q.strike, g.T, iv, cp) : null,
        })
      }
    }
  }
  spot ??= lastTrade
  const rows = contracts.filter((r) => r.iv > 0)
  return { contracts, rows, spot, prevClose: null, open: null, iv30: iv30Of(rows, spot), iv30Change: null, quoteTimeMs: timeMs, vendorTimestamp: null }
}

// ATM IV of the expiry nearest 30 days, in % (Cboe reports its own IV30).
function iv30Of(rows, spot) {
  let best = null
  for (const r of rows) {
    const score = Math.abs(r.dte - 30) * 1000 + Math.abs(r.strike - spot)
    if (!best || score < best.score) best = { score, iv: r.iv }
  }
  return best ? Math.round(best.iv * 1000) / 10 : null
}
