// Shapes returned by the /api functions (and by the snapshots the data
// refresh job saves from them, used as fallback).

import type { IvSkewData, IvSurfaceData, IvTermData, LevelRow } from './types'

export interface StrikeValue {
  strike: number
  gex: number
}

export interface ExpectedMove {
  expiry: string
  dte: number
  atm_iv: number | null
  straddle: number | null
  sigma_move: number | null
  upper: number | null
  lower: number | null
}

export interface Flows {
  vanna_per_volpt_b: number | null
  charm_per_day_b: number | null
}

/** the numeric half of a level row; the written plan is merged in on the client */
export type LiveLevel = Omit<LevelRow, 'bias' | 'note' | 'scenarios' | 'confirmation' | 'narrative_as_of'>

interface CoreBase {
  level: LiveLevel
  gex_strikes: StrikeValue[]
  dex_strikes: StrikeValue[]
  vanna_strikes: StrikeValue[]
  charm_strikes: StrikeValue[]
  flows: Flows
  /** [hypothetical spot, total GEX in $B] */
  profile: Array<[number, number]>
  expected_moves: ExpectedMove[]
  max_pain_expiry: string | null
  pcr_oi: number | null
}

export interface ZeroDte {
  expiry: string
  gex_total_b: number
  gamma_wall_qqq: number | null
  gamma_wall: number | null
  gamma_wall_gex: number | null
  call_resistance_qqq: number | null
  put_support_qqq: number | null
  volume_calls: number
  volume_puts: number
  strikes: StrikeValue[]
  /** OI (as of the open) and today's volume per strike, ±3% around spot */
  by_strike?: Array<{ strike: number; call_oi: number; put_oi: number; call_vol: number; put_vol: number }>
}

/** NQ (QQQ options) and ES (SPY options) share this shape */
export interface NqCore extends CoreBase {
  meta: {
    etf?: 'QQQ' | 'SPY'
    /** where the option chain came from; Nasdaq is the fallback when Cboe refuses */
    source?: 'cboe' | 'nasdaq'
    ratio: number | null
    spot_qqq_delayed: number
    spot_basis: 'futuros' | 'cboe_delayed'
    quote_time_utc: string | null
    contracts: number
    prev_close_qqq: number | null
    iv30: number | null
    iv30_change: number | null
  }
  zero_gammas_qqq: number[]
  zero_dte: ZeroDte | null
  max_pain_qqq: number | null
  pcr_volume: number | null
  volume_total: { calls: number; puts: number }
  premium_traded: { calls: number; puts: number }
  volume_strikes: Array<{ strike: number; calls: number; puts: number }>
}

export type IndexCore = NqCore

export interface HeatmapData {
  spot: number
  expiries: string[]
  rows: Array<{ expiry: string; strike: number; gex: number }>
}

export interface VolView {
  as_of_utc: string
  source?: 'cboe' | 'nasdaq'
  heatmap: HeatmapData
  iv_term: IvTermData
  iv_skew: IvSkewData & { expiry: string | null }
  iv_surface?: IvSurfaceData
}

export interface ApiCandle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
  calls_volume?: number
  puts_volume?: number
}

export interface CandlesResp {
  symbol: string
  tf: string
  candles: ApiCandle[]
  last?: number | null
  last_time?: number | null
  prev_close?: number | null
}

export type Timeframe = '5m' | '15m' | '1h' | '1d'

export interface CrossData {
  as_of_utc: string
  assets: Array<{ key: string; label: string; last: number | null; chg_1d: number | null; chg_5d: number | null; chg_20d: number | null }>
  labels: string[]
  keys: string[]
  corr_20d: Array<Array<number | null>>
  corr_60d: Array<Array<number | null>>
  roll_window: number
  rolling: Record<string, Array<{ time: number; value: number }>>
  vol: {
    ewma: Array<{ time: number; value: number }>
    garch: Array<{ time: number; value: number }>
    garch_params: { alpha: number; beta: number; persistence: number; long_run_vol: number } | null
    garch_forecast: Array<{ days: number; vol: number }>
    implied_30d: number | null
  } | null
}

export interface MacroData {
  as_of_utc: string
  calendar: import('./types').EconEvent[] | null
  cot: {
    latest: import('./types').CotRow
    history: Array<{ time: number; lf_net: number; am_net: number }>
  } | null
}

export interface Play {
  id: string
  level: string
  grade: 'A' | 'B'
  type: string
  side: 'long' | 'short'
  etf: string
  entry_etf: number
  stop_etf: number | null
  tp1_etf: number | null
  tp2_etf: number | null
  trigger: string
  entry: number
  stop: number
  tp1: number
  tp2: number | null
  tp2_name: string | null
  stop_pts: number
  contracts: number
  micro: string
  risk_usd: number
  p_reaction: number | null
  ev_r: number | null
  edge_vs_placebo_pp: number | null
  confluence: string[]
  dist_pts: number
  dist_atr: number | null
  reachable: boolean
  /** price went through the level after the plays were computed (set in the browser) */
  crossed?: boolean
  caveat: string | null
}

export interface PlaysResp {
  asset: 'NQ' | 'ES'
  etf: string
  ratio: number | null
  price_etf: number | null
  k_etf: number | null
  session: string
  pd_session: string | null
  window: 'pre' | 'open' | 'closed'
  as_of_utc: string
  price: number
  /** set when a newer futures price replaced the one from the calculation */
  price_time_utc?: string
  atr14: number | null
  k: number | null
  pocs: Record<string, number>
  gex_levels: Array<{ key: string; label: string; etf: number; pts: number }>
  gex_total_b: number | null
  bias: {
    regime: string
    expected_range_pct: number | null
    expected_range_pts: number | null
    median20_pct: number | null
    call: string | null
    p_big_move: number | null
    sizing: string
    approach: string
    expected_high: number | null
    expected_low: number | null
    anchor: string
    pd_close: number | null
    gap_pts: number | null
    on_range: [number, number] | null
    at_level?: string | null
  }
  plays: Play[]
  risk_usd: number
  source: string
  vix: number | null
}
