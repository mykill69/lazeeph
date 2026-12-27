import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import MapView, { type RouteSpec } from '../../components/Map'
import { useConfig } from '../../lib/config'
import { usePoll } from '../../lib/hooks'
import { BOOKING_LABEL, ago } from '../../lib/format'
import { Loading, PageHead, Pill, statusTone } from './aui'
import { MapLegend, liveMarkers, type Live } from './Dashboard'

/** Full-screen live monitoring with filters: driver/plate, state, barangay (matched on trip addresses). */
export default function LiveMap() {
  const { city } = useConfig()
  const nav = useNavigate()
  const live = usePoll<Live>('/admin/live', 5000, 'admin')
  const [q, setQ] = useState('')
  const [state, setState] = useState<'all' | 'available' | 'on_trip' | 'stale'>('all')
  const [brgy, setBrgy] = useState('')
  const [focus, setFocus] = useState<number | null>(null)

  const filtered: Live | null = useMemo(() => {
    if (!live.data) return null
    const term = q.trim().toLowerCase()
    const bookingsByDriver = new Map(live.data.bookings.map((b) => [b.driver?.id, b]))
    const drivers = live.data.drivers.filter((d) => {
      if (state !== 'all' && d.state !== state) return false
      if (term && !`${d.driver_code} ${d.plate_no} ${d.name}`.toLowerCase().includes(term)) return false
      if (brgy) {
        const b = bookingsByDriver.get(d.id)
        if (!b || !`${b.pickup.address} ${b.destination.address}`.toLowerCase().includes(brgy.toLowerCase())) return false
      }
      return true
    })
    return { ...live.data, drivers }
  }, [live.data, q, state, brgy])

  const markers = useMemo(() => liveMarkers(filtered, setFocus, (id) => nav(`/admin/sos/${id}`)), [filtered, nav])
  const focused = live.data?.drivers.find((d) => d.id === focus)
  const focusedTrip = live.data?.bookings.find((b) => b.driver?.id === focus)
  const routes: RouteSpec[] = focusedTrip ? [{ id: 'trip', coordinates: [[focusedTrip.pickup.lng, focusedTrip.pickup.lat], [focusedTrip.destination.lng, focusedTrip.destination.lat]], color: '#A78BFA', dashed: true, width: 3 }] : []
  const extra = focusedTrip ? [
    { id: 'fp', kind: 'pickup' as const, lat: focusedTrip.pickup.lat, lng: focusedTrip.pickup.lng, label: 'Pickup' },
    { id: 'fd', kind: 'dest' as const, lat: focusedTrip.destination.lat, lng: focusedTrip.destination.lng, label: 'Destination' },
  ] : []

  if (!live.data) return <Loading />
  const counts = { available: live.data.drivers.filter((d) => d.state === 'available').length, on_trip: live.data.drivers.filter((d) => d.state === 'on_trip').length, stale: live.data.drivers.filter((d) => d.state === 'stale').length }

  return (
    <div className="flex h-full flex-col">
      <PageHead title="Live Tracking" subtitle={`${counts.available} available · ${counts.on_trip} on trip · ${counts.stale} no signal · ${live.data.sos.length} open SOS`} actions={<MapLegend />} />
      <div className="mb-3 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="lq">Search driver or plate</label>
        <input id="lq" className="c-field max-w-xs" placeholder="Driver ID, name or plate" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="sr-only" htmlFor="ls">State</label>
        <select id="ls" className="c-field max-w-[180px]" value={state} onChange={(e) => setState(e.target.value as any)}>
          <option value="all">All states</option><option value="available">Available</option><option value="on_trip">On trip</option><option value="stale">No signal</option>
        </select>
        <label className="sr-only" htmlFor="lb">Barangay</label>
        <select id="lb" className="c-field max-w-[220px]" value={brgy} onChange={(e) => setBrgy(e.target.value)}>
          <option value="">All barangays</option>{city.barangays.map((b) => <option key={b.id} value={b.name.replace(/ \(Poblacion\)/, '')}>{b.name}</option>)}
        </select>
        {live.error && <Pill tone="red">Connection lost — showing last data</Pill>}
      </div>
      <div className="grid min-h-[520px] flex-1 gap-4 lg:grid-cols-[1fr_320px]">
        <div className="c-panel overflow-hidden"><MapView dark styleUrl={city.map.dark_style_url} center={city.map.center} zoom={city.map.zoom} markers={[...markers, ...extra]} routes={routes}
          fit={focused ? [[focused.lng, focused.lat]] : undefined} /></div>
        <aside className="c-panel flex min-h-0 flex-col">
          {focused ? (
            <div className="border-b border-console-line p-4">
              <div className="flex items-start justify-between"><div><p className="font-semibold text-white">{focused.name}</p><p className="font-mono text-xs text-console-mute">{focused.driver_code} · {focused.plate_no}</p></div><button className="text-xs text-console-mute hover:text-white" onClick={() => setFocus(null)}>Clear</button></div>
              <p className="mt-2 text-xs text-console-mute">Last position {ago(focused.location_at)}</p>
              {focusedTrip && <div className="mt-3 rounded-lg bg-console-panel2 p-3 text-sm"><Pill tone={statusTone(focusedTrip.status)}>{BOOKING_LABEL[focusedTrip.status]}</Pill><p className="mt-2 text-white">{focusedTrip.pickup.address ?? 'Pin'} → {focusedTrip.destination.address ?? 'Pin'}</p><p className="text-xs text-console-mute">{focusedTrip.reference} · {focusedTrip.passenger.label}</p></div>}
            </div>
          ) : null}
          <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Online drivers">
            {filtered!.drivers.length === 0 && <li className="p-6 text-center text-sm text-console-mute">No drivers match.</li>}
            {filtered!.drivers.map((d) => (
              <li key={d.id}><button onClick={() => setFocus(d.id)} className={`flex w-full items-center gap-3 border-b border-console-line px-4 py-3 text-left hover:bg-console-panel2 ${focus === d.id ? 'bg-console-panel2' : ''}`}>
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${d.state === 'available' ? 'bg-brand' : d.state === 'on_trip' ? 'bg-trip' : 'bg-slate-500'}`} aria-hidden />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm text-white">{d.name}</span><span className="block font-mono text-xs text-console-mute">{d.plate_no} · {d.driver_code}</span></span>
                <span className="text-xs text-console-mute">{d.state === 'stale' ? ago(d.location_at) : d.state === 'on_trip' ? 'On trip' : 'Free'}</span>
              </button></li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  )
}
