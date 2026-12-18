import { describe, expect, it } from 'vitest'
import { flowStep } from '../api/_lib/flow.js'

const q = (strike, call, put) => ({ strike, call: { bid: 0, ask: 0, last: 0, volume: 0, ...call }, put: { bid: 0, ask: 0, last: 0, volume: 0, ...put } })

describe('net drift flow', () => {
  it('first snapshot is only the baseline', () => {
    const s = flowStep(null, [q(670, { volume: 500 }, {})], 668, 1)
    expect(s.points).toEqual([])
    expect(s.prev[670][0]).toBe(500)
  })

  it('signs OTM volume by where the last trade sits in the spread', () => {
    let s = flowStep(null, [q(670, { volume: 100, bid: 1, ask: 1.2, last: 1.1 }, {}), q(665, {}, { volume: 50, bid: 2, ask: 2.2, last: 2.1 })], 668, 1)
    // 10 calls bought at the ask, 20 puts sold at the bid
    s = flowStep(s, [q(670, { volume: 110, bid: 1, ask: 1.2, last: 1.2 }, {}), q(665, {}, { volume: 70, bid: 2, ask: 2.2, last: 2 })], 668, 2)
    const p = s.points.at(-1)
    expect(p.call).toBe(10 * 1.2 * 100)
    expect(p.put).toBe(-20 * 2 * 100)
    expect(p.netVol).toBe(10 + 20)
  })

  it('ignores ITM contracts and volume that goes down', () => {
    let s = flowStep(null, [q(660, { volume: 100, bid: 8, ask: 8.2, last: 8.1 }, {}), q(675, { volume: 100, bid: 1, ask: 1.2 }, {})], 668, 1)
    s = flowStep(s, [q(660, { volume: 300, bid: 8, ask: 8.2, last: 8.2 }, {}), q(675, { volume: 90, bid: 1, ask: 1.2, last: 1.2 }, {})], 668, 2)
    expect(s.points.at(-1)).toMatchObject({ call: 0, put: 0, netVol: 0 })
  })

  it('falls back to the tick rule without a spread', () => {
    let s = flowStep(null, [q(670, { volume: 10, last: 1 }, {})], 668, 1)
    s = flowStep(s, [q(670, { volume: 15, last: 0.9 }, {})], 668, 2)
    expect(s.points.at(-1).call).toBe(-5 * 0.9 * 100)
  })
})
