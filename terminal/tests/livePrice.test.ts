import { describe, expect, it } from 'vitest'
import type { CandlesResp, NqCore, PlaysResp } from '../src/api'
import { coreAtPrice, playsAtPrice, playWindow, previousClose, quoteFrom } from '../src/lib/livePrice'

const bar = (time: number, close: number) => ({ time, open: close, high: close, low: close, close, volume: 1 })
const T = Date.parse('2026-12-23T03:00:00Z') / 1000

describe('quoteFrom', () => {
  const at = (iso: string) => Date.parse(iso) / 1000
  // 22/12 15:55 and 16:50 New York, then the 23/12 session
  const candles = [bar(at('2026-12-22T20:55:00Z'), 110), bar(at('2026-12-22T21:50:00Z'), 115), bar(at('2026-12-22T23:00:00Z'), 111), bar(at('2026-12-23T10:40:00Z'), 120)]
  it('measures the change from the 16:00 close, overnight and in the evening session', () => {
    expect(previousClose(candles.slice(0, 3))).toBe(110)
    expect(previousClose(candles)).toBe(110)
    const q = quoteFrom({ symbol: 'nq', tf: '5m', candles, last: 121, last_time: at('2026-12-23T10:41:00Z') } as CandlesResp)
    expect(q?.price).toBe(121)
    expect(q?.changePct).toBeCloseTo(10)
  })
  it('handles no data and no earlier session', () => {
    expect(quoteFrom(null)).toBeNull()
    expect(previousClose(candles.slice(0, 2))).toBeNull()
    // half day: the last cash bar is the reference
    expect(previousClose([bar(at('2026-12-24T17:55:00Z'), 90), bar(at('2026-12-28T15:00:00Z'), 95)])).toBe(90)
  })
})

describe('coreAtPrice', () => {
  const core = { level: { asset: 'NQ', as_of_utc: '2026-12-23T03:00:00Z', price: 27650, price_qqq: 666, gex_total_b: -0.5 }, meta: { ratio: 41.5, etf: 'QQQ' } } as unknown as NqCore
  it('replaces the price but not the levels when the quote is newer', () => {
    const l = coreAtPrice(core, { price: 27805, time: T + 600, changePct: 0.1 })!.level
    expect(l).toMatchObject({ price: 27805, price_qqq: 670, price_ref: 'QQQ 670.00', gex_total_b: -0.5, as_of_utc: '2026-12-23T03:00:00Z' })
  })
  it('keeps the reading when the quote is older', () => {
    expect(coreAtPrice(core, { price: 1, time: T - 60, changePct: null })).toBe(core)
  })
})

describe('playsAtPrice', () => {
  const plays = { as_of_utc: '2026-12-23T03:00:00Z', price: 27650, ratio: 41.5, atr14: 750, bias: { expected_range_pts: 500, pd_close: 27800 }, plays: [{ entry: 27758, dist_pts: 108 }, { entry: 27400, dist_pts: -250 }] } as unknown as PlaysResp
  it('redoes distance and reach, and marks a level price went through', () => {
    const d = playsAtPrice(plays, { price: 27830, time: T + 600, changePct: null })
    expect(d.plays[0]).toMatchObject({ dist_pts: -72, crossed: true, reachable: true })
    expect(d.plays[1]).toMatchObject({ dist_pts: -430, crossed: false, reachable: false })
    expect(d.bias.gap_pts).toBe(30)
  })
})

describe('playWindow', () => {
  const at = (date: string, h: number, m: number) => playWindow('2026-12-23', { date, minutes: h * 60 + m })
  it('follows the New York clock, not the time of the calculation', () => {
    expect(at('2026-12-22', 20, 0)).toBe('pre')
    expect(at('2026-12-23', 9, 29)).toBe('pre')
    expect(at('2026-12-23', 9, 30)).toBe('open')
    expect(at('2026-12-23', 11, 30)).toBe('closed')
    expect(at('2026-12-24', 8, 0)).toBe('expired')
  })
})
