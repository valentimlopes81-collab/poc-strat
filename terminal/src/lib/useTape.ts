import { useEffect, useMemo, useRef, useState } from 'react'
import { MINUTE, addToMinutes, addToPrices, minuteOf, parseHyperliquid, parseOkx, qqqFactor, type FlowByMinute, type FlowByPrice, type MinuteBar, type TapeTrade } from './tape'
import type { CandlesResp } from '../api'
import { nyNow } from './time'
import { useLive } from './useLive'

const COIN = 'xyz:XYZ100'
const STORE = 'tape'
const RETRY_MS = 4000
const OKX_MS = 5000

type Saved = { day: string; minutes: FlowByMinute; prices: FlowByPrice; covered: Record<number, boolean> }
export interface Tape {
  /** when this reading was painted, epoch ms */
  at: number
  bars: MinuteBar[]
  minutes: FlowByMinute
  prices: FlowByPrice
  /** minutes heard from start to end */
  covered: Record<number, boolean>
  feeds: { hyperliquid: boolean; okx: boolean }
}

type RawCandle = { t: number; o: string; h: string; l: string; c: string }
const toBar = (c: RawCandle): MinuteBar => ({ t: c.t, open: +c.o, high: +c.h, low: +c.l, close: +c.c })

const empty = (day: string): Saved => ({ day, minutes: {}, prices: {}, covered: {} })

function load(day: string): Saved {
  try {
    const s = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as Saved | null
    if (s?.day === day && s.covered) return s
  } catch {
    // a damaged copy only costs the flow seen before the reload
  }
  return empty(day)
}

/** WebSocket that comes back by itself. Returns the function that closes it for good. */
function connect(url: string, subs: unknown[], ping: string, onUp: (up: boolean) => void, onMessage: (msg: unknown) => void) {
  let ws: WebSocket | null = null
  let done = false
  let retry: ReturnType<typeof setTimeout> | undefined
  const open = () => {
    ws = new WebSocket(url)
    ws.onopen = () => {
      onUp(true)
      for (const s of subs) ws?.send(JSON.stringify(s))
    }
    ws.onmessage = (e) => {
      try {
        onMessage(JSON.parse(String(e.data)))
      } catch {
        // "pong" and other non-JSON keepalives
      }
    }
    ws.onclose = () => {
      onUp(false)
      if (!done) retry = setTimeout(open, RETRY_MS)
    }
  }
  open()
  const beat = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send(ping), 20_000)
  return () => {
    done = true
    clearInterval(beat)
    clearTimeout(retry)
    ws?.close()
  }
}

/**
 * Live tape, repainted once a second, with the factor that turns the perpetual's price
 * into QQQ. Volume by price only counts trades that arrive once that factor is known.
 */
export function useTape(): { tape: Tape; factor: number | null } {
  const [tape, setTape] = useState<Tape>(() => ({ at: Date.now(), bars: [], ...pick(load(nyNow(Date.now()).date)), feeds: { hyperliquid: false, okx: false } }))
  const qqq = useLive<CandlesResp>('/api/candles?symbol=qqq&tf=1m')
  const factor = useMemo(() => qqqFactor(tape.bars, qqq.data?.candles ?? []), [tape.bars, qqq.data])
  const factorRef = useRef(factor)
  useEffect(() => {
    factorRef.current = factor
  }, [factor])

  useEffect(() => {
    let saved = load(nyNow(Date.now()).date)
    const bars = new Map<number, MinuteBar>()
    const feeds = { hyperliquid: false, okx: false }
    let lastPx: number | null = null
    let queue: TapeTrade[] = []
    let dirty = false
    let cancelled = false
    // the server replays recent trades on (re)connection: older or known ones don't count
    const started = Date.now()
    const seen = new Set<string>()
    // the main feed has been up without a break since then
    let upSince: number | null = null
    let checked = minuteOf(started)

    const take = (trades: TapeTrade[]) => {
      const fresh = trades.filter((t) => t.time >= started && !seen.has(t.id))
      if (!fresh.length) return
      for (const t of fresh) seen.add(t.id)
      queue.push(...fresh)
      const f = factorRef.current
      if (f && lastPx) {
        const bucket = (Math.round(lastPx * f * 2) / 2).toFixed(1)
        for (const t of fresh) saved = { ...saved, prices: addToPrices(saved.prices, bucket, t.usd) }
      }
      dirty = true
    }

    const markCovered = () => {
      const now = minuteOf(Date.now())
      const covered = { ...saved.covered }
      for (; checked < now; checked += MINUTE) if (upSince != null && upSince <= checked) covered[checked] = true
      saved = { ...saved, covered }
    }

    const backfill = async () => {
      try {
        const now = Date.now()
        const res = await fetch('https://api.hyperliquid.xyz/info', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'candleSnapshot', req: { coin: COIN, interval: '1m', startTime: now - 8 * 3600_000, endTime: now } }),
        })
        const rows = (await res.json()) as RawCandle[]
        if (cancelled || !Array.isArray(rows)) return
        for (const c of rows) if (!bars.has(c.t)) bars.set(c.t, toBar(c))
        dirty = true
      } catch {
        // the live candles still arrive; levels then only see the session from here on
      }
    }

    const closeHl = connect(
      'wss://api.hyperliquid.xyz/ws',
      [
        { method: 'subscribe', subscription: { type: 'trades', coin: COIN } },
        { method: 'subscribe', subscription: { type: 'candle', coin: COIN, interval: '1m' } },
      ],
      '{"method":"ping"}',
      (up) => {
        feeds.hyperliquid = up
        markCovered()
        upSince = up ? Date.now() : null
        dirty = true
        if (up) backfill()
      },
      (msg) => {
        const m = msg as { channel?: string; data?: RawCandle }
        if (m.channel === 'candle' && m.data) {
          bars.set(m.data.t, toBar(m.data))
          dirty = true
          return
        }
        const trades = parseHyperliquid(msg)
        if (trades.length) lastPx = trades[trades.length - 1].px
        take(trades)
      },
    )
    const pollOkx = async () => {
      try {
        const res = await fetch('https://www.okx.com/api/v5/market/trades?instId=QQQ-USDT-SWAP&limit=500')
        const trades = parseOkx(await res.json())
        if (cancelled) return
        feeds.okx = trades.length > 0
        take(trades)
      } catch {
        feeds.okx = false
      }
    }
    pollOkx()
    const okx = setInterval(pollOkx, OKX_MS)

    const paint = setInterval(() => {
      if (minuteOf(Date.now()) > checked) dirty = true
      if (!dirty) return
      dirty = false
      const day = nyNow(Date.now()).date
      if (saved.day !== day) saved = empty(day)
      markCovered()
      saved = { ...saved, minutes: addToMinutes(saved.minutes, queue) }
      queue = []
      try {
        sessionStorage.setItem(STORE, JSON.stringify(saved))
      } catch {
        // storage full or blocked: the panel still works until the reload
      }
      setTape({ at: Date.now(), bars: [...bars.values()].sort((a, b) => a.t - b.t), ...pick(saved), feeds: { ...feeds } })
    }, 1000)

    return () => {
      cancelled = true
      clearInterval(paint)
      closeHl()
      clearInterval(okx)
    }
  }, [])

  return { tape, factor }
}

const pick = ({ minutes, prices, covered }: Saved) => ({ minutes, prices, covered })
