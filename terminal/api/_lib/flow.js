// "Net drift" of option premium, approximated from chain snapshots.
//
// Real flow tools classify every print as bought at the ask or sold at the bid.
// Free sources only give, per contract, the day's volume, the last trade and the
// current bid/ask. Between two snapshots, the volume that traded (ΔV) is valued
// at the last price and signed by where that price sits in the spread: at the
// ask counts +1 (bought), at the bid −1 (sold), in between proportionally.
// With no usable spread, the tick rule decides (last up = bought).
// Only OTM contracts of the chosen expiry count, as in the reference chart.

const MULT = 100

const clamp = (x) => Math.max(-1, Math.min(1, x))

function sideSign(price, cur, prev) {
  const quotes = [cur, prev].filter((q) => q && q.bid > 0 && q.ask > q.bid)
  if (quotes.length) {
    const bid = quotes.reduce((s, q) => s + q.bid, 0) / quotes.length
    const ask = quotes.reduce((s, q) => s + q.ask, 0) / quotes.length
    return clamp((price - (bid + ask) / 2) / ((ask - bid) / 2))
  }
  if (prev?.last > 0 && price !== prev.last) return price > prev.last ? 1 : -1
  return 0
}

const pack = (q) => [q.call.volume, q.call.last, q.call.bid, q.call.ask, q.put.volume, q.put.last, q.put.bid, q.put.ask]
const unpack = (a) => a && { call: { volume: a[0], last: a[1], bid: a[2], ask: a[3] }, put: { volume: a[4], last: a[5], bid: a[6], ask: a[7] } }

/**
 * Adds one snapshot to the day's series.
 * state: { points: [...], prev: { [strike]: packed quotes } } (or null for a new day)
 * quotes: [{ strike, call: { bid, ask, last, volume }, put: {...} }] of one expiry
 * The first snapshot of a day only sets the baseline (there is nothing to sign yet),
 * unless the volume is still zero, i.e. before the open.
 */
export function flowStep(state, quotes, spot, tSec) {
  const points = state?.points ?? []
  const prevMap = state?.prev ?? null
  const last = points.at(-1) ?? { call: 0, put: 0, netVol: 0 }
  let call = last.call
  let put = last.put
  let netVol = last.netVol
  let callVol = 0
  let putVol = 0
  const nextPrev = {}
  for (const q of quotes) {
    nextPrev[q.strike] = pack(q)
    if (!prevMap) continue
    const before = unpack(prevMap[q.strike]) ?? { call: { volume: 0 }, put: { volume: 0 } }
    for (const cp of ['call', 'put']) {
      const otm = cp === 'call' ? q.strike > spot : q.strike < spot
      if (!otm) continue
      const cur = q[cp]
      const dV = cur.volume - (before[cp].volume ?? 0)
      // a volume that goes down is the source correcting itself, not a trade
      if (!(dV > 0)) continue
      const price = cur.last > 0 ? cur.last : (cur.bid + cur.ask) / 2
      if (!(price > 0)) continue
      const s = sideSign(price, cur, before[cp])
      const prem = dV * price * MULT * s
      if (cp === 'call') {
        call += prem
        callVol += dV
        netVol += dV * s
      } else {
        put += prem
        putVol += dV
        netVol -= dV * s
      }
    }
  }
  const point = { t: tSec, spot: Math.round(spot * 100) / 100, call: Math.round(call), put: Math.round(put), netVol: Math.round(netVol), callVol, putVol }
  return { points: prevMap ? [...points, point] : points, prev: nextPrev }
}
