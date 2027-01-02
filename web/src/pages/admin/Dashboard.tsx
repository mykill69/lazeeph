import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import MapView, { type MarkerSpec } from '../../components/Map'
import { TrikeIcon, MOTO_SVG, vehicleOf } from '../../components/icons'

import { useConfig } from '../../lib/config'
import { usePoll } from '../../lib/hooks'
import { BOOKING_LABEL, SOS_LABEL, ago } from '../../lib/format'
import { Loading, Pill, Stat, can, statusTone, useLoad, useStaff } from './aui'
import DataTable, { type Col } from './DataTable'
import DeliveryPricing from './DeliveryPricing'

export type Live = {
  city: { center: [number, number]; zoom: number }
  drivers: { id: number; driver_code: string; name: string; plate_no: string; lat: number; lng: number; heading: number | null; location_at: string; state: 'available' | 'on_trip' | 'stale'; booking_status: string | null }[]
  bookings: any[]
  sos: { id: number; reference: string; status: string; plate_no: string; lat: number | null; lng: number | null; precise: boolean; created_at: string; passenger_cancelled: boolean }[]
  riders?: { id: number; rider_code: string; name: string | null; vehicle_type: string; lat: number; lng: number; heading: number | null; state: 'available' | 'on_job' | 'stale' }[]
  stale_after_seconds: number
}

export function liveMarkers(live: Live | null, onDriver?: (id: number) => void, onSos?: (id: number) => void): MarkerSpec[] {
  if (!live) return []
  const m: MarkerSpec[] = live.drivers.map((d) => ({
    id: `d${d.id}`, lat: d.lat, lng: d.lng, heading: d.heading,
    kind: d.state === 'stale' ? 'trike-stale' : d.state === 'on_trip' ? 'trike-busy' : 'trike',
    label: `${d.plate_no} · ${d.name} · ${d.state.replace('_', ' ')}`, onClick: onDriver ? () => onDriver(d.id) : undefined,
  }))
  // Riders: a motorcycle (or a tricycle when that is what they ride), same colours as the drivers.
  ;(live.riders ?? []).forEach((r) => m.push({
    id: `r${r.id}`, lat: r.lat, lng: r.lng, heading: r.heading, vehicle: vehicleOf({ kind: 'rider', vehicle_type: r.vehicle_type }),
    kind: r.state === 'stale' ? 'trike-stale' : r.state === 'on_job' ? 'trike-busy' : 'trike',
    label: `Rider ${r.rider_code} · ${r.name ?? ''} · ${r.state.replace('_', ' ')}`,
  }))
  live.sos.forEach((s) => s.lat != null && s.lng != null && m.push({ id: `s${s.id}`, lat: s.lat, lng: s.lng, kind: 'sos', label: `SOS ${s.reference}`, onClick: onSos ? () => onSos(s.id) : undefined }))
  return m
}

export function MapLegend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-console-mute">
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-brand" />Available</span>
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-trip" />On trip</span>
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-400" />No signal</span>
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-sos" />SOS</span>
      <span className="flex items-center gap-1"><TrikeIcon size={14} />Tricycle</span>
      <span className="flex items-center gap-1"><span className="inline-flex h-[14px] w-[14px]" dangerouslySetInnerHTML={{ __html: MOTO_SVG().replace('width="22" height="22"', 'width="14" height="14"') }} />Rider</span>
    </div>
  )
}

const TRIP_COLS: Col<any>[] = [
  { key: 'ref', label: 'Reference', render: (b) => b.reference, sort: (b) => b.reference, className: 'font-mono text-xs' },
  { key: 'passenger', label: 'Passenger', render: (b) => b.passenger.label, sort: (b) => b.passenger.label },
  { key: 'driver', label: 'Driver / plate', render: (b) => <>{b.driver?.name ?? '—'}<span className="block text-xs text-console-mute">{b.driver?.plate_no}</span></>,
    sort: (b) => b.driver?.name, text: (b) => `${b.driver?.name ?? ''} ${b.driver?.plate_no ?? ''}` },
  { key: 'route', label: 'Route', render: (b) => `${b.pickup.address ?? 'Pin'} → ${b.destination.address ?? 'Pin'}`,
    text: (b) => `${b.pickup.address ?? ''} ${b.destination.address ?? ''}`, className: 'max-w-[240px] truncate' },
  { key: 'status', label: 'Status', render: (b) => <Pill tone={statusTone(b.status)}>{BOOKING_LABEL[b.status]}</Pill>, sort: (b) => BOOKING_LABEL[b.status] ?? b.status },
  { key: 'since', label: 'Since', render: (b) => ago(b.created_at), sort: (b) => b.created_at, className: 'text-console-mute' },
]

const peso = (n: number) => `₱${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function Dashboard() {
  const { city, platform } = useConfig()
  const staff = useStaff()
  const donations = platform.support ?? []
  const nav = useNavigate()
  const ov = usePoll<any>('/admin/overview', 20000, 'admin')
  // Donation totals (today, week, month, all time) for whoever may see them; one small page of rows comes along.
  const gifts = useLoad<{ totals: Record<'today' | 'week' | 'month' | 'all_time', number> }>(can(staff, 'donations.view') ? '/admin/donations?per_page=10' : null)
  const live = usePoll<Live>(can(staff, 'live.view') ? '/admin/live' : null, 5000, 'admin')
  const [tab, setTab] = useState<'active' | 'pending'>('active')
  const markers = useMemo(() => liveMarkers(live.data, () => nav('/admin/live'), (id) => nav(`/admin/sos/${id}`)), [live.data, nav])

  if (!ov.data) return ov.error ? <p className="text-red-300">{ov.error.message}</p> : <Loading />
  const s = ov.data.stats
  const trips = (live.data?.bookings ?? []).filter((b) => (tab === 'pending' ? b.status === 'pending' : b.status !== 'pending'))

  return (
    <div className="space-y-5">
      <div><h1 className="text-xl font-semibold text-white">Overview</h1><p className="text-sm text-console-mute">Real-time overview of tricycle operations in {city.name}</p></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="Accredited drivers" value={s.drivers_approved} sub={`${s.drivers_total} registered · ${s.drivers_suspended} suspended`} onClick={() => nav('/admin/drivers')} />
        <Stat label="Online now" value={s.drivers_online} sub={`${s.drivers_offline} offline`} tone="green" live onClick={() => nav('/admin/live')} />
        <Stat label="Active bookings" value={s.bookings_active} sub={`${s.completed_today} completed · ${s.cancelled_today} cancelled today`} tone="sky" onClick={() => nav('/admin/bookings')} />
        <Stat label="Pending applications" value={s.applications_pending} sub={`${s.expiring_permits} permits expiring ≤30 days`} tone="amber" onClick={() => nav('/admin/applications')} />
        <Stat label="Active SOS" value={s.sos_active} sub={s.sos_avg_ack_seconds != null ? `Avg. acknowledge ${Math.round(s.sos_avg_ack_seconds / 60)} min (30 d)` : 'No incidents (30 d)'} tone="red" onClick={() => nav('/admin/sos')} />
      </div>

      <DeliveryPricing />
      <section className="c-panel space-y-3 p-4" aria-label="Support LazeePH donations">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="font-semibold text-white">Support LazeePH (donations)</h2>
            <p className="text-sm text-console-mute">{donations.length
              ? `Shown to passengers: ${donations.map((a) => a.kind).join(', ')}. Donations go straight to that account, outside the app.`
              : 'No donation account set, so passengers see "Coming soon". Add one in the server settings (SUPPORT_* in .env) when it is ready.'}</p></div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${donations.length ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>{donations.length ? 'Live' : 'Coming soon'}</span>
            {can(staff, 'donations.view') && <button className="c-btn-ghost text-xs" onClick={() => nav('/admin/donations')}>Open donations</button>}
          </div>
        </div>
        {gifts.data && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Today" value={peso(gifts.data.totals.today)} onClick={() => nav('/admin/donations')} />
            <Stat label="This week" value={peso(gifts.data.totals.week)} onClick={() => nav('/admin/donations')} />
            <Stat label="This month" value={peso(gifts.data.totals.month)} onClick={() => nav('/admin/donations')} />
            <Stat label="All time" value={peso(gifts.data.totals.all_time)} onClick={() => nav('/admin/donations')} />
          </div>
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-3">
        <section className="c-panel overflow-hidden xl:col-span-2" aria-label="Live map">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><h2 className="font-semibold text-white">Live map</h2><MapLegend /></div>
          <div className="h-[380px]">
            {can(staff, 'live.view') ? <MapView dark styleUrl={city.map.dark_style_url} center={city.map.center} zoom={city.map.zoom - 0.5} markers={markers} /> : <p className="p-6 text-sm text-console-mute">You do not have live map access.</p>}
          </div>
        </section>
        <div className="space-y-5">
          <section className="c-panel p-4">
            <div className="flex items-center justify-between"><h2 className="font-semibold text-white">Accreditation</h2><button className="text-xs text-console-link hover:underline" onClick={() => nav('/admin/applications')}>Review</button></div>
            <div className="mt-3 flex items-center gap-4 rounded-xl bg-console-panel2 p-3">
              <span className="text-3xl font-semibold tabular-nums text-white">{s.drivers_approved}</span>
              <div className="text-sm"><p className="font-semibold text-white">drivers authorized</p><p className="text-console-mute">{s.applications_pending} awaiting review · {s.expiring_permits} renewals due soon</p></div>
            </div>
          </section>
          <section className="c-panel p-4">
            <h2 className="font-semibold text-white">Driver scorecard <span className="text-xs font-normal text-console-mute">(top rated)</span></h2>
            <ul className="mt-3 space-y-2.5">
              {ov.data.top_drivers.length === 0 && <li className="text-sm text-console-mute">No ratings yet.</li>}
              {ov.data.top_drivers.map((d: any) => (
                <li key={d.id} className="text-sm">
                  <div className="flex justify-between"><span className="truncate text-white">{d.name} <span className="text-console-mute">· {d.plate_no}</span></span><span className="tabular-nums text-white">{d.rating_avg.toFixed(2)}<span className="text-console-mute">/5</span></span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-console-line"><div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${(d.rating_avg / 5) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="xl:col-span-2" aria-label="Trips on the road">
          <DataTable title="Trips on the road" rows={can(staff, 'live.view') && !live.data ? null : trips} columns={TRIP_COLS} rowKey={(b) => b.id} perPage={10} resetKey={tab}
            searchPlaceholder="Search reference, passenger, driver or route" empty="No trips here right now."
            filters={<div className="flex gap-1" role="tablist">
              {(['active', 'pending'] as const).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`c-tab ${tab === t ? 'c-tab-on' : ''}`}>
                  {t === 'active' ? 'On trip' : 'Awaiting driver'} ({(live.data?.bookings ?? []).filter((b) => (t === 'pending' ? b.status === 'pending' : b.status !== 'pending')).length})
                </button>
              ))}
            </div>} />
        </div>
        <div className="space-y-5">
          <section className="c-panel p-4">
            <div className="flex items-center justify-between"><h2 className="font-semibold text-white">Recent alerts</h2><button className="text-xs text-console-link hover:underline" onClick={() => nav('/admin/sos')}>View all</button></div>
            <ul className="mt-3 space-y-2">
              {ov.data.recent_sos.length === 0 && <li className="text-sm text-console-mute">No SOS incidents.</li>}
              {ov.data.recent_sos.map((a: any) => (
                <li key={a.id}><button onClick={() => nav(`/admin/sos/${a.id}`)} className="flex w-full items-center gap-3 rounded-xl bg-console-panel2 p-3 text-left hover:bg-console-line">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sos text-[10px] font-black text-white">SOS</span>
                  <span className="min-w-0 flex-1 text-sm"><span className="block font-semibold text-red-300">{a.reference}</span><span className="block truncate text-xs text-console-mute">{a.plate_no ?? '—'} · {ago(a.created_at)}{a.passenger_cancelled ? ' · cancelled by passenger' : ''}</span></span>
                  <Pill tone={statusTone(a.status)}>{SOS_LABEL[a.status]}</Pill>
                </button></li>
              ))}
            </ul>
          </section>
          <TrendChart series={ov.data.series} />
        </div>
      </div>
      <p className="text-xs text-console-mute">Driver positions refresh every 5 s. Positions older than {live.data?.stale_after_seconds ?? 60} s are shown grey and are never treated as live.</p>
    </div>
  )
}

/** Stacked daily bars: completed vs not completed. Palette validated (dark surface) with the dataviz validator. */
function TrendChart({ series }: { series: { day: string; completed: number; cancelled: number }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)
  const max = Math.max(1, ...series.map((d) => d.completed + d.cancelled))
  const H = 120, W = 300, bw = W / series.length
  const C1 = '#8B5CF6', C2 = '#D97706'
  const total = series.reduce((a, d) => a + d.completed, 0)
  return (
    <section className="c-panel p-4" aria-label="Bookings in the last 14 days">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-white">Bookings · 14 days</h2>
        <button className="text-xs text-console-link hover:underline" onClick={() => setAsTable((t) => !t)}>{asTable ? 'Chart' : 'Table'}</button>
      </div>
      <p className="text-2xl font-bold tabular-nums text-white">{total} <span className="text-sm font-normal text-console-mute">completed</span></p>
      <div className="mt-1 flex gap-3 text-xs text-console-mute"><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: C1 }} />Completed</span><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: C2 }} />Cancelled / declined / expired</span></div>
      {asTable ? (
        <table className="mt-3 w-full text-xs"><thead><tr className="text-console-mute"><th className="text-left">Day</th><th className="text-right">Completed</th><th className="text-right">Not completed</th></tr></thead>
          <tbody>{series.map((d) => <tr key={d.day} className="border-t border-console-line"><td className="py-1">{d.day}</td><td className="text-right tabular-nums">{d.completed}</td><td className="text-right tabular-nums">{d.cancelled}</td></tr>)}</tbody></table>
      ) : (
        <div className="relative mt-3">
          <svg viewBox={`0 0 ${W} ${H + 16}`} className="w-full" role="img" aria-label="Daily bookings bar chart" onMouseLeave={() => setHover(null)}>
            <line x1="0" x2={W} y1={H} y2={H} stroke="#382B22" />
            {series.map((d, i) => {
              const h1 = (d.completed / max) * (H - 6), h2 = (d.cancelled / max) * (H - 6)
              const x = i * bw + 2, w = bw - 4
              return (
                <g key={d.day} onMouseEnter={() => setHover(i)}>
                  <rect x={i * bw} y={0} width={bw} height={H} fill="transparent" />
                  <rect x={x} y={H - h1} width={w} height={h1} rx={3} fill={C1} opacity={hover == null || hover === i ? 1 : 0.45} />
                  {h2 > 0 && <rect x={x} y={H - h1 - h2 - 2} width={w} height={h2} rx={3} fill={C2} opacity={hover == null || hover === i ? 1 : 0.45} />}
                  {(i === 0 || i === series.length - 1) && <text x={x + w / 2} y={H + 12} textAnchor="middle" fontSize="9" fill="#9A9AC0">{d.day.slice(5)}</text>}
                </g>
              )
            })}
          </svg>
          {hover != null && (
            <div className="pointer-events-none absolute -top-2 rounded-lg border border-console-line bg-console-bg px-2 py-1 text-xs text-white shadow-xl" style={{ left: `${Math.min(70, (hover / series.length) * 100)}%` }}>
              <p className="font-semibold">{series[hover].day}</p><p>{series[hover].completed} completed · {series[hover].cancelled} not completed</p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
