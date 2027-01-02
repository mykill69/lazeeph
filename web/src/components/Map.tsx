import { useConfig } from '../lib/config'
import { useTheme } from '../lib/theme'
import * as maplibregl from 'maplibre-gl'
import type { LngLatLike, Map as MLMap, Marker, MapMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useRef } from 'react'
import { MOTO_SVG, TRIKE_SVG } from './icons'

// MapLibre 6 ships its worker as a separate module; bundle it with Vite and point the library at it.
maplibregl.setWorkerUrl(workerUrl)

export type MarkerKind = 'store' | 'trike' | 'trike-selected' | 'trike-busy' | 'trike-stale' | 'trike-self' | 'me' | 'passenger' | 'pickup' | 'pickup-pin' | 'dest' | 'stop' | 'sos' | 'sos-coarse' | 'officer' | 'officer-off' | 'officer-selected' | 'customer' | 'customer-area'
/** vehicle: for the trike-* kinds, 'moto' draws a motorcycle (a rider) instead of a tricycle. */
export type MarkerSpec = { id: string; lng: number; lat: number; kind: MarkerKind; vehicle?: 'trike' | 'moto'; heading?: number | null; label?: string; onClick?: () => void }
export type RouteSpec = { id: string; coordinates: [number, number][]; color: string; dashed?: boolean; width?: number }

type Props = {
  styleUrl: string
  center: [number, number]
  zoom: number
  markers?: MarkerSpec[]
  routes?: RouteSpec[]
  /** Points to keep in view; refits whenever this list changes. */
  fit?: [number, number][]
  fitPadding?: { top: number; bottom: number; left: number; right: number }
  onMapClick?: (lng: number, lat: number) => void
  className?: string
  controls?: boolean
  dark?: boolean
  mapRef?: (m: MLMap | null) => void
}

// Pickup and destination use the same plain shapes as the trip sheet: a green dot and a black square.
const stop = (bg: string, radius: string) =>
  `<div style="width:26px;height:26px;border-radius:${radius};background:#fff;display:grid;place-items:center;box-shadow:0 2px 8px rgba(22,24,27,.28)"><div style="width:14px;height:14px;border-radius:${radius};background:${bg}"></div></div>`

function html(kind: MarkerKind, dark: boolean, moto = false): string {
  const ring = dark ? '#1E1611' : '#fff'
  const trike = (color: string, bg = ring, size = 38) =>
    `<div class="trike-rot" style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};display:grid;place-items:center;box-shadow:0 2px 10px rgba(0,0,0,.28);border:2px solid ${color};color:${color}">${(moto ? MOTO_SVG : TRIKE_SVG)(color)}</div>`
  switch (kind) {
    case 'trike': return trike('rgb(var(--brand))')
    case 'trike-selected': return trike('#fff', 'rgb(var(--brand))', 46)
    case 'trike-busy': return trike('#2563EB')
    case 'trike-stale': return trike('#9A9EA4')
    case 'trike-self': return trike('#fff', '#4A2511', 46)
    // A map pin standing on the pickup point (anchored at its tip, see anchorFor).
    case 'pickup-pin': return `<div style="display:flex;flex-direction:column;align-items:center;filter:drop-shadow(0 3px 6px rgba(17,20,24,.35))"><div style="width:34px;height:34px;border-radius:9999px;background:rgb(var(--brand));border:3px solid #fff;display:grid;place-items:center"><div style="width:10px;height:10px;border-radius:9999px;background:#fff"></div></div><div style="width:3px;height:14px;background:rgb(var(--brand));border-radius:0 0 2px 2px;margin-top:-2px"></div></div>`
    // The passenger's live position as seen by their driver.
    case 'passenger': return `<div style="position:relative;width:22px;height:22px"><div class="sos-ping" style="position:absolute;inset:-6px;border-radius:9999px;background:rgba(37,99,235,.35)"></div><div style="position:absolute;inset:0;border-radius:9999px;background:#2563EB;border:3px solid ${ring};box-shadow:0 2px 6px rgba(0,0,0,.35)"></div></div>`
    case 'me': return `<div style="position:relative;width:20px;height:20px"><div style="position:absolute;inset:-12px;border-radius:9999px;background:rgba(37,99,235,.16)"></div><div style="width:20px;height:20px;border-radius:9999px;background:#2563EB;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3)"></div></div>`
    // A shop or stall (Kaon store, Pabakal pickup).
    case 'store': return `<div style="width:36px;height:36px;border-radius:12px;background:#0369A1;border:3px solid ${ring};display:grid;place-items:center;box-shadow:0 3px 10px rgba(0,0,0,.3)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h12l-1 12H7zM9 8V6a3 3 0 016 0v2"/></svg></div>`
    // The customer's drop-off. Exact once the rider has the job; before that only the area (a soft ring, ~100 m).
    case 'customer': return `<div style="width:34px;height:34px;border-radius:9999px;background:#2563EB;border:3px solid ${ring};display:grid;place-items:center;box-shadow:0 3px 10px rgba(0,0,0,.35)"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0115 0"/></svg></div>`
    case 'customer-area': return `<div style="position:relative;width:56px;height:56px;display:grid;place-items:center"><div style="position:absolute;inset:0;border-radius:9999px;background:rgba(37,99,235,.22);border:2px dashed rgba(96,140,255,.9)"></div><div style="width:26px;height:26px;border-radius:9999px;background:#2563EB;border:2px solid ${ring};display:grid;place-items:center"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0115 0"/></svg></div></div>`
    case 'pickup': return stop('rgb(var(--brand))', '9999px')
    case 'dest': return stop('#4A2511', '3px')
    case 'stop': return stop('#6B7280', '9999px')
    // CTRAMO officer at their post: a badge (shield) tile. Blue on duty, grey off duty, white ring when selected.
    case 'officer':
    case 'officer-off':
    case 'officer-selected': {
      const bg = kind === 'officer-off' ? '#6B7280' : '#2563EB'
      const size = kind === 'officer-selected' ? 40 : 32
      return `<div style="width:${size}px;height:${size}px;border-radius:10px;background:${bg};border:${kind === 'officer-selected' ? 3 : 2}px solid ${ring};display:grid;place-items:center;box-shadow:0 2px 10px rgba(0,0,0,.35)"><svg width="${size * 0.5}" height="${size * 0.5}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></div>`
    }
    case 'sos':
    case 'sos-coarse': return `<div style="position:relative;width:40px;height:40px"><div class="sos-ping" style="position:absolute;inset:0;border-radius:9999px;background:rgba(220,38,38,.55)"></div><div style="position:absolute;inset:4px;border-radius:9999px;background:#DC2626;border:3px solid #fff;display:grid;place-items:center;color:#fff;font:800 10px system-ui">SOS</div></div>`
  }
}

type Live = { m: Marker; kind: MarkerKind; moto?: boolean; anim?: number; angle?: number }

/** How long a vehicle takes to glide to its next reported spot: about one location update (3 s). */
const GLIDE_MS = 3000
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const metersBetween = (a: { lng: number; lat: number }, b: { lng: number; lat: number }) => {
  const k = Math.PI / 180, x = (b.lng - a.lng) * k * Math.cos(((a.lat + b.lat) / 2) * k), y = (b.lat - a.lat) * k
  return Math.sqrt(x * x + y * y) * 6371000
}
const bearing = (a: { lng: number; lat: number }, b: { lng: number; lat: number }) => {
  const k = Math.PI / 180, y = Math.sin((b.lng - a.lng) * k) * Math.cos(b.lat * k)
  const x = Math.cos(a.lat * k) * Math.sin(b.lat * k) - Math.sin(a.lat * k) * Math.cos(b.lat * k) * Math.cos((b.lng - a.lng) * k)
  return (Math.atan2(y, x) / k + 360) % 360
}

/** Move a vehicle smoothly from where it is drawn to its new spot (like watching it drive), instead of jumping. */
function glide(e: Live, to: [number, number]) {
  if (e.anim) cancelAnimationFrame(e.anim)
  const from = e.m.getLngLat()
  const d = metersBetween(from, { lng: to[0], lat: to[1] })
  // Tiny jitter, a big jump (GPS reset, first fix) or reduced motion: just place it.
  if (d < 0.5 || d > 600 || reducedMotion()) { e.m.setLngLat(to); return }
  const t0 = performance.now()
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / GLIDE_MS)
    e.m.setLngLat([from.lng + (to[0] - from.lng) * k, from.lat + (to[1] - from.lat) * k])
    e.anim = k < 1 ? requestAnimationFrame(step) : undefined
  }
  e.anim = requestAnimationFrame(step)
}

export default function MapView({ styleUrl, center, zoom, markers = [], routes = [], fit, fitPadding, onMapClick, className, controls = true, dark = false, mapRef }: Props) {
  // Light/dark switch: console maps (dark) turn light with "Light"; app maps turn dark with "Dark" (or a dark phone).
  const { city } = useConfig()
  const theme = useTheme()
  if (styleUrl === city.map.style_url || styleUrl === city.map.dark_style_url) {
    dark = dark ? !theme.nightLight : theme.lightDark
    styleUrl = dark && city.map.dark_style_url ? city.map.dark_style_url : city.map.style_url
  }
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const loaded = useRef(false)
  const live = useRef(new Map<string, Live>())
  const clickRef = useRef(onMapClick)
  clickRef.current = onMapClick
  const routesRef = useRef(routes)
  const refit = useRef<() => void>(() => {})
  routesRef.current = routes

  useEffect(() => {
    if (!el.current) return
    const m = new maplibregl.Map({ container: el.current, style: styleUrl, center: center as LngLatLike, zoom, attributionControl: { compact: true } })
    if (controls) m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    m.on('click', (e: MapMouseEvent) => clickRef.current?.(e.lngLat.lng, e.lngLat.lat))
    m.on('load', () => {
      loaded.current = true
      m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'routes-casing', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': dark ? '#16100C' : '#ffffff', 'line-width': ['+', ['get', 'width'], 4], 'line-opacity': 0.9 } })
      m.addLayer({ id: 'routes-line', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-dasharray': [1, 0] } })
      m.addLayer({ id: 'routes-dashed', type: 'line', source: 'routes', filter: ['==', ['get', 'dashed'], true], layout: { 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-dasharray': [1.5, 1.5] } })
      m.setFilter('routes-line', ['!=', ['get', 'dashed'], true])
      applyRoutes(m, routesRef.current)
      refit.current() // the first fit may have run before the map had its final size
    })
    m.on('resize', () => refit.current())
    map.current = m
    mapRef?.(m)
    return () => { mapRef?.(null); live.current.forEach(({ m }) => m.remove()); live.current.clear(); m.remove(); map.current = null; loaded.current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleUrl])

  // Markers: diffed by id so moving vehicles glide instead of re-rendering.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const seen = new Set<string>()
    for (const s of markers) {
      seen.add(s.id)
      let entry = live.current.get(s.id)
      if (entry && (entry.kind !== s.kind || !!entry.moto !== (s.vehicle === 'moto'))) { entry.m.remove(); live.current.delete(s.id); entry = undefined }
      if (!entry) {
        const node = document.createElement('div')
        node.className = 'trike-marker'
        node.innerHTML = html(s.kind, dark, s.vehicle === 'moto')
        if (s.label) { node.setAttribute('aria-label', s.label); node.title = s.label }
        if (s.onClick) { node.style.cursor = 'pointer'; node.setAttribute('role', 'button'); node.tabIndex = 0 }
        const marker = new maplibregl.Marker({ element: node, anchor: s.kind === 'pickup-pin' ? 'bottom' : 'center' }).setLngLat([s.lng, s.lat]).addTo(m)
        entry = { m: marker, kind: s.kind, moto: s.vehicle === 'moto' }
        live.current.set(s.id, entry)
      }
      const vehicle = s.kind.startsWith('trike')
      const prev = entry.m.getLngLat()
      if (vehicle) glide(entry, [s.lng, s.lat]); else entry.m.setLngLat([s.lng, s.lat])
      const node = entry.m.getElement()
      node.onclick = s.onClick ? (e) => { e.stopPropagation(); s.onClick!() } : null
      node.onkeydown = s.onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') s.onClick!() } : null
      const rot = node.querySelector<HTMLElement>('.trike-rot svg')
      if (rot) {
        // Face the way it is going: the phone's compass heading, or else the direction it just moved.
        const moved = metersBetween(prev, s) > 3
        const want = s.heading ?? (moved ? bearing(prev, s) : undefined)
        if (want != null) {
          // Turn the short way round (350° to 10° is +20°, not -340°).
          const cur = entry.angle ?? want
          entry.angle = cur + ((((want - cur) % 360) + 540) % 360) - 180
        }
        rot.style.transform = `rotate(${entry.angle ?? 0}deg)`
      }
    }
    for (const [id, { m: mk }] of live.current) if (!seen.has(id)) { mk.remove(); live.current.delete(id) }
  }, [markers, dark])

  useEffect(() => { if (map.current && loaded.current) applyRoutes(map.current, routes) }, [routes])

  // Padding is part of the key: when the overlay covering the map grows or shrinks, re-fit into the visible area.
  const fitKey = fit ? JSON.stringify([fit.map(([a, b]) => [a.toFixed(4), b.toFixed(4)]), fitPadding]) : ''
  useEffect(() => {
    const m = map.current
    if (!m || !fit || fit.length === 0) { refit.current = () => {}; return }
    const points = fit
    refit.current = () => {
      const c = m.getContainer()
      const want = fitPadding ?? { top: 80, bottom: 80, left: 60, right: 60 }
      // Padding larger than a small map leaves no room to fit into; scale it down.
      const sv = Math.min(1, (c.clientHeight * 0.7) / Math.max(1, want.top + want.bottom)), sh = Math.min(1, (c.clientWidth * 0.7) / Math.max(1, want.left + want.right))
      const pad = { top: want.top * sv, bottom: want.bottom * sv, left: want.left * sh, right: want.right * sh }
      if (points.length === 1) { m.easeTo({ center: points[0], zoom: Math.max(m.getZoom(), 16), padding: pad, duration: 600 }); return }
      const b = new maplibregl.LngLatBounds(points[0], points[0])
      points.forEach((p) => b.extend(p))
      m.fitBounds(b, { padding: pad, maxZoom: 16, duration: 700 })
    }
    refit.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey])

  return <div ref={el} className={className ?? 'h-full w-full'} />
}

function applyRoutes(m: MLMap, routes: RouteSpec[]) {
  const src = m.getSource('routes') as maplibregl.GeoJSONSource | undefined
  src?.setData({ type: 'FeatureCollection', features: routes.map((r) => ({ type: 'Feature', properties: { id: r.id, color: r.color, dashed: !!r.dashed, width: r.width ?? 5 }, geometry: { type: 'LineString', coordinates: r.coordinates } })) })
}
