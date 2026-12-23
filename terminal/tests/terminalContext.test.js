import { describe, expect, it } from 'vitest'
import { fillMissingDays } from '../api/_lib/plays.js'
import { confluenceZones, sessionPath } from '../scripts/terminal-context.mjs'

const t = (iso) => Date.parse(iso) / 1000
const bar = (iso, close) => ({ time: t(iso), open: close, high: close + 1, low: close - 1, close })

describe('fillMissingDays', () => {
  const daily = [{ date: '2026-12-18', close: 17.39 }, { date: '2026-12-21', close: 17 }, { date: '2026-12-23', close: 17.25 }]
  it('adds the session the daily series lacks, from regular hours only', () => {
    const out = fillMissingDays(daily, [bar('2026-12-21T20:00Z', 1), bar('2026-12-22T09:00Z', 99), bar('2026-12-22T15:00Z', 18), bar('2026-12-22T21:10Z', 17.36), bar('2026-12-22T21:20Z', 99)])
    expect(out.map((d) => d.date)).toEqual(['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23'])
    expect(out[2]).toMatchObject({ open: 18, high: 19, close: 17.36 })
    expect(out[1].close).toBe(17)
  })
  it('leaves a complete series alone', () => expect(fillMissingDays(daily, null)).toBe(daily))
})

describe('confluenceZones', () => {
  it('ranks by distinct families, not by how many names one level has', () => {
    const z = confluenceZones([
      { family: 'gamma', name: 'a', value: 680 }, { family: 'gamma', name: 'b', value: 680 }, { family: 'gamma', name: 'c', value: 680.2 },
      { family: 'gamma', name: 'd', value: 670 }, { family: 'preço', name: 'e', value: 670.4 },
    ], 1)
    expect(z[0]).toMatchObject({ low: 670, high: 670.4, families: 2 })
    expect(z[1]).toMatchObject({ families: 1 })
  })
})

describe('sessionPath', () => {
  it('keeps the first and last regular-hours reading of each day', () => {
    const r = (iso, gex) => ({ t: t(iso), nq: { gex } })
    const p = sessionPath([r('2026-12-22T10:00Z', 9), r('2026-12-22T14:35Z', -1), r('2026-12-22T17:30Z', -2), r('2026-12-22T20:55Z', -1.5), r('2026-12-23T03:00Z', 9), r('2026-12-19T16:00Z', 9)], 'nq')
    expect(p).toEqual([{ date: '2026-12-22', first: { gex: -1 }, last: { gex: -1.5 } }])
  })
})
