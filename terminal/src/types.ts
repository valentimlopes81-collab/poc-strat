export interface LevelRow {
  asset: 'NQ' | 'ES'
  as_of_utc: string
  price: number
  price_ref: string
  /** set when a newer futures price replaced the one from the options reading */
  price_time_utc?: string
  change_pct?: number | null
  /** price in ETF units (QQQ for NQ, SPY for ES); the `_qqq` fields below are ETF strikes for either */
  price_qqq?: number
  gex_total_b: number
  gex_regime: string
  dex_total_b?: number
  call_wall: number | null
  call_wall_ref: string | null
  call_wall_qqq?: number
  put_wall: number | null
  put_wall_ref: string | null
  put_wall_qqq?: number
  zero_gamma: number | null
  zero_gamma_ref: string | null
  zero_gamma_qqq?: number
  dte0_dominant: number | null
  dte0_dominant_ref: string | null
  vix: number | null
  vix_change_pct: number | null
  vix_reading: string | null
  bias: string
  note: string
  scenarios?: string[]
  confirmation?: string
  /** when the written part (bias, scenarios, note) was last updated */
  narrative_as_of?: string
}

export interface CotRow {
  report_week: string
  report_date: string
  open_interest_all: number
  lf_long: number
  lf_short: number
  lf_net: number
  lf_net_pct_oi: number
  lf_net_prev: number
  am_long: number
  am_short: number
  am_net: number
  reading: string
}

export interface FomcRow {
  date: string
  doc_type: string
  label: string
  url: string
}

/** one day of the numeric bias, parsed from backtest_bias_diaria.md */
export interface BiasDay {
  date: string
  live: boolean
  call: 'ABAIXO' | 'ACIMA'
  expected_pct: number
  median_pct: number
  real_pct: number | null
  hit: boolean | null
}

export interface AccountRow {
  metric: string
  value: number
  label: string
}

export interface TradeRow {
  id: string
  date: string
  direction: string
  result: 'Win' | 'Loss' | 'BE'
  r_multiple: string
  pnl_usd: number
  pnl_approx: boolean
  setup: string
  notes_short: string
}

export interface AlertRow {
  time: string
  asset: string
  severity: 'info' | 'notable' | 'critical' | 'system'
  title: string
  detail: string
  /** raised by the in-browser rules, not written by hand */
  auto?: boolean
}

export interface IvTermRow {
  expiry: string
  dte: number
  atm_iv: number
}

export interface IvTermData {
  spot: number
  rows: IvTermRow[]
}

export interface IvSkewRow {
  strike: number
  moneyness_pct: number
  iv: number
  cp: 'C' | 'P'
}

export interface IvSkewData {
  spot: number
  expiry: string
  rows: IvSkewRow[]
}

export interface IvSurfaceRow {
  expiry: string
  dte: number
  strike: number
  moneyness_pct: number
  iv: number
}

export interface IvSurfaceData {
  spot: number
  expiries: Array<{ expiry: string; dte: number }>
  rows: IvSurfaceRow[]
}

export interface EconEvent {
  title: string
  country: string
  date: string
  impact: string
  forecast: string
  previous: string
}
