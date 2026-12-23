// One handler for every ETF-proxied index: ?view=vol for the vol data,
// otherwise levels/exposures. Chain from Cboe (15 min delayed), or from
// Nasdaq when Cboe refuses; futures from Yahoo for the ratio; VIX for context.

import { fetchChain, fetchQuote, parseChain } from './cboe.js'
import { optional, round, sendError, sendJson } from './http.js'
import { fetchNasdaqChain, parseNasdaqChain } from './nasdaq.js'
import { buildCore, buildVol } from './nq-analytics.js'
import { buildPlays, dailyBars, fillMissingDays } from './plays.js'
import { fetchChart } from './yahoo.js'

const MIN_ROWS = 200

async function fetchVix() {
  const q = optional(fetchQuote('_VIX').then((j) => j?.data))
  const cboe = await q
  if (cboe?.current_price) return { value: round(cboe.current_price, 2), changePct: round(cboe.price_change_percent, 1) }
  const y = await fetchChart('^VIX', '1d', '5m')
  if (!y.last) return null
  return { value: round(y.last, 2), changePct: y.prevClose ? round((y.last / y.prevClose - 1) * 100, 1) : null }
}

async function fetchEtfChain(etf) {
  let cboeError = null
  try {
    const chain = parseChain(await fetchChain(etf))
    if (chain.spot && chain.rows.length >= MIN_ROWS) return { chain, source: 'cboe' }
    cboeError = new Error(`Cadeia ${etf} incompleta na Cboe`)
  } catch (err) {
    cboeError = err
  }
  try {
    const [json, etfChart] = await Promise.all([fetchNasdaqChain(etf), optional(fetchChart(etf, '1d', '5m'))])
    const chain = parseNasdaqChain(json)
    chain.prevClose = etfChart?.prevClose ?? null
    // velas do ETF (com pré/pós-mercado) para alinhar o rácio com os futuros: o spot da
    // paridade put-call da Nasdaq fica preso ao fecho e chegou a desviar ~4 QQQ antes da abertura
    chain.etfCandles = etfChart?.candles ?? null
    if (chain.spot && chain.rows.length >= MIN_ROWS) return { chain, source: 'nasdaq' }
    throw new Error(`Cadeia ${etf} incompleta na Nasdaq`)
  } catch (err) {
    throw new Error(`${etf}: Cboe (${cboeError.message}) e Nasdaq (${err.message}) falharam`)
  }
}

export function indexHandler(cfg, futuresSymbol) {
  return async function handler(req, res) {
    try {
      const view = new URL(req.url, 'http://x').searchParams.get('view')
      if (view === 'vol') {
        const { chain, source } = await fetchEtfChain(cfg.etf)
        return sendJson(res, { ...buildVol(chain), source }, { sMaxAge: 180, swr: 900 })
      }
      if (view === 'plays') {
        const [{ chain, source }, fut, futDaily, vixDaily, vix, vix5m] = await Promise.all([
          fetchEtfChain(cfg.etf),
          fetchChart(futuresSymbol, '5d', '5m'),
          fetchChart(futuresSymbol, '2y', '1d'),
          fetchChart('^VIX', '2y', '1d'),
          optional(fetchVix()),
          optional(fetchChart('^VIX', '5d', '5m')),
        ])
        const core = buildCore(chain, { nqCandles: fut.candles, nqLast: fut.last, vix }, cfg)
        const L = core.level
        const plays = buildPlays({
          asset: cfg.asset,
          price: fut.last,
          gex: {
            total_b: L.gex_total_b,
            ratio: core.meta.ratio,
            etf: cfg.etf,
            strikes: {
              gamma_wall_0dte: core.zero_dte?.gamma_wall_qqq ?? null,
              call_res_0dte: core.zero_dte?.call_resistance_qqq ?? null,
              put_sup_0dte: core.zero_dte?.put_support_qqq ?? null,
              call_wall: L.call_wall_qqq,
              put_wall: L.put_wall_qqq,
              zero_gamma: L.zero_gamma_qqq,
            },
          },
          intraday: fut.candles,
          daily: dailyBars(futDaily.candles),
          vixDaily: fillMissingDays(dailyBars(vixDaily.candles), vix5m?.candles),
        })
        return sendJson(res, { ...plays, source, vix: L.vix }, { sMaxAge: 60, swr: 300 })
      }
      const [{ chain, source }, fut, vix] = await Promise.all([fetchEtfChain(cfg.etf), optional(fetchChart(futuresSymbol, '5d', '5m')), optional(fetchVix())])
      const core = buildCore(chain, { nqCandles: fut?.candles, nqLast: fut?.last, vix }, cfg)
      core.meta.source = source
      sendJson(res, core)
    } catch (err) {
      sendError(res, err)
    }
  }
}
