import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Scope } from './api'
import { holdRealtime, isLive, RT_EVENT } from './realtime'

/** Poll an endpoint. Pauses while the tab is hidden; exposes last error so UIs can show "connection lost". */
export function usePoll<T>(path: string | null, intervalMs: number, scope?: Scope) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(true)
  const timer = useRef<number | undefined>(undefined)

  const load = useCallback(async (): Promise<boolean> => {
    if (!path) return true
    try {
      const d = await api<T>(path, { scope })
      setData(d)
      setError(null)
      return true
    } catch (e) {
      setError(e as Error)
      return false
    } finally {
      setLoading(false)
    }
  }, [path, scope])

  useEffect(() => {
    if (!path) return
    let stopped = false
    let fails = 0
    // When the server is busy or down, wait longer each time (up to a minute) instead of hammering it,
    // and spread polls a little so thousands of phones don't all ask in the same second.
    const tick = async () => {
      if (!document.hidden) fails = (await load()) ? 0 : Math.min(fails + 1, 6)
      // While live updates are connected the server nudges us on changes, so the timed check is only a safety net:
      // twice as slow, never past 20 s (or the screen's own interval if that is longer).
      const base = isLive(scope) ? Math.min(intervalMs * 2, Math.max(intervalMs, 20000)) : intervalMs
      const wait = Math.min(base * 2 ** fails, Math.max(base, 60000))
      if (!stopped) timer.current = window.setTimeout(tick, wait * (0.9 + Math.random() * 0.2))
    }
    tick()
    const onVis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', onVis)
    // Live updates: reload at once when the server says something of ours changed (several nudges = one reload).
    let soon: number | undefined
    const onLive = (e: Event) => {
      if ((e as CustomEvent).detail?.scope !== scope || document.hidden) return
      window.clearTimeout(soon); soon = window.setTimeout(load, 250)
    }
    const release = scope ? holdRealtime(scope) : null
    window.addEventListener(RT_EVENT, onLive)
    return () => {
      stopped = true; window.clearTimeout(timer.current); window.clearTimeout(soon); release?.()
      document.removeEventListener('visibilitychange', onVis); window.removeEventListener(RT_EVENT, onLive)
    }
  }, [path, intervalMs, load, scope])

  return { data, error, loading, reload: load, setData }
}

export type Fix = { lat: number; lng: number; accuracy?: number; heading?: number | null; at: number }

export type GeoStatus = 'pending' | 'ok' | 'denied' | 'unavailable' | 'insecure'

/**
 * Watch device GPS.
 * A fast, coarse first fix (cached / network position) puts the user on the map within a second or two,
 * then the high-accuracy watch refines it. Browsers only allow location on https or localhost: on a plain-http
 * address (e.g. a phone opening the PC's LAN IP) the status is 'insecure' so the UI can say exactly why.
 */
export function useGeolocation(enabled = true) {
  const [fix, setFix] = useState<Fix | null>(null)
  const [status, setStatus] = useState<GeoStatus>('pending')
  useEffect(() => {
    if (!enabled) return
    if (!window.isSecureContext) { setStatus('insecure'); return }
    if (!('geolocation' in navigator)) { setStatus('unavailable'); return }
    let precise = false
    const take = (p: GeolocationPosition, isPrecise: boolean) => {
      if (precise && !isPrecise) return // never replace a GPS fix with a coarser one
      precise ||= isPrecise
      setStatus('ok')
      setFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, heading: p.coords.heading, at: Date.now() })
    }
    // A timeout while we already have a position is not a failure; only report errors before the first fix.
    const fail = (e: GeolocationPositionError) => setStatus((s) => (s === 'ok' ? s : e.code === e.PERMISSION_DENIED ? 'denied' : e.code === e.TIMEOUT ? s : 'unavailable'))
    navigator.geolocation.getCurrentPosition((p) => take(p, false), fail, { enableHighAccuracy: false, maximumAge: 120000, timeout: 6000 })
    const id = navigator.geolocation.watchPosition((p) => take(p, true), fail, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 })
    // Still nothing after 25 s (no permission prompt answered, no signal): let the UI offer the map pin instead.
    const t = setTimeout(() => setStatus((s) => (s === 'pending' ? 'unavailable' : s)), 25000)
    return () => { navigator.geolocation.clearWatch(id); clearTimeout(t) }
  }, [enabled])
  return { fix, status, setFix }
}

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), intervalMs); return () => clearInterval(t) }, [intervalMs])
  return now
}
