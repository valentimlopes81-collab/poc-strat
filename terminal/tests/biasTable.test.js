import { describe, expect, it } from 'vitest'
import { parseBiasLog } from '../scripts/bias-table.mjs'

const md = `| Data | VIX | GEX | Bias |
|---|---|---|---|
| 30/11 | 23,74 | + | 2,69/3,76 ABAIXO → 1,75 ✅ | x |
## Ao vivo
| 18/12 (quad witching) | 20,45 | + | 2,81/3,30 ABAIXO → 2,84 ✅ | x |
| 31/12 | 20 | + | 2,00/1,50 ACIMA → 1,10 ❌ | x |
| 04/01 | 17,77 | + | 1,87/3,08 ABAIXO → por avaliar | x |`

describe('parseBiasLog', () => {
  it('reads each day, its verdict and whether it was live', () => {
    const d = parseBiasLog(md, 2027)
    expect(d.map((x) => x.date)).toEqual(['2026-11-30', '2026-12-18', '2026-12-31', '2027-01-04'])
    expect(d.map((x) => x.live)).toEqual([false, true, true, true])
    expect(d[0]).toMatchObject({ call: 'ABAIXO', expected_pct: 2.69, median_pct: 3.76, real_pct: 1.75, hit: true })
    expect(d[2]).toMatchObject({ call: 'ACIMA', hit: false })
    expect(d[3]).toMatchObject({ real_pct: null, hit: null })
  })
})
