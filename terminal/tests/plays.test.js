import { describe, expect, it } from 'vitest'
import { bigMoveProb, buildPlays, expectedRange, splitSessions, volumeProfile } from '../api/_lib/plays.js'
import { nyWallToUtcMs } from '../api/_lib/time.js'

const bar = (ms, o, h, l, c, v = 100) => ({ time: Math.floor(ms / 1000), open: o, high: h, low: l, close: c, volume: v })

describe('volume profile', () => {
  it('puts the POC where the volume is and the value area around it', () => {
    const bars = [bar(0, 100, 101, 99, 100, 1000), bar(1, 110, 111, 109, 110, 10), bar(2, 90, 91, 89, 90, 10)]
    const p = volumeProfile(bars)
    expect(Math.abs(p.poc - 100)).toBeLessThan(1.5)
    expect(p.val).toBeLessThanOrEqual(p.poc)
    expect(p.vah).toBeGreaterThanOrEqual(p.poc)
  })
})

describe('paper models', () => {
  it('logit of a big move matches figure 8 of the paper (~45% at VIX 30, positive gamma)', () => {
    expect(bigMoveProb({ neg: false, vix: 30, absRetLag: 0 })).toBeGreaterThan(0.4)
    expect(bigMoveProb({ neg: false, vix: 30, absRetLag: 0 })).toBeLessThan(0.5)
    expect(bigMoveProb({ neg: true, vix: 30, absRetLag: 0 })).toBeGreaterThan(bigMoveProb({ neg: false, vix: 30, absRetLag: 0 }))
  })

  it('expected range rises with negative gamma and is calmer on Mondays', () => {
    const daily = []
    const vix = []
    for (let i = 0; i < 300; i++) {
      const date = new Date(Date.UTC(2025, 0, 1) + i * 864e5).toISOString().slice(0, 10)
      const r = 1 + 0.5 * Math.sin(i / 7)
      daily.push({ date, high: 100 * (1 + r / 200), low: 100 * (1 - r / 200), close: 100 })
      vix.push({ date, close: 18 + 4 * Math.sin(i / 7) })
    }
    const wed = expectedRange(daily, vix, { neg: false, weekday: 3 })
    const neg = expectedRange(daily, vix, { neg: true, weekday: 3 })
    const mon = expectedRange(daily, vix, { neg: false, weekday: 1 })
    expect(wed.pct).toBeGreaterThan(0.3)
    expect(neg.pct / wed.pct).toBeCloseTo(Math.exp(0.107), 5)
    expect(mon.pct / wed.pct).toBeCloseTo(0.93, 5)
  })
})

describe('plays', () => {
  // previous RTH session on 2026-12-15, overnight, now 08:00 ET on 2026-12-16 (pre-market)
  const bars = []
  for (let m = 0; m < 390; m += 5) {
    const t = nyWallToUtcMs(2026, 12, 15, 9, 30) + m * 60000
    const px = m < 200 ? 26000 : 26100
    bars.push(bar(t, px, px + 5, px - 5, px, m < 200 ? 500 : 100))
  }
  for (let m = 0; m < 600; m += 5) bars.push(bar(nyWallToUtcMs(2026, 12, 15, 18, 0) + m * 60000, 26200, 26205, 26195, 26200, 50))
  const daily = []
  const vix = []
  for (let i = 0; i < 300; i++) {
    const date = new Date(Date.UTC(2025, 9, 1) + i * 864e5).toISOString().slice(0, 10)
    if (date >= '2026-12-16') break
    daily.push({ date, high: 26300, low: 25800, close: 26050 })
    vix.push({ date, close: 20 })
  }
  const now = nyWallToUtcMs(2026, 12, 16, 8, 0)

  it('splits previous session and overnight', () => {
    const s = splitSessions(bars, now)
    expect(s.today).toBe('2026-12-16')
    expect(s.pdDate).toBe('2026-12-15')
    expect(s.on.length).toBeGreaterThan(0)
    expect(s.rth.length).toBe(0)
  })

  const gex = { call_wall: 27000, put_wall: 25500, zero_gamma: 26500, gamma_wall_0dte: 26010 }

  it('positive gamma: fade the first touch, stop k, long below price', () => {
    const r = buildPlays({ asset: 'NQ', price: 26200, gex: { ...gex, total_b: 2 }, intraday: bars, daily, vixDaily: vix, nowMs: now })
    expect(r.window).toBe('pre')
    const poc = r.plays.find((p) => p.level.startsWith('PD POC'))
    expect(poc.side).toBe('long')
    expect(poc.type).toBe('fade 1.º toque')
    expect(poc.stop_pts).toBeCloseTo(r.k, 0)
    expect(poc.entry - poc.stop).toBeCloseTo(poc.tp1 - poc.entry, 1)
    expect(poc.confluence).toContain('Gamma Wall 0DTE')
    expect(r.plays.some((p) => p.level === 'PD VAL' || p.level === 'VWAP')).toBe(false)
  })

  it('negative gamma: break and retest, stop 2k, half size', () => {
    const pos = buildPlays({ asset: 'NQ', price: 26200, gex: { ...gex, total_b: 2 }, intraday: bars, daily, vixDaily: vix, nowMs: now })
    const neg = buildPlays({ asset: 'NQ', price: 26200, gex: { ...gex, total_b: -2 }, intraday: bars, daily, vixDaily: vix, nowMs: now })
    const p = neg.plays.find((x) => x.level.startsWith('PD POC'))
    expect(p.side).toBe('short')
    expect(p.type).toBe('quebra + reteste')
    expect(p.stop_pts).toBeCloseTo(2 * neg.k, 0)
    expect(neg.bias.expected_range_pct).toBeGreaterThan(pos.bias.expected_range_pct)
  })
})
