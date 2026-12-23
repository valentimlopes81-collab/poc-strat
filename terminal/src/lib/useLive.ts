import { useEffect, useRef, useState } from 'react'
import { fetchData } from './dataSource'

export interface LiveState<T> {
  data: T | null
  /** 'live' = fresh from the API, 'snapshot' = last saved copy (API unreachable) */
  source: 'live' | 'snapshot' | null
  fetchedAt: number | null
  error: string | null
}

interface Options {
  /** static copy to show if the API cannot be reached before any live data arrived */
  fallback?: string
  intervalMs?: number
}

// several panels poll the same feed on the same tick: one request serves them all
const recent = new Map<string, { at: number; body: Promise<unknown> }>()
const SHARE_MS = 5000

function shared<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = recent.get(key)
  if (hit && Date.now() - hit.at < SHARE_MS) return hit.body as Promise<T>
  const body = load()
  recent.set(key, { at: Date.now(), body })
  return body
}

async function requestJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? `${res.status} ${res.statusText}`)
  if (body == null) throw new Error('resposta vazia')
  return body as T
}

const getJson = <T,>(url: string) => shared<T>(url, () => requestJson<T>(url))
const getSaved = <T,>(path: string) => shared<T>(`saved:${path}`, () => fetchData<T>(path))

/** when the saved copy was produced, if the payload says so (as_of_utc / generated_at / meta.as_of_utc / level.as_of_utc) */
function savedAt(data: unknown): number | null {
  const d = data as { as_of_utc?: string; generated_at?: string; meta?: { as_of_utc?: string }; level?: { as_of_utc?: string } } | null
  const iso = d?.as_of_utc ?? d?.generated_at ?? d?.meta?.as_of_utc ?? d?.level?.as_of_utc
  const t = iso ? Date.parse(iso) : NaN
  return Number.isFinite(t) && t <= Date.now() ? t : null
}

const LIVE_MAX_AGE_MS = 10 * 60_000
const GIVE_UP_AFTER = 3
const RETRY_EVERY = 5

const EMPTY = { data: null, source: null, fetchedAt: null, error: null }

/** state tagged with the url it belongs to, so a url change shows empty at once instead of the previous feed */
type Keyed<T> = LiveState<T> & { url: string | null }

/**
 * Polls a live endpoint. Pauses while the tab is hidden and refreshes as soon
 * as it becomes visible again. The snapshot is shown at once while the first
 * live request runs. A failed poll keeps the last live data on screen until it
 * is 10 minutes old; after that the snapshot takes over, re-read on every
 * failed poll. An endpoint that keeps failing is only retried every 5th poll.
 */
export function useLive<T>(url: string | null, { fallback, intervalMs = 60_000 }: Options = {}): LiveState<T> {
  const [state, setState] = useState<Keyed<T>>({ ...EMPTY, url })
  const lastOk = useRef(0)

  useEffect(() => {
    lastOk.current = 0
    if (!url) return
    let cancelled = false
    let hasLive = false
    let failures = 0
    let polls = 0
    let lastError: string | null = null

    const showSaved = async () => {
      if (!fallback) return false
      try {
        const data = await getSaved<T>(fallback)
        if (cancelled || hasLive) return true
        setState((s) => ({
          url,
          data,
          source: 'snapshot',
          // a idade mostrada é a da cópia, não a da leitura (senão parecia sempre fresca)
          fetchedAt: savedAt(data) ?? (s.url === url && s.source === 'snapshot' ? s.fetchedAt : Date.now()),
          error: lastError,
        }))
        return true
      } catch {
        return false
      }
    }

    const tick = async () => {
      polls++
      if (failures >= GIVE_UP_AFTER && polls % RETRY_EVERY !== 0) {
        await showSaved()
        return
      }
      try {
        const data = await getJson<T>(url)
        if (cancelled) return
        hasLive = true
        failures = 0
        lastError = null
        lastOk.current = Date.now()
        setState({ url, data, source: 'live', fetchedAt: lastOk.current, error: null })
      } catch (err) {
        if (cancelled) return
        failures++
        const error = err instanceof Error ? err.message : String(err)
        lastError = error
        if (hasLive && fallback && Date.now() - lastOk.current > LIVE_MAX_AGE_MS) hasLive = false
        // sem dados ao vivo: volta a ler a cópia guardada a cada tentativa, porque o job
        // intradiário do GitHub reescreve-a durante a sessão (não fica presa à 1.ª leitura)
        if (!hasLive && (await showSaved())) return
        if (!cancelled) setState((s) => (s.url === url ? { ...s, error } : { ...EMPTY, url, error }))
      }
    }

    showSaved()
    tick()
    const timer = setInterval(() => {
      if (!document.hidden) tick()
    }, intervalMs)
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastOk.current > intervalMs) tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [url, fallback, intervalMs])

  return state.url === url ? state : EMPTY
}
