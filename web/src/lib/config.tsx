import { PathSkeleton } from '../components/Skeleton'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'

export type CityConfig = {
  id: number; slug: string; name: string; province: string | null; app_name: string
  office: { name: string; short_name: string; phone: string | null; email: string | null; address: string | null }
  logo_url: string | null; primary_color: string
  map: { center: [number, number]; zoom: number; style_url: string; dark_style_url: string; attribution: string }
  emergency_contacts: { label: string; number: string }[]
  driver_requirements: string[]
  barangays: { id: number; name: string }[]
  booking: { accept_timeout_seconds: number; location_interval_seconds: number; location_stale_seconds: number; sos_cancel_window_seconds: number; operating_hours: [string, string] | null }
  fare: { display: boolean; base: number; base_km: number; per_km: number; currency: string; note: string; discount_pct?: number; max_passengers?: number; stop_fee?: number; pool_discount_pct?: number }
  ads_enabled: boolean
  store_types?: string[]
  rides?: { schedule: { enabled: boolean; min_lead_minutes: number; max_days: number }; max_stops: number; pool: boolean; pickup_fee?: { max: number; step: number; min_distance_m: number; answer_seconds: number } | null }
}

export type Party = { regular: number; discounted: number }

/** Per-head fare for a distance; mirrors BookingService::fare on the server. */
export function fareFor(f: CityConfig['fare'], meters: number, party: Party) {
  const perHead = Math.round(f.base + Math.max(0, meters / 1000 - f.base_km) * f.per_km)
  const discountedHead = perHead * (1 - (f.discount_pct ?? 0) / 100)
  return { perHead, discountedHead, total: Math.round(party.regular * perHead + party.discounted * discountedHead) }
}
export type AppConfig = { platform: { name: string; env: string; google_client_id?: string | null; support?: { kind: string; name: string | null; number: string }[] }; city: CityConfig }

const Ctx = createContext<AppConfig | null>(null)

function hexToRgb(hex: string) {
  const n = parseInt(hex.replace('#', ''), 16)
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`
}

// City settings are public. Keep the last copy so the app opens instantly next time (the phone apps
// especially), then refresh it in the background.
const CACHE = 'klik.config'
const apply = (c: AppConfig) => {
  // City branding: brand colour drives every brand-* utility.
  document.documentElement.style.setProperty('--brand', hexToRgb(c.city.primary_color))
  document.title = c.city.app_name
}

export function ConfigProvider({ children }: { children: ReactNode }) {
  const city = new URLSearchParams(location.search).get('city') || localStorage.getItem('trisakay.city') || ''
  const [cfg, setCfg] = useState<AppConfig | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CACHE) || 'null') as { city: string; cfg: AppConfig } | null
      if (saved && saved.city === city && saved.cfg?.city) { apply(saved.cfg); return saved.cfg }
    } catch { /* ignore a damaged copy */ }
    return null
  })
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    api<AppConfig>(`/config${city ? `?city=${encodeURIComponent(city)}` : ''}`)
      .then((c) => {
        setCfg(c)
        apply(c)
        try { localStorage.setItem(CACHE, JSON.stringify({ city, cfg: c })) } catch { /* storage full: fine */ }
      })
      .catch((e) => { if (!cfg) setErr(e.message) })   // with a saved copy, keep working
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="grid h-full place-items-center p-6 text-center"><div><p className="text-lg font-bold">Cannot reach the server</p><p className="mt-1 text-ink-3">{err}</p><button className="btn-brand mt-4" onClick={() => location.reload()}>Retry</button></div></div>
  if (!cfg) return <PathSkeleton />
  return <Ctx.Provider value={cfg}>{children}</Ctx.Provider>
}

export function useConfig(): AppConfig {
  const c = useContext(Ctx)
  if (!c) throw new Error('ConfigProvider missing')
  return c
}
