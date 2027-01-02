// The rider's map, like the tricycle driver's: where they are, the jobs around them, and the customer.
// - Waiting for jobs: every open job's store, and the customer's AREA only (~100 m, a soft ring), because the
//   customer's exact home is only shared with the rider who takes the job. Tap either to see the job.
// - On a job: the stores, the customer's exact drop-off, and the road route to the next stop.
//   Tap the customer to see the full order.
import { useMemo } from 'react'
import MapView, { type MarkerSpec, type RouteSpec } from '../../components/Map'
import { useConfig } from '../../lib/config'
import { useRoute } from '../../lib/geo'
import type { Fix } from '../../lib/hooks'
import type { FoodOrder } from '../../lib/food'

export type MapJob = {
  id: number; type: 'store' | 'pabakal' | 'padala'
  pickup: { name: string; lat: number; lng: number }
  drop: { area: string | null; lat: number; lng: number }
  stops?: { name: string; lat: number; lng: number }[]
}

const ll = (p: { lat: number; lng: number }): [number, number] => [p.lng, p.lat]

export function JobsMap({ fix, jobs, selected, onSelect, tall, vehicle }: { fix: Fix | null; jobs: MapJob[]; selected: number | null; onSelect: (id: number) => void; tall?: boolean; vehicle: 'trike' | 'moto' }) {
  const { city } = useConfig()
  const sel = jobs.find((j) => j.id === selected) ?? null
  // Selected job: rider → store (dashed, the ride there) and store → customer area (the delivery).
  const toStore = useRoute(fix && sel ? fix : null, sel?.pickup)
  const toCustomer = useRoute(sel?.pickup, sel?.drop)

  const markers = useMemo(() => {
    const m: MarkerSpec[] = []
    for (const j of jobs) {
      if (sel && j.id !== sel.id) continue
      m.push({ id: `s${j.id}`, kind: 'store', lat: j.pickup.lat, lng: j.pickup.lng, label: j.pickup.name, onClick: () => onSelect(j.id) })
      ;(j.stops ?? []).forEach((x, i) => m.push({ id: `s${j.id}-${i}`, kind: 'store', lat: x.lat, lng: x.lng, label: x.name, onClick: () => onSelect(j.id) }))
      m.push({ id: `c${j.id}`, kind: 'customer-area', lat: j.drop.lat, lng: j.drop.lng, label: `Customer area${j.drop.area ? `: ${j.drop.area}` : ''}`, onClick: () => onSelect(j.id) })
    }
    if (fix) m.push({ id: 'me', kind: 'trike-self', vehicle, lat: fix.lat, lng: fix.lng, heading: fix.heading, label: 'You' })
    return m
  }, [jobs, sel, fix?.lat, fix?.lng, fix?.heading, vehicle]) // eslint-disable-line react-hooks/exhaustive-deps

  const routes: RouteSpec[] = []
  // Dashed lines like Sakay's: you → the store (black), the store → the customer (blue).
  if (toStore) routes.push({ id: 'to-store', coordinates: toStore.coordinates, color: '#4A2511', dashed: true, width: 4 })
  if (toCustomer) routes.push({ id: 'to-customer', coordinates: toCustomer.coordinates, color: '#2563EB', dashed: true, width: 4 })

  const fit = useMemo(() => {
    const pts: [number, number][] = []
    const list = sel ? [sel] : jobs
    for (const j of list) { pts.push(ll(j.pickup), ll(j.drop)); (j.stops ?? []).forEach((x) => pts.push(ll(x))) }
    if (fix) pts.push(ll(fix))
    return pts.length > 1 ? pts : undefined
  }, [sel?.id, jobs.map((j) => j.id).join(','), fix ? 1 : 0]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-night-line ${tall ? 'h-[46vh] min-h-[260px]' : 'h-[34vh] min-h-[220px]'}`}>
      <MapView styleUrl={city.map.style_url} center={fix ? ll(fix) : city.map.center} zoom={15} markers={markers} routes={routes} fit={fit}
        fitPadding={{ top: 56, bottom: 48, left: 48, right: 48 }} controls={false} dark className="h-full w-full" />
      <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-2 t-caption font-semibold">
        <span className="liquid-night rounded-full px-2 py-1 text-white">{jobs.length ? `${jobs.length} job${jobs.length > 1 ? 's' : ''} · tap a pin` : 'No jobs yet'}</span>
        {!!jobs.length && <span className="liquid-night inline-flex items-center gap-1 rounded-full px-2 py-1 text-sky-200"><span className="h-2.5 w-2.5 rounded-full border border-dashed border-current" aria-hidden />customer area, exact after you take it</span>}
      </div>
    </div>
  )
}

export function ActiveJobMap({ fix, o, onCustomer, vehicle }: { fix: Fix | null; o: FoodOrder; onCustomer: () => void; vehicle: 'trike' | 'moto' }) {
  const { city } = useConfig()
  const toCustomer = o.status === 'picked_up'
  const target = toCustomer ? o.deliver : { lat: o.merchant.lat, lng: o.merchant.lng }
  const route = useRoute(fix, target, 20000)
  // While buying, also show where it goes next: the store → the customer.
  const after = useRoute(toCustomer ? null : { lat: o.merchant.lat, lng: o.merchant.lng }, toCustomer ? null : o.deliver)
  const markers = useMemo(() => {
    const m: MarkerSpec[] = [
      { id: 'store', kind: 'store', lat: o.merchant.lat, lng: o.merchant.lng, label: o.merchant.name },
      ...(o.extra_stores ?? []).map((x, i): MarkerSpec => ({ id: `store${i + 2}`, kind: 'store', lat: x.lat, lng: x.lng, label: x.name })),
      { id: 'customer', kind: 'customer', lat: o.deliver.lat, lng: o.deliver.lng, label: `${o.customer?.name ?? 'Customer'} · tap for details`, onClick: onCustomer },
    ]
    if (fix) m.push({ id: 'me', kind: 'trike-self', vehicle, lat: fix.lat, lng: fix.lng, heading: fix.heading, label: 'You' })
    return m
  }, [o, fix?.lat, fix?.lng, fix?.heading, vehicle]) // eslint-disable-line react-hooks/exhaustive-deps
  const routes: RouteSpec[] = []
  if (after) routes.push({ id: 'after', coordinates: after.coordinates, color: '#2563EB', dashed: true, width: 4 })
  if (route) routes.push({ id: 'route', coordinates: route.coordinates, color: toCustomer ? '#2563EB' : '#4A2511', dashed: true, width: 4 })
  const fit = useMemo(() => {
    const pts: [number, number][] = [ll(target), ...(toCustomer ? [] : [ll(o.deliver)])]
    if (fix) pts.push(ll(fix))
    return pts
  }, [o.id, o.status, fix ? 1 : 0]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative h-[30vh] min-h-[200px] overflow-hidden rounded-2xl border border-night-line">
      <MapView styleUrl={city.map.style_url} center={ll(target)} zoom={15} markers={markers} routes={routes} fit={fit}
        fitPadding={{ top: 48, bottom: 40, left: 48, right: 48 }} controls={false} dark className="h-full w-full" />
      {route && (
        <div className="liquid-night pointer-events-none absolute left-2 top-2 rounded-full px-2 py-1 text-xs font-semibold text-white">
          {Math.max(1, Math.round(route.duration_s / 60))} min · {route.distance_m >= 1000 ? `${(route.distance_m / 1000).toFixed(1)} km` : `${Math.round(route.distance_m)} m`} to {toCustomer ? 'the customer' : o.merchant.name}
        </div>
      )}
      <button className="liquid-night absolute bottom-2 right-2 min-h-[44px] rounded-full px-4 text-xs font-semibold text-white" onClick={onCustomer}>Customer details</button>
    </div>
  )
}
