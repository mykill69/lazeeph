import { useEffect, useRef, useState } from 'react'
import { api } from './api'

export type LatLng = { lat: number; lng: number }
export type Route = { coordinates: [number, number][]; distance_m: number; duration_s: number; approximate: boolean }

export function haversine(a: LatLng, b: LatLng) {
  const R = 6371000, r = Math.PI / 180
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Route between two points via the backend (cached there). Re-fetches at most every refreshMs. */
export function useRoute(from: LatLng | null | undefined, to: LatLng | null | undefined, refreshMs = 0) {
  const [route, setRoute] = useState<Route | null>(null)
  const last = useRef(0)
  const key = from && to ? `${from.lat.toFixed(4)},${from.lng.toFixed(4)}:${to.lat.toFixed(4)},${to.lng.toFixed(4)}` : ''
  useEffect(() => {
    if (!from || !to) { setRoute(null); return }
    if (refreshMs && route && Date.now() - last.current < refreshMs) return
    last.current = Date.now()
    const q = `from_lat=${from.lat}&from_lng=${from.lng}&to_lat=${to.lat}&to_lng=${to.lng}`
    api<any>(`/geo/route?${q}`).then((r) => setRoute({ coordinates: r.geometry.coordinates, distance_m: r.distance_m, duration_s: r.duration_s, approximate: r.approximate })).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return route
}

export async function reverseGeocode(p: LatLng): Promise<string | null> {
  try { return (await api<{ address: string | null }>(`/geo/reverse?lat=${p.lat}&lng=${p.lng}`)).address } catch { return null }
}

/**
 * "Snap to road": GPS is often 10-30 m off (between buildings, under roofs), which draws a vehicle beside the
 * road. If the reported spot is within `maxM` of the route it is driving, draw it on the route instead.
 * Farther away it is probably really off this route (a shortcut, a wrong turn), so the raw spot is kept.
 */
export function snapToRoute<T extends LatLng>(p: T, coords: [number, number][] | undefined, maxM = 40): T {
  if (!coords || coords.length < 2) return p
  const k = Math.cos((p.lat * Math.PI) / 180) * 111320 // metres per degree of longitude here
  const toXY = (lng: number, lat: number) => [(lng - p.lng) * k, (lat - p.lat) * 110540] as const // p is the origin
  let best = Infinity, bx = 0, by = 0
  for (let i = 0; i < coords.length - 1; i++) {
    const [ax, ay] = toXY(coords[i][0], coords[i][1]), [cx, cy] = toXY(coords[i + 1][0], coords[i + 1][1])
    const dx = cx - ax, dy = cy - ay, len = dx * dx + dy * dy
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0 // closest point on this segment to p (0,0)
    const x = ax + t * dx, y = ay + t * dy, d = x * x + y * y
    if (d < best) { best = d; bx = x; by = y }
  }
  if (Math.sqrt(best) > maxM) return p
  return { ...p, lng: p.lng + bx / k, lat: p.lat + by / 110540 }
}
