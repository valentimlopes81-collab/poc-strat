// Captures one point of the QQQ 0DTE "net drift" (premium bought − sold, OTM
// calls and puts) and appends it to public/data/flow/qqq_<date>.json.
// Run every minute by the intraday GitHub loop (Nasdaq blocks Vercel's IPs).
//
// Usage: node scripts/flow.mjs [SYMBOL]   (from terminal/)

import fs from 'node:fs'
import path from 'node:path'
import { flowStep } from '../api/_lib/flow.js'
import { fetchNasdaqChain, nasdaqGroups } from '../api/_lib/nasdaq.js'
import { nyClock, nyDateStr } from '../api/_lib/time.js'
import { fetchChart } from '../api/_lib/yahoo.js'

const symbol = (process.argv[2] ?? 'QQQ').toUpperCase()
const now = Date.now()
const day = nyDateStr(now)
const { minutes } = nyClock(now)
const hhmm = Math.floor(minutes / 60) * 100 + (minutes % 60)
// 9:29 so the pre-open baseline (volume 0) is taken; nothing to add after 16:05
if (hhmm < 929 || hhmm > 1605) {
  console.log(`flow: fora da sessão (${hhmm} ET)`)
  process.exit(0)
}

const root = path.resolve(import.meta.dirname, '..')
const dir = path.join(root, 'public/data/flow')
const file = path.join(dir, `${symbol.toLowerCase()}_${day}.json`)
fs.mkdirSync(dir, { recursive: true })
let state = null
try {
  state = JSON.parse(fs.readFileSync(file, 'utf8'))
} catch {
  // first point of the day
}

const json = await fetchNasdaqChain(symbol, now, 0)
const group = nasdaqGroups(json, now).find((g) => g.expiry === day) ?? nasdaqGroups(json, now)[0]
if (!group?.quotes.length) throw new Error('cadeia vazia')

// the Nasdaq "last trade" lags; the 1m candle is the current price
let spot = null
try {
  const chart = await fetchChart(symbol, '1d', '1m')
  spot = chart?.candles?.at(-1)?.close ?? null
} catch {
  // fall back below
}
if (!spot) {
  const m2 = /\$([\d,.]+)/.exec(json?.data?.lastTrade ?? '')
  spot = m2 ? Number(m2[1].replace(/,/g, '')) : null
}
if (!spot) throw new Error('sem preço do subjacente')

const next = flowStep(state, group.quotes, spot, Math.floor(now / 1000))
const out = { symbol, expiry: group.expiry, updated_utc: new Date(now).toISOString(), method: 'aproximação: ΔV × último × sinal no spread (OTM)', ...next }
fs.writeFileSync(file, JSON.stringify(out))
// pointer so the site can find today's file without knowing the date
// and offer the earlier sessions in its date picker
const prefix = `${symbol.toLowerCase()}_`
const days = fs
  .readdirSync(dir)
  .map((f) => (f.startsWith(prefix) ? /_(\d{4}-\d{2}-\d{2})\.json$/.exec(f)?.[1] : null))
  .filter(Boolean)
  .sort()
fs.writeFileSync(path.join(dir, `${prefix}latest.json`), JSON.stringify({ file: `/data/flow/${path.basename(file)}`, day, days }))
const p = out.points.at(-1)
console.log(p ? `flow ${symbol} ${hhmm} ET · spot ${p.spot} · calls ${p.call} · puts ${p.put} · netVol ${p.netVol}` : `flow ${symbol}: linha de base (${group.quotes.length} strikes)`)
