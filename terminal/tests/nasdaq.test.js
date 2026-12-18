import { describe, expect, it } from 'vitest'
import { price } from '../api/_lib/bs.js'
import { impliedVol, parseLastTrade, parseNasdaqChain } from '../api/_lib/nasdaq.js'
import { YEAR_MS, expiryCloseUtcMs } from '../api/_lib/time.js'

const NOW = Date.parse('2026-12-16T17:00:00Z')

describe('Nasdaq chain', () => {
  it('reads spot and time from the last-trade line (New York time)', () => {
    expect(parseLastTrade('LAST TRADE: $693.68 (AS OF DEC 16, 2026 12:53 PM ET)')).toEqual({ spot: 693.68, timeMs: Date.parse('2026-12-16T17:53:00Z') })
    expect(parseLastTrade('LAST TRADE: $638.85 (AS OF DEC 16, 2026)')).toEqual({ spot: 638.85, timeMs: Date.parse('2026-12-16T21:00:00Z') })
    expect(parseLastTrade('')).toEqual({ spot: null, timeMs: null })
  })

  it('inverts Black-Scholes back to the vol that priced the option', () => {
    const p = price(690, 680, 0.05, 0.22, 'P')
    expect(impliedVol(p, 690, 680, 0.05, 'P')).toBeCloseTo(0.22, 4)
    expect(impliedVol(0, 690, 680, 0.05, 'P')).toBe(0)
  })

  it('takes the underlying from put-call parity, not the stale last trade, and shares the OTM IV', () => {
    const T = (expiryCloseUtcMs('2026-12-23') - NOW) / YEAR_MS
    const S = 633.1
    const q = (k) => {
      const c = price(S, k, T, 0.25, 'C')
      const p = price(S, k, T, 0.25, 'P')
      const s = (v) => ({ bid: (v - 0.005).toFixed(3), ask: (v + 0.005).toFixed(3) })
      return { expirygroup: '', strike: k.toFixed(2), c_Bid: s(c).bid, c_Ask: s(c).ask, c_Last: '--', c_Volume: '1,200', c_Openinterest: '5,000', p_Bid: s(p).bid, p_Ask: s(p).ask, p_Last: '--', p_Volume: '--', p_Openinterest: '800' }
    }
    const json = { data: { lastTrade: 'LAST TRADE: $634.31 (AS OF DEC 16, 2026 11:45 AM ET)', table: { rows: [{ expirygroup: 'December 23, 2026' }, ...[625, 630, 633, 635, 640].map(q)] } } }
    const chain = parseNasdaqChain(json, NOW)
    expect(chain.spot).toBeCloseTo(S, 1)
    expect(chain.contracts).toHaveLength(10)
    for (const r of chain.rows) expect(r.iv).toBeCloseTo(0.25, 2)
    const c635 = chain.contracts.find((r) => r.strike === 635 && r.cp === 'C')
    expect(c635).toMatchObject({ oi: 5000, volume: 1200, expiry: '2026-12-23', dte: 7 })
    expect(chain.contracts.find((r) => r.strike === 635 && r.cp === 'P').volume).toBe(0)
  })

  it('never dates the quote in the future: an undated overnight "AS OF" falls back to the previous close', () => {
    // sexta 18/12 às 06:30 UTC a Nasdaq já mostra "DEC 18" sem hora -> fecho de quinta 17/12 16:00 ET
    const now = Date.UTC(2026, 11, 18, 6, 30)
    const chain = parseNasdaqChain({ data: { lastTrade: 'LAST TRADE: $664.85 (AS OF DEC 18, 2026)', table: { rows: [] } } }, now)
    expect(new Date(chain.quoteTimeMs).toISOString()).toBe('2026-12-17T21:00:00.000Z')
    // segunda de madrugada salta o fim de semana -> sexta
    const mon = Date.UTC(2026, 11, 21, 6, 30)
    const c2 = parseNasdaqChain({ data: { lastTrade: 'LAST TRADE: $664.85 (AS OF DEC 21, 2026)', table: { rows: [] } } }, mon)
    expect(new Date(c2.quoteTimeMs).toISOString()).toBe('2026-12-18T21:00:00.000Z')
  })
})

import { ratioFromCandles } from '../api/_lib/nq-analytics.js'
describe('ratioFromCandles', () => {
  it('pairs the last ETF candle with the futures candle at the same time', () => {
    const t0 = 1_797_000_000
    const etf = [{ time: t0, close: 660 }, { time: t0 + 300, close: 667.4 }]
    const nq = [{ time: t0, open: 27_200, close: 27_210 }, { time: t0 + 300, open: 27_500, close: 27_520 }, { time: t0 + 600, open: 27_600, close: 27_650 }]
    // vela das t0+300 coberta a meio: usa o fecho dessa vela do NQ (27.520), não o último preço
    expect(ratioFromCandles(etf, nq)).toBeCloseTo(27_520 / 667.4, 6)
    expect(ratioFromCandles(null, nq)).toBeNull()
  })
})
