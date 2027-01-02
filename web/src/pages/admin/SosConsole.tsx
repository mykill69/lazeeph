import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import MapView, { type MarkerSpec, type RouteSpec } from '../../components/Map'
import { useConfig } from '../../lib/config'
import { usePoll } from '../../lib/hooks'
import { SOS_LABEL, ago, dateTime } from '../../lib/format'
import { ErrorNote, Loading, PageHead, Pill, apost, statusTone, useStaff, toast } from './aui'

// Any open incident can be resolved directly (e.g. a false alarm confirmed by phone); notes are required to resolve.
const NEXT: Record<string, string[]> = { new: ['acknowledged', 'responding', 'resolved'], acknowledged: ['responding', 'resolved'], assigned: ['responding', 'resolved'], responding: ['resolved'], resolved: ['closed'] }

export default function SosConsole() {
  const { id } = useParams()
  const nav = useNavigate()
  const [filter, setFilter] = useState('open')
  const list = usePoll<{ data: any[]; total: number }>(`/admin/sos?status=${filter}`, 5000, 'admin')
  return (
    <div>
      <PageHead title="Alerts & SOS" subtitle="Emergency incidents raised by passengers during trips. Every view and action is recorded." />
      <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
        <section className="c-panel flex max-h-[78vh] flex-col">
          <div className="flex gap-1 p-3" role="tablist">
            {[['open', 'Open'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['all', 'All']].map(([v, l]) => (
              <button key={v} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)} className={`c-tab ${filter === v ? 'c-tab-on' : ''}`}>{l}</button>
            ))}
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {!list.data && <Loading />}
            {list.data?.data.length === 0 && <li className="p-8 text-center text-sm text-console-mute">No incidents.</li>}
            {list.data?.data.map((s) => (
              <li key={s.id}><button onClick={() => nav(`/admin/sos/${s.id}`)} className={`flex w-full items-center gap-3 border-t border-console-line px-4 py-3 text-left hover:bg-console-panel2 ${String(s.id) === id ? 'bg-console-panel2' : ''}`}>
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-[10px] font-black text-white ${s.status === 'new' ? 'bg-sos' : 'bg-red-900'}`}>SOS</span>
                <span className="min-w-0 flex-1"><span className="block font-mono text-sm font-semibold text-white">{s.reference}</span><span className="block truncate text-xs text-console-mute">Plate {s.plate_no ?? '—'} · {ago(s.created_at)}{s.assigned_to ? ` · ${s.assigned_to.name}` : ''}</span>
                  {s.passenger_cancelled && <span className="block text-xs text-amber-300">Passenger cancelled — verify</span>}</span>
                <Pill tone={statusTone(s.status)}>{SOS_LABEL[s.status]}</Pill>
              </button></li>
            ))}
          </ul>
        </section>
        {id ? <Incident id={id} onChanged={list.reload} /> : <div className="c-panel grid min-h-[300px] place-items-center p-8 text-center text-console-mute">Select an incident to view details.</div>}
      </div>
    </div>
  )
}

function Incident({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { city } = useConfig()
  const staff = useStaff()
  const inc = usePoll<any>(`/admin/sos/${id}`, 8000, 'admin')
  const [notes, setNotes] = useState('')
  const [falseAlarm, setFalseAlarm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const d = inc.data

  const markers: MarkerSpec[] = useMemo(() => {
    if (!d) return []
    const m: MarkerSpec[] = []
    const last = d.trail?.filter((t: any) => t.source === 'passenger').slice(-1)[0]
    const p = last ?? d.trigger
    if (p?.lat != null) m.push({ id: 'sos', kind: 'sos', lat: p.lat, lng: p.lng, label: 'Passenger last known location' })
    if (d.driver.current) m.push({ id: 'drv', kind: d.driver.current.stale ? 'trike-stale' : 'trike-busy', lat: d.driver.current.lat, lng: d.driver.current.lng, label: `Driver ${d.driver.plate_no}` })
    return m
  }, [d])
  const routes: RouteSpec[] = useMemo(() => {
    if (!d?.trail) return []
    const pts = (src: string) => d.trail.filter((t: any) => t.source === src).map((t: any) => [t.lng, t.lat] as [number, number])
    return [{ id: 'pt', coordinates: pts('passenger'), color: '#F87171', width: 3 }, { id: 'dt', coordinates: pts('driver'), color: '#A78BFA', width: 3, dashed: true }].filter((r) => r.coordinates.length > 1)
  }, [d])
  const fit = useMemo(() => markers.map((m) => [m.lng, m.lat] as [number, number]), [markers.length, d?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return inc.error ? <ErrorNote error={inc.error.message} /> : <Loading />

  const run = async (fn: () => Promise<any>, done = 'Saved') => {
    setBusy(true); setErr(null)
    try { await fn(); toast.ok(done); setNotes(''); setFalseAlarm(false); await inc.reload(); onChanged() } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const setStatus = (status: string) => run(() => apost(`/admin/sos/${id}/status`, { status, notes: notes || undefined, false_alarm: falseAlarm }), `Incident marked ${status}`)

  return (
    <section className="c-panel overflow-hidden print:border-0 print:bg-white print:text-black" aria-label={`Incident ${d.reference}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-console-line p-4">
        <div>
          <div className="flex items-center gap-2"><h2 className="font-mono text-lg font-bold text-white print:text-black">{d.reference}</h2><Pill tone={statusTone(d.status)}>{SOS_LABEL[d.status]}</Pill>{d.false_alarm && <Pill tone="slate">False alarm</Pill>}</div>
          <p className="text-xs text-console-mute">Triggered {dateTime(d.trigger.at)} ({ago(d.created_at)}) · Booking {d.booking.reference}</p>
        </div>
        <button className="c-btn-ghost print:hidden" onClick={() => window.print()}>Incident report</button>
      </div>
      {d.passenger_cancelled && <p className="bg-amber-500/15 px-4 py-2 text-sm text-amber-200">Passenger cancelled this alert: “{d.passenger_cancel_reason}”. Verify the passenger is safe before closing.</p>}
      {!d.sensitive && <p className="bg-console-panel2 px-4 py-2 text-xs text-console-mute">Summary view: passenger identity and precise location are restricted to emergency responders.</p>}
      <div className="grid gap-0 lg:grid-cols-2">
        <div className="h-[320px] border-b border-console-line lg:border-b-0 lg:border-r print:hidden">
          <MapView dark styleUrl={city.map.dark_style_url} center={city.map.center} zoom={city.map.zoom} markers={markers} routes={routes} fit={fit.length ? fit : undefined} />
        </div>
        <div className="space-y-4 p-4 text-sm">
          <dl className="grid grid-cols-2 gap-3">
            {d.passenger && <><div><dt className="text-console-mute">Passenger</dt><dd className="font-semibold text-white">{d.passenger.name ?? 'Guest'}{d.passenger.is_guest && ' (guest)'}</dd></div>
              <div><dt className="text-console-mute">Phone</dt><dd><a className="font-semibold text-console-link" href={`tel:${d.passenger.phone}`}>{d.passenger.phone}</a></dd></div>
              {d.passenger.emergency_contact && <div className="col-span-2"><dt className="text-console-mute">Emergency contact</dt><dd className="text-white">{d.passenger.emergency_contact.name} · <a className="text-console-link" href={`tel:${d.passenger.emergency_contact.phone}`}>{d.passenger.emergency_contact.phone}</a></dd></div>}
              {d.passenger.previous_false_alarms > 0 && <div className="col-span-2 text-amber-300">{d.passenger.previous_false_alarms} previous false alarm(s)</div>}</>}
            <div><dt className="text-console-mute">Driver</dt><dd className="font-semibold text-white">{d.driver.name}<span className="block font-mono text-xs text-console-mute">{d.driver.driver_code}</span></dd></div>
            <div><dt className="text-console-mute">Plate</dt><dd className="font-mono text-lg font-bold text-white">{d.driver.plate_no}</dd></div>
            <div><dt className="text-console-mute">Location at trigger</dt><dd className="text-white">{d.trigger.lat != null ? `${d.trigger.lat}, ${d.trigger.lng}` : 'Not available'}{d.trigger.accuracy_m && ` (±${d.trigger.accuracy_m} m)`}{d.trigger.approximate && ' (approx.)'}</dd></div>
            <div><dt className="text-console-mute">Driver now</dt><dd className="text-white">{d.driver.current ? <>{d.driver.current.stale ? <span className="text-amber-300">Last seen {ago(d.driver.current.at)}</span> : `Live · ${ago(d.driver.current.at)}`}</> : 'Unknown'}</dd></div>
            <div className="col-span-2"><dt className="text-console-mute">Trip</dt><dd className="text-white">{d.booking.pickup ?? 'Pin'} → {d.booking.destination ?? 'Pin'} ({d.booking.status})</dd></div>
            <div><dt className="text-console-mute">Assigned</dt><dd className="text-white">{d.assigned_to?.name ?? 'Unassigned'}</dd></div>
            {d.resolution && <div className="col-span-2"><dt className="text-console-mute">Resolution</dt><dd className="text-white">{d.resolution}</dd></div>}
          </dl>
          {d.sensitive && d.trigger.lat != null && <a className="text-xs text-console-link underline print:hidden" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${d.trigger.lat},${d.trigger.lng}`}>Open trigger location in Google Maps</a>}
        </div>
      </div>

      {d.can_manage && d.status !== 'closed' && (
        <div className="space-y-3 border-t border-console-line p-4 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="assign" className="text-sm text-console-mute">Assign to</label>
            <select id="assign" className="c-field max-w-[240px]" value={d.assigned_to?.id ?? ''} onChange={(e) => e.target.value && run(() => apost(`/admin/sos/${id}/assign`, { user_id: Number(e.target.value) }))} disabled={busy}>
              <option value="">Select responder</option>{d.responders.map((r: any) => <option key={r.id} value={r.id}>{r.name}{r.id === staff.id ? ' (me)' : ''}</option>)}
            </select>
            {!d.assigned_to && <button className="c-btn-ghost" disabled={busy} onClick={() => run(() => apost(`/admin/sos/${id}/assign`, { user_id: staff.id }))}>Assign to me</button>}
          </div>
          <label htmlFor="sos-notes" className="sr-only">Notes</label>
          <textarea id="sos-notes" className="c-field min-h-[70px] py-2" placeholder="Actions taken / notes (required to resolve)" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          <div className="flex flex-wrap items-center gap-2">
            {(NEXT[d.status] ?? []).map((s) => <button key={s} className={s === 'resolved' || s === 'closed' ? 'c-btn-primary' : 'c-btn-danger'} disabled={busy} onClick={() => setStatus(s)}>Mark {SOS_LABEL[s].toLowerCase()}</button>)}
            <button className="c-btn-ghost" disabled={busy || !notes.trim()} onClick={() => run(() => apost(`/admin/sos/${id}/notes`, { notes }))}>Add note</button>
            {!d.false_alarm && <label className="ml-auto flex items-center gap-2 text-xs text-console-mute"><input type="checkbox" checked={falseAlarm} onChange={(e) => setFalseAlarm(e.target.checked)} /> Mark as false alarm</label>}
          </div>
          <ErrorNote error={err} />
        </div>
      )}

      <div className="border-t border-console-line p-4">
        <h3 className="mb-2 text-sm font-semibold text-white print:text-black">Incident log</h3>
        <ol className="space-y-2 text-sm">
          {d.log.map((l: any, i: number) => (
            <li key={i} className="flex gap-3"><span className="w-32 shrink-0 text-xs text-console-mute">{dateTime(l.at)}</span>
              <span className="text-white print:text-black"><b>{l.actor}</b> <span className="text-console-mute">({l.actor_role ?? 'system'})</span> — {l.action}{l.to ? ` → ${l.to}` : ''}{l.notes ? `: ${l.notes}` : ''}</span></li>
          ))}
        </ol>
      </div>
    </section>
  )
}
