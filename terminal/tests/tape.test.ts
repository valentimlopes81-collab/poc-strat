import { describe, expect, it } from 'vitest'
import { MINUTE, addToMinutes, levelState, parseHyperliquid, parseOkx, qqqFactor, sessionBars, withRecorded, type MinuteBar } from '../src/lib/tape'

const OPEN = Date.parse('2026-12-23T14:30:00Z') // 9:30 New York
// close of each minute; each bar spans from the previous close
const bars = (closes: number[]): MinuteBar[] => closes.map((c, i) => ({ t: OPEN + i * MINUTE, open: i ? closes[i - 1] : c, close: c, high: Math.max(c, i ? closes[i - 1] : c), low: Math.min(c, i ? closes[i - 1] : c) }))
const all = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [OPEN + i * MINUTE, true]))
const at = (min: number, usd: number) => ({ id: String(min), time: OPEN + min * MINUTE + 1000, usd })
const start = [680, 680, 680, 680, 680, 682, 684]
const K = 2

describe('feeds', () => {
  it('reads the aggressor side of each one', () => {
    const h = parseHyperliquid({ channel: 'trades', data: [{ side: 'B', px: '100', sz: '2', time: 1, tid: 9 }, { side: 'A', px: '100', sz: '1', time: 2, tid: 10 }] })
    expect(h.map((t) => t.usd)).toEqual([200, -100])
    expect(parseOkx({ code: '0', data: [{ side: 'sell', px: '50', sz: '2', ts: '3', tradeId: '1' }] })).toEqual([{ id: 'o1', time: 3, usd: -100 }])
    expect(parseOkx({ code: '50011', msg: 'limit' })).toEqual([])
    expect(parseHyperliquid({ channel: 'pong' })).toEqual([])
  })
  it('converts with the median of the minutes both feeds have, ignoring the forming one', () => {
    const q = (c: number[]) => c.map((close, i) => ({ time: OPEN / 1000 + i * 60, close }))
    expect(qqqFactor(bars([28000, 28000, 28000, 28000]), q([680, 690, 681, 999]))).toBeCloseTo(681 / 28000)
    expect(qqqFactor(bars([28000]), [])).toBeNull()
  })
  it('keeps only finished minutes since 9:30', () => {
    const early = { ...bars([1])[0], t: OPEN - MINUTE }
    expect(sessionBars([early, ...bars([1, 2, 3])], OPEN + 2.5 * MINUTE)).toHaveLength(2)
  })
})

describe('withRecorded', () => {
  it('keeps what was heard live in full and takes the rest from the recording', () => {
    const out = withRecorded({ 1: { buy: 5, sell: 0 }, 2: { buy: 1, sell: 0 } }, { 1: true }, { '1': [9, 9], '2': [7, 3], '3': [0, 0] })
    expect(out.minutes).toEqual({ 1: { buy: 5, sell: 0 }, 2: { buy: 7, sell: 3 }, 3: { buy: 0, sell: 0 } })
    expect(out.covered).toEqual({ 1: true, 2: true, 3: true })
  })
})

describe('levelState', () => {
  it('waits, and voids a level reached by the first candle', () => {
    expect(levelState(690, K, bars(start), {}, all).kind).toBe('espera')
    expect(levelState(681, K, bars([680, 682, 680, 680, 680, 680]), {}, all).kind).toBe('anulado')
  })
  it('separates a rejection by the flow since the touch', () => {
    const day = bars([...start, 685.2, 684.5])
    const sold = addToMinutes({}, [at(3, 9e9), at(7, 100), at(8, -300)])
    expect(levelState(685, K, day, sold, all)).toMatchObject({ kind: 'rejeitou', side: 'short', flow: 'a favor', share: 0.5 })
    expect(levelState(685, K, day, addToMinutes({}, [at(7, 100)]), all)).toMatchObject({ flow: 'contra' })
  })
  it('gives no verdict when a minute was not heard in full', () => {
    const day = bars([...start, 685.2, 684.5])
    expect(levelState(685, K, day, addToMinutes({}, [at(8, -300)]), { ...all, [OPEN + 7 * MINUTE]: false })).toMatchObject({ kind: 'rejeitou', flow: 'sem dados' })
  })
  it('works from above, and tells break, test and timeout apart', () => {
    const long = bars([680, 680, 680, 680, 680, 676, 674.9, 675.5])
    expect(levelState(675, K, long, addToMinutes({}, [at(7, 50)]), all)).toMatchObject({ side: 'long', flow: 'a favor' })
    expect(levelState(685, K, bars([...start, 687.5]), {}, all).kind).toBe('quebrou')
    expect(levelState(685, K, bars([...start, 685.2]), {}, all).kind).toBe('teste')
    expect(levelState(685, K, bars([...start, ...Array(12).fill(685.2)]), {}, all).kind).toBe('expirou')
  })
})
