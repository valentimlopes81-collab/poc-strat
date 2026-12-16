// "Plays do Dia": setups numéricos (entrada / stop / alvos / tamanho) a partir
// dos resultados do paper "O edge do NQ visto pela econometria" (Optica 13, dez/2026).
//
//  - Amplitude esperada: ln(rng_t) = a + 0,107·neg + 0,834·ln VIX(t-1) + 0,260·ln rng(t-1)
//    (modelo M3 do paper; a constante é recalibrada nos últimos ~250 dias com smearing de Duan).
//    Segunda e sexta ~7% mais calmas do que quarta.
//  - P(|r| > 1,5%) no NQ: logit -9,505 + 0,172·neg + 2,745·ln VIX(t-1) - 0,020·|r(t-1)|.
//  - Níveis: PD POC (62% de reação no 1.º toque), ON POC (59%), PD VAH (51%);
//    placebo 45%. VAL (37,5%) e VWAP (48,5%) são só informação, nunca gatilho.
//  - Barreira k = 0,10 × ATR(14) diário: o edge foi medido com alvo e stop simétricos de k.
//  - Gamma negativo: metade dos contratos (stop 2k com o mesmo risco) e preferir
//    quebra + reteste ao fade do 1.º toque. Janela de execução 9:30-11:30 ET.

import { round } from './http.js'
import { nyClock } from './time.js'

export const PAPER = {
  m3: { neg: 0.107, lnVix: 0.834, lnRngLag: 0.26 },
  logitBig: { c: -9.505, neg: 0.172, lnVix: 2.745, absRetLag: -0.02 },
  monFri: 0.93,
  kAtr: 0.1,
  levels: {
    pd_poc: { label: 'PD POC', p: 0.62, grade: 'A', tradable: true },
    on_poc: { label: 'ON POC', p: 0.588, grade: 'A', tradable: true },
    pd_vah: { label: 'PD VAH', p: 0.51, grade: 'B', tradable: true },
    pd_val: { label: 'PD VAL', p: 0.375, grade: 'info', tradable: false },
    vwap: { label: 'VWAP', p: 0.485, grade: 'info', tradable: false },
  },
  placebo: 0.453,
}

export const RISK_USD = 250 // 1% de uma conta de 25.000 $
export const POINT_VALUE = { NQ: 2, ES: 5 } // micro: MNQ 2 $/pt, MES 5 $/pt
const MICRO = { NQ: 'MNQ', ES: 'MES' }

const RTH_OPEN = 9 * 60 + 30
const RTH_CLOSE = 16 * 60
const WINDOW_END = 11 * 60 + 30

/** Volume profile como o f_profile do indicador: 30 bins, hlc3 × volume, value area 70%. */
export function volumeProfile(bars, bins = 30, vaShare = 0.7) {
  const withVol = bars.filter((b) => b.volume > 0)
  if (withVol.length < 3) return null
  const lo = Math.min(...withVol.map((b) => b.low))
  const hi = Math.max(...withVol.map((b) => b.high))
  if (!(hi > lo)) return null
  const step = (hi - lo) / bins
  const vol = new Array(bins).fill(0)
  for (const b of withVol) {
    const tp = (b.high + b.low + b.close) / 3
    vol[Math.min(bins - 1, Math.max(0, Math.floor((tp - lo) / step)))] += b.volume
  }
  const total = vol.reduce((s, v) => s + v, 0)
  let poc = 0
  for (let i = 1; i < bins; i++) if (vol[i] > vol[poc]) poc = i
  let a = poc
  let z = poc
  let acc = vol[poc]
  while (acc < total * vaShare && (a > 0 || z < bins - 1)) {
    const up = z < bins - 1 ? vol[z + 1] : -1
    const dn = a > 0 ? vol[a - 1] : -1
    if (up >= dn) acc += vol[++z]
    else acc += vol[--a]
  }
  return { poc: lo + (poc + 0.5) * step, vah: lo + (z + 1) * step, val: lo + a * step, high: hi, low: lo }
}

export function vwap(bars) {
  let pv = 0
  let v = 0
  for (const b of bars) {
    pv += ((b.high + b.low + b.close) / 3) * b.volume
    v += b.volume
  }
  return v > 0 ? pv / v : null
}

/** Data da sessão a que as plays dizem respeito: depois das 18:00 ET já é a do dia seguinte. */
export function sessionDate(nowMs) {
  return nyClock(nowMs + 6 * 3600 * 1000).date
}

/** Separa barras intradiárias em PD RTH, overnight e RTH de hoje. */
export function splitSessions(bars, nowMs) {
  const today = sessionDate(nowMs)
  const tagged = bars.map((b) => ({ ...b, ny: nyClock(b.time * 1000) }))
  const rthDates = [...new Set(tagged.filter((b) => b.ny.minutes >= RTH_OPEN && b.ny.minutes < RTH_CLOSE && b.ny.weekday % 6 !== 0).map((b) => b.ny.date))].sort()
  const pdDate = rthDates.filter((d) => d < today).at(-1) ?? null
  const isRth = (b) => b.ny.minutes >= RTH_OPEN && b.ny.minutes < RTH_CLOSE
  const pd = pdDate ? tagged.filter((b) => b.ny.date === pdDate && isRth(b)) : []
  const pdEnd = pd.length ? pd.at(-1).time : null
  const on = pdEnd ? tagged.filter((b) => b.time > pdEnd && (b.ny.date < today || b.ny.minutes < RTH_OPEN)) : []
  const rth = tagged.filter((b) => b.ny.date === today && isRth(b))
  return { today, pdDate, pd, on, rth }
}

export function atr(daily, n = 14) {
  if (daily.length < n + 1) return null
  const trs = []
  for (let i = daily.length - n; i < daily.length; i++) {
    const c = daily[i]
    const pc = daily[i - 1].close
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc)))
  }
  return trs.reduce((s, v) => s + v, 0) / n
}

const rngPct = (c) => 100 * Math.log(c.high / c.low)

/**
 * Amplitude esperada (%) para a sessão de hoje. `daily` e `vixDaily` só com dias < hoje.
 * A constante é recalibrada (média dos resíduos com os coeficientes do paper) e o nível
 * usa o fator de smearing de Duan, como no Wooldridge 6.4.
 */
export function expectedRange(daily, vixDaily, { neg, weekday }) {
  const vixByDate = new Map(vixDaily.map((v) => [v.date, v.close]))
  const { neg: dNeg, lnVix: bVix, lnRngLag: bLag } = PAPER.m3
  const resid = []
  for (let i = Math.max(1, daily.length - 250); i < daily.length; i++) {
    const vix = vixByDate.get(daily[i - 1].date)
    const r = rngPct(daily[i])
    const rl = rngPct(daily[i - 1])
    if (!vix || !(r > 0) || !(rl > 0)) continue
    resid.push(Math.log(r) - bVix * Math.log(vix) - bLag * Math.log(rl))
  }
  if (resid.length < 60) return null
  const a = resid.reduce((s, v) => s + v, 0) / resid.length
  const smear = resid.reduce((s, v) => s + Math.exp(v - a), 0) / resid.length
  const last = daily.at(-1)
  const vixLast = vixDaily.at(-1)?.close
  if (!vixLast) return null
  const dow = weekday === 1 || weekday === 5 ? PAPER.monFri : 1
  const pct = Math.exp(a + dNeg * (neg ? 1 : 0) + bVix * Math.log(vixLast) + bLag * Math.log(rngPct(last))) * smear * dow
  const last20 = daily.slice(-20).map(rngPct).sort((x, y) => x - y)
  const median20 = last20[Math.floor(last20.length / 2)]
  return { pct, median20, vix: vixLast, rngLag: rngPct(last), n: resid.length }
}

export function bigMoveProb({ neg, vix, absRetLag }) {
  const L = PAPER.logitBig
  const z = L.c + L.neg * (neg ? 1 : 0) + L.lnVix * Math.log(vix) + L.absRetLag * absRetLag
  return 1 / (1 + Math.exp(-z))
}

function windowStatus(nowMs, today) {
  const c = nyClock(nowMs)
  if (c.date < today || c.minutes < RTH_OPEN) return 'pre'
  if (c.minutes < WINDOW_END) return 'open'
  return 'closed'
}

/**
 * Constrói as plays. `gex` vem do buildCore (pontos do índice).
 */
export function buildPlays({ asset, price, gex, intraday, daily, vixDaily, nowMs = Date.now() }) {
  const pv = POINT_VALUE[asset]
  const sess = splitSessions(intraday, nowMs)
  const prior = daily.filter((d) => d.date < sess.today)
  const vixPrior = vixDaily.filter((d) => d.date < sess.today)
  const a = atr(prior)
  const k = a ? a * PAPER.kAtr : null
  const neg = gex.total_b != null ? gex.total_b < 0 : false
  const weekday = new Date(`${sess.today}T12:00:00Z`).getUTCDay()

  const er = prior.length > 30 ? expectedRange(prior, vixPrior, { neg, weekday }) : null
  const refPrice = prior.at(-1)?.close ?? price
  const rangePts = er ? (er.pct / 100) * refPrice : null
  const lastRet = prior.length > 1 ? 100 * Math.log(prior.at(-1).close / prior.at(-2).close) : 0
  const pBig = asset === 'NQ' && er ? bigMoveProb({ neg, vix: er.vix, absRetLag: Math.abs(lastRet) }) : null

  const pdProfile = volumeProfile(sess.pd)
  const onProfile = volumeProfile(sess.on)
  const vw = sess.rth.length ? vwap(sess.rth) : null
  const onHigh = sess.on.length ? Math.max(...sess.on.map((b) => b.high)) : null
  const onLow = sess.on.length ? Math.min(...sess.on.map((b) => b.low)) : null
  const pdClose = sess.pd.at(-1)?.close ?? null

  const vp = {
    pd_poc: pdProfile?.poc ?? null,
    pd_vah: pdProfile?.vah ?? null,
    pd_val: pdProfile?.val ?? null,
    on_poc: onProfile?.poc ?? null,
    vwap: vw,
  }
  const gexLevels = [
    ['Call Wall', gex.call_wall],
    ['Put Wall', gex.put_wall],
    ['Gamma Wall 0DTE', gex.gamma_wall_0dte],
    ['Zero-gamma', gex.zero_gamma],
  ].filter(([, v]) => v != null)

  // limites da amplitude esperada, centrados na abertura RTH (ou no preço antes dela)
  const anchor = sess.rth[0]?.open ?? price
  const expHigh = rangePts && anchor ? anchor + rangePts / 2 : null
  const expLow = rangePts && anchor ? anchor - rangePts / 2 : null
  const allZones = [
    ...(expHigh ? [{ name: 'Topo amplitude esperada', price: expHigh }, { name: 'Fundo amplitude esperada', price: expLow }] : []),
    ...Object.entries(vp)
      .filter(([, v]) => v != null)
      .map(([key, v]) => ({ name: PAPER.levels[key].label, price: v })),
    ...gexLevels.map(([name, v]) => ({ name, price: v })),
  ]

  const plays = []
  if (k && price) {
    const stopPts = k * (neg ? 2 : 1)
    const contracts = Math.max(1, Math.floor(RISK_USD / (stopPts * pv)))
    // níveis negociáveis; dois níveis a menos de k/2 juntam-se numa só play (o de maior edge manda)
    const cands = Object.entries(vp)
      .filter(([key, v]) => PAPER.levels[key].tradable && v != null)
      .sort((x, y) => PAPER.levels[y[0]].p - PAPER.levels[x[0]].p)
    const merged = []
    for (const [key, v] of cands) {
      const near = merged.find((m) => Math.abs(m.price - v) <= k / 2)
      if (near) near.also.push(PAPER.levels[key].label)
      else merged.push({ key, price: v, also: [] })
    }
    for (const { key, price: lvl, also } of merged) {
      const meta = { ...PAPER.levels[key], label: [PAPER.levels[key].label, ...also].join(' + ') }
      const dist = lvl - price
      if (Math.abs(dist) < k * 0.25) continue // já está em cima do nível: o 1.º toque já aconteceu
      const below = dist < 0
      const confl = gexLevels.filter(([, v]) => Math.abs(v - lvl) <= k).map(([n]) => n)
      // em gamma positivo: fade do 1.º toque; em gamma negativo: quebra + reteste
      const fade = !neg
      const side = fade ? (below ? 'long' : 'short') : below ? 'short' : 'long'
      const dir = side === 'long' ? 1 : -1
      const entry = lvl
      const stop = entry - dir * stopPts
      const tp1 = entry + dir * k * (neg ? 2 : 1)
      const beyond = allZones
        .filter((z) => (dir > 0 ? z.price > tp1 + k * 0.25 : z.price < tp1 - k * 0.25))
        .sort((x, y) => dir * (x.price - y.price))[0]
      const tp2 = beyond ? beyond : null
      const distAtr = a ? Math.abs(dist) / a : null
      const reachable = rangePts ? Math.abs(dist) <= rangePts * 0.6 : true
      const p = meta.p
      plays.push({
        id: `${asset}-${key}`,
        level: meta.label,
        grade: confl.length && meta.grade === 'B' ? 'A' : meta.grade,
        type: fade ? 'fade 1.º toque' : 'quebra + reteste',
        side,
        trigger: fade
          ? `1.º toque em ${fmt(lvl)} entre 9:30 e 11:30 ET, vindo de ${below ? 'cima' : 'baixo'}`
          : `preço atravessa ${fmt(lvl)} em ≥ ${fmt(k)} pts e volta a ${fmt(lvl)} (reteste) até às 11:30 ET`,
        entry: round(entry, 2),
        stop: round(stop, 2),
        tp1: round(tp1, 2),
        tp2: tp2 ? round(tp2.price, 2) : null,
        tp2_name: tp2?.name ?? null,
        stop_pts: round(stopPts, 1),
        contracts,
        micro: MICRO[asset],
        risk_usd: round(contracts * stopPts * pv, 0),
        p_reaction: p,
        ev_r: round(2 * p - 1, 2),
        edge_vs_placebo_pp: round((p - PAPER.placebo) * 100, 1),
        confluence: confl,
        dist_pts: round(dist, 1),
        dist_atr: round(distAtr, 2),
        reachable,
        caveat: neg ? 'Gamma negativo: o edge dos níveis não ficou demonstrado (8 sessões); stop 2k, metade do tamanho.' : null,
      })
    }
  }
  const gradeRank = { A: 0, B: 1 }
  plays.sort((x, y) => gradeRank[x.grade] - gradeRank[y.grade] || Number(y.reachable) - Number(x.reachable) || Math.abs(x.dist_pts) - Math.abs(y.dist_pts))

  const expansion = er ? er.pct > er.median20 : null
  const bias = {
    regime: neg ? 'gamma negativo' : 'gamma positivo',
    expected_range_pct: er ? round(er.pct, 2) : null,
    expected_range_pts: rangePts ? round(rangePts, 0) : null,
    median20_pct: er ? round(er.median20, 2) : null,
    call: expansion == null ? null : expansion ? 'amplitude ACIMA da mediana 20d' : 'amplitude ABAIXO da mediana 20d',
    p_big_move: pBig != null ? round(pBig, 3) : null,
    sizing: neg ? 'metade dos contratos (stop 2k)' : 'tamanho normal (stop 1k)',
    approach: neg ? 'esperar quebra + reteste; não fazer fade do 1.º toque' : 'fade do 1.º toque nos POCs; VAL/VWAP só como informação',
    expected_high: round(expHigh, 0),
    expected_low: round(expLow, 0),
    anchor: sess.rth.length ? 'abertura RTH' : 'preço atual (pré-abertura)',
    pd_close: round(pdClose, 2),
    gap_pts: pdClose != null && price ? round(price - pdClose, 1) : null,
    on_range: onHigh != null ? [round(onLow, 2), round(onHigh, 2)] : null,
  }

  return {
    asset,
    session: sess.today,
    pd_session: sess.pdDate,
    window: windowStatus(nowMs, sess.today),
    as_of_utc: new Date(nowMs).toISOString().slice(0, 19) + 'Z',
    price: round(price, 2),
    atr14: round(a, 1),
    k: round(k, 1),
    levels: Object.fromEntries(Object.entries(vp).map(([kk, v]) => [kk, round(v, 2)])),
    gex_levels: Object.fromEntries(gexLevels.map(([n, v]) => [n, v])),
    gex_total_b: gex.total_b,
    bias,
    plays: plays.slice(0, 5),
    risk_usd: RISK_USD,
  }
}

function fmt(v) {
  return Math.round(v).toLocaleString('pt-PT')
}

/** Barras diárias Yahoo -> {date, high, low, close} pela data de NY. */
export function dailyBars(candles) {
  return candles.map((c) => ({ date: nyClock(c.time * 1000).date, open: c.open, high: c.high, low: c.low, close: c.close }))
}
