// One handler for every ETF-proxied index: ?view=vol for the vol data,
// otherwise levels/exposures. Source: Cboe delayed ETF chain (15 min),
// the futures from Yahoo for the ratio, VIX for context.

import { fetchChain, fetchQuote, parseChain } from './cboe.js'
import { optional, round, sendError, sendJson } from './http.js'
import { buildCore, buildVol } from './nq-analytics.js'
import { fetchChart } from './yahoo.js'

async function fetchVix() {
  const q = (await fetchQuote('_VIX'))?.data
  if (!q?.current_price) return null
  return { value: round(q.current_price, 2), changePct: round(q.price_change_percent, 1) }
}

export function indexHandler(cfg, futuresSymbol) {
  return async function handler(req, res) {
    try {
      const view = new URL(req.url, 'http://x').searchParams.get('view')
      if (view === 'vol') {
        const chain = parseChain(await fetchChain(cfg.etf))
        return sendJson(res, buildVol(chain), { sMaxAge: 180, swr: 900 })
      }
      const [chainJson, fut, vix] = await Promise.all([fetchChain(cfg.etf), optional(fetchChart(futuresSymbol, '5d', '5m')), optional(fetchVix())])
      const chain = parseChain(chainJson)
      if (!chain.spot || chain.rows.length < 200) throw new Error(`Cadeia ${cfg.etf} incompleta na Cboe`)
      sendJson(res, buildCore(chain, { nqCandles: fut?.candles, nqLast: fut?.last, vix }, cfg))
    } catch (err) {
      sendError(res, err)
    }
  }
}
