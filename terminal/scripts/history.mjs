// History kept next to the snapshots: one compact row of levels per run, and
// one volatility snapshot per trading day. Pure functions; snapshot.mjs does
// the file I/O.

const HOUR = 3600
const DAY = 24 * HOUR
const r = (v, dp) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** dp) / 10 ** dp)

function indexRow(core) {
  const l = core.level
  return {
    p: r(l.price, 0),
    q: r(l.price_qqq, 2),
    gex: r(l.gex_total_b, 3),
    zg: r(l.zero_gamma_qqq, 1),
    cw: l.call_wall_qqq ?? null,
    pw: l.put_wall_qqq ?? null,
    w0: core.zero_dte?.gamma_wall_qqq ?? null,
    vix: l.vix ?? null,
    iv: r(core.meta?.iv30, 1),
  }
}

export function levelsRow(nq, es, t) {
  const row = { t }
  if (nq?.level) row.nq = indexRow(nq)
  if (es?.level) row.es = indexRow(es)
  return row
}

// Full resolution for the last 3 days, hourly up to 30 days, 4-hourly up to
// 120 days: keeps the file small enough to load on every visit.
export function thin(rows, nowS) {
  const seen = new Set()
  return rows
    .filter((row) => nowS - row.t <= 120 * DAY)
    .sort((a, b) => a.t - b.t)
    .filter((row) => {
      const age = nowS - row.t
      if (age <= 3 * DAY) return true
      const bucket = Math.floor(row.t / (age <= 30 * DAY ? HOUR : 4 * HOUR))
      if (seen.has(bucket)) return false
      seen.add(bucket)
      return true
    })
}

export function appendLevels(history, row, nowS) {
  const rows = (history?.rows ?? []).filter((x) => Math.abs(x.t - row.t) >= 60)
  if (row.nq || row.es) rows.push(row)
  return { rows: thin(rows, nowS) }
}

const nyDate = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(ms))

export function volDay(vol, t) {
  return {
    t,
    spot: vol.iv_term?.spot ?? null,
    term: (vol.iv_term?.rows ?? []).map((x) => [x.dte, x.atm_iv, x.rr25 ?? null]),
    skew_expiry: vol.iv_skew?.expiry ?? null,
    skew: (vol.iv_skew?.rows ?? []).map((x) => [x.moneyness_pct, x.iv]),
  }
}

// One entry per New York date (the latest run of that day wins), last 20 days.
export function appendVol(history, vol, nowMs) {
  const days = { ...(history?.days ?? {}) }
  const entry = volDay(vol, Math.floor(nowMs / 1000))
  if (entry.term.length) days[nyDate(nowMs)] = entry
  const keep = Object.keys(days).sort().slice(-20)
  return { days: Object.fromEntries(keep.map((d) => [d, days[d]])) }
}

// Registo permanente, uma linha por sessão e ativo, com os strikes de GEX e as
// plays tal como estavam ANTES da abertura (a última leitura até às 9:30 ET).
// É a amostra para medir o edge dos níveis de GEX contra placebo, como o paper
// fez para o Volume Profile. Nunca é desbastado.
export function appendSessionPlays(history, plays, nowMs) {
  const sessions = { ...(history?.sessions ?? {}) }
  if (!plays?.session || !Array.isArray(plays.gex_levels) || plays.window !== 'pre') return { sessions }
  const key = `${plays.session}|${plays.asset}`
  sessions[key] = {
    t: Math.floor(nowMs / 1000),
    asset: plays.asset,
    etf: plays.etf,
    ratio: plays.ratio,
    price: plays.price,
    gex: plays.gex_total_b,
    atr14: plays.atr14,
    k: plays.k,
    exp_range: plays.bias?.expected_range_pts ?? null,
    call: plays.bias?.call ?? null,
    p_big: plays.bias?.p_big_move ?? null,
    levels: plays.gex_levels.map((g) => [g.key, g.etf, g.pts]),
    pocs: plays.pocs ?? {},
    plays: (plays.plays ?? []).map((p) => ({ level: p.level, side: p.side, type: p.type, entry_etf: p.entry_etf, entry: p.entry, stop: p.stop, tp1: p.tp1, tp2: p.tp2 })),
  }
  return { sessions }
}
