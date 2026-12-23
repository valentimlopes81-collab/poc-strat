import type { LiveLevel } from '../api'
import type { LevelRow } from '../types'

/** Live numbers with the manually written plan (bias, scenarios, ...) laid on top. */
export function withNarrative(live: LiveLevel, narrative: LevelRow[] | null): LevelRow {
  const n = narrative?.find((r) => r.asset === live.asset)
  return { ...live, bias: n?.bias ?? '', note: n?.note ?? '', scenarios: n?.scenarios, confirmation: n?.confirmation, narrative_as_of: n?.as_of_utc }
}

/** Total GEX at `price`, read off the profile curve (linear between its points). */
export function gexAt(profile: Array<[number, number]>, price: number | null | undefined): number | null {
  if (price == null) return null
  for (let i = 1; i < profile.length; i++) {
    const [x0, y0] = profile[i - 1]
    const [x1, y1] = profile[i]
    if (price >= x0 && price <= x1) return y0 + ((y1 - y0) * (price - x0)) / (x1 - x0 || 1)
  }
  return null
}

export const fmtInt = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('en-US'))

/** "680 · 28,063": a QQQ strike with its NQ-points equivalent. */
export const qqqStrikeLabel = (ratio: number | null) => (s: number) => (ratio ? `${s % 1 ? s.toFixed(1) : s} · ${fmtInt(s * ratio)}` : `${s} QQQ`)

export const signed = (v: number, dp = 2) => `${v >= 0 ? '+' : ''}${v.toFixed(dp)}`
