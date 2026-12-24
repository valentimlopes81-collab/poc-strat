// Records the order flow of the Nasdaq-100 perpetuals (Hyperliquid, OKX): aggressive
// buys and sells in $ per minute, written every minute to <dir>/qqq_<date>.json as
// { minutes: { <epoch ms>: [buy, sell] } }, with only the minutes heard in full.
// Runs until 16:05 New York next to the intraday GitHub loop. Writes outside the repo
// because the loop rebases it; the loop copies the file in before each commit.
//
// Usage: node scripts/tape.mjs <dir> [minutes to run]

import fs from 'node:fs'
import path from 'node:path'
import { nyClock, nyDateStr } from '../api/_lib/time.js'

const [dir = 'public/data/tape', limit] = process.argv.slice(2)
const started = Date.now()
const day = nyDateStr(started)
const file = path.join(dir, `qqq_${day}.json`)
const minuteOf = (ms) => Math.floor(ms / 60_000) * 60_000

const minutes = {}
for (const saved of [file, `public/data/tape/qqq_${day}.json`]) {
  try {
    Object.assign(minutes, JSON.parse(fs.readFileSync(saved, 'utf8')).minutes)
  } catch {
    // nothing recorded there yet
  }
}

const seen = new Set()
const open = {}
let upSince = null
let last = started

function take(trades) {
  for (const t of trades) {
    if (t.time < started || seen.has(t.id) || !Number.isFinite(t.usd)) continue
    seen.add(t.id)
    const m = (open[minuteOf(t.time)] ??= [0, 0])
    m[t.buy ? 0 : 1] += t.usd
  }
}

function connect() {
  const ws = new WebSocket('wss://api.hyperliquid.xyz/ws')
  const beat = setInterval(() => {
    // a silent socket is a dead one: this market trades every few seconds
    if (Date.now() - last > 60_000) ws.close()
    else if (ws.readyState === WebSocket.OPEN) ws.send('{"method":"ping"}')
  }, 20_000)
  ws.onopen = () => {
    last = Date.now()
    upSince = last
    ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin: 'xyz:XYZ100' } }))
  }
  ws.onmessage = (e) => {
    last = Date.now()
    const m = JSON.parse(e.data)
    if (m.channel === 'trades') take(m.data.map((d) => ({ id: `h${d.tid}`, time: d.time, buy: d.side === 'B', usd: d.px * d.sz })))
  }
  ws.onerror = (e) => console.log('hyperliquid:', e.message ?? 'erro')
  ws.onclose = () => {
    clearInterval(beat)
    upSince = null
    last = Date.now()
    setTimeout(connect, 4000)
  }
}

let okxUp = null
async function pollOkx() {
  try {
    const res = await fetch('https://www.okx.com/api/v5/market/trades?instId=QQQ-USDT-SWAP&limit=500', { signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw new Error(String(res.status))
    take((await res.json()).data.map((d) => ({ id: `o${d.tradeId}`, time: +d.ts, buy: d.side === 'buy', usd: d.px * d.sz })))
    if (okxUp !== true) console.log('okx: ligado')
    okxUp = true
  } catch (err) {
    if (okxUp !== false) console.log('okx:', err.message)
    okxUp = false
  }
}

connect()
pollOkx()
setInterval(pollOkx, 5000)

let checked = minuteOf(started)
setInterval(() => {
  // a few seconds of slack for the last trades of the minute to arrive
  const done = minuteOf(Date.now() - 8000)
  if (done > checked) {
    for (; checked < done; checked += 60_000) {
      const m = open[checked] ?? [0, 0]
      if (upSince != null && upSince <= checked) minutes[checked] = m.map(Math.round)
      delete open[checked]
    }
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ day, updated_utc: new Date().toISOString(), source: okxUp ? 'hyperliquid+okx' : 'hyperliquid', minutes }))
  }
  const over = limit ? Date.now() - started > limit * 60_000 : nyClock(Date.now()).minutes >= 16 * 60 + 5
  if (over) {
    console.log(`tape: ${Object.keys(minutes).length} minutos gravados, okx ${okxUp ? 'sim' : 'não'}`)
    process.exit(0)
  }
}, 1000)
