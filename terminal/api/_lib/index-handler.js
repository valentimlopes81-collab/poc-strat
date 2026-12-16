// One handler for every ETF-proxied index: ?view=vol for the vol data,
// otherwise levels/exposures. Chain from Cboe (15 min delayed), or from
// Nasdaq when Cboe refuses; futures from Yahoo for the ratio; VIX for context.

import { fetchChain, fetchQuote, parseChain } from './cboe.js'
import { optional, round, sendError, sendJson } from './http.js'
import { fetchNasdaqChain, parseNasdaqChain } from './nasdaq.js'
import { buildCore, buildVol } from './nq-analytics.js'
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
      const [{ chain, source }, fut, vix] = await Promise.all([fetchEtfChain(cfg.etf), optional(fetchChart(futuresSymbol, '5d', '5m')), optional(fetchVix())])
      const core = buildCore(chain, { nqCandles: fut?.candles, nqLast: fut?.last, vix }, cfg)
      core.meta.source = source
      sendJson(res, core)
    } catch (err) {
      sendError(res, err)
    }
  }
}
