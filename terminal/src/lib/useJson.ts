import { useEffect, useState } from 'react'
import { fetchData } from './dataSource'

type State<T> =
  | { status: 'loading'; data: null }
  | { status: 'ok'; data: T }
  | { status: 'error'; data: null; message: string }

const REFRESH_MS = 5 * 60_000

/** Loads a repo data file and re-reads it every few minutes while the tab is visible. */
export function useJson<T>(path: string): State<T> {
  const [state, setState] = useState<State<T>>({ status: 'loading', data: null })

  useEffect(() => {
    let cancelled = false
    const load = (initial: boolean) =>
      fetchData<T>(path)
        .then((data) => {
          if (!cancelled) setState({ status: 'ok', data })
        })
        .catch((err) => {
          // a failed refresh keeps what is already on screen
          if (!cancelled && initial) setState({ status: 'error', data: null, message: String(err) })
        })
    load(true)
    const timer = setInterval(() => {
      if (!document.hidden) load(false)
    }, REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [path])

  return state
}

export function fmtUsd(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  const sign = v < 0 ? '-' : ''
  return sign + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function fmtAgo(iso: string | undefined): string {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  const mins = Math.round((Date.now() - then) / 60000)
  if (Number.isNaN(mins)) return ''
  if (mins < 1) return 'agora mesmo'
  if (mins < 60) return `${mins} min atrás`
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h atrás`
  return `${Math.round(mins / 1440)}d atrás`
}

export function fmtCompact(v: number): string {
  const abs = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`
  return `${sign}${abs.toFixed(0)}`
}
