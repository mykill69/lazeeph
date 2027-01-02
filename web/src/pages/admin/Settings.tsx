import { useState } from 'react'
import { dateTime } from '../../lib/format'
import { act, apost, change, ErrorNote, Loading, PageHead, Pill, statusTone, useLoad, usePatch, toast } from './aui'
import DataTable, { type Col } from './DataTable'

// ---------------- City settings ----------------
export function Settings() {
  const { data, error, reload } = useLoad<any[]>('/admin/cities')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (!data) return error ? <ErrorNote error={error} /> : <Loading />
  const c = data[0]
  // Platform defaults (config/trike.php) overlaid with this city's own fare settings.
  const fare = { base: 15, base_km: 1, per_km: 5, discount_pct: 20, max_passengers: 4, ...(c.settings?.fare ?? {}) }
  const s = { accept_timeout_seconds: 45, location_stale_seconds: 60, location_interval_seconds: 8, sos_cancel_window_seconds: 30, nearby_radius_km: 5, service_radius_km: 25, share_phone_during_trip: true, ...(c.settings ?? {}) }
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null); setMsg(null)
    const f = new FormData(e.currentTarget)
    const num = (k: string) => Number(f.get(k))
    const contacts = String(f.get('emergency_contacts') || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0] && p[1]).map(([label, number]) => ({ label, number }))
    try {
      await apost(`/admin/cities/${c.id}`, {
        app_name: f.get('app_name') || null, office_name: f.get('office_name'), office_short_name: f.get('office_short_name'),
        office_phone: f.get('office_phone') || null, office_email: f.get('office_email') || null, office_address: f.get('office_address') || null,
        primary_color: f.get('primary_color'), emergency_contacts: contacts,
        settings: { accept_timeout_seconds: num('accept_timeout_seconds'), location_stale_seconds: num('location_stale_seconds'), location_interval_seconds: num('location_interval_seconds'),
          sos_cancel_window_seconds: num('sos_cancel_window_seconds'), nearby_radius_km: num('nearby_radius_km'), service_radius_km: num('service_radius_km'),
          share_phone_during_trip: f.get('share_phone_during_trip') === 'on',
          fare: { base: num('fare_base'), base_km: num('fare_base_km'), per_km: num('fare_per_km'), discount_pct: num('fare_discount_pct'), max_passengers: num('fare_max_passengers') } },
      }, 'PATCH')
      setMsg('Saved. Apps pick up changes on next load.'); toast.ok('City settings saved'); reload()
    } catch (e: any) { setErr(e.message) }
  }
  const F = (n: string, l: string, v: any, t = 'text') => <div key={n}><label htmlFor={`c-${n}`} className="mb-1 block text-xs text-console-mute">{l}</label><input id={`c-${n}`} name={n} type={t} defaultValue={v ?? ''} className="c-field" /></div>
  return (
    <form onSubmit={save} className="max-w-3xl space-y-5">
      <PageHead title="City settings" subtitle={`${c.name} · used by all apps for this city. Nothing city-specific is hard-coded.`} actions={<button className="c-btn-primary">Save settings</button>} />
      <section className="c-panel grid gap-3 p-4 sm:grid-cols-2">
        <h2 className="font-semibold text-white sm:col-span-2">Branding & office</h2>
        {F('app_name', 'App name shown to the public', c.app_name)}{F('primary_color', 'Brand colour (#RRGGBB)', c.primary_color)}
        {F('office_name', 'Regulatory office name', c.office_name)}{F('office_short_name', 'Office short name', c.office_short_name)}
        {F('office_phone', 'Office phone (shown to passengers & drivers)', c.office_phone, 'tel')}{F('office_email', 'Office email', c.office_email, 'email')}
        <div className="sm:col-span-2">{F('office_address', 'Office address', c.office_address)}</div>
      </section>
      <section className="c-panel space-y-2 p-4">
        <h2 className="font-semibold text-white">Emergency contacts</h2>
        <label htmlFor="c-ec" className="block text-xs text-console-mute">One per line: Label | Number. Shown on the passenger SOS screen.</label>
        <textarea id="c-ec" name="emergency_contacts" className="c-field min-h-[90px] py-2 font-mono" defaultValue={(c.emergency_contacts ?? []).map((x: any) => `${x.label} | ${x.number}`).join('\n')} />
      </section>
      <section className="c-panel grid gap-3 p-4 sm:grid-cols-3">
        <h2 className="font-semibold text-white sm:col-span-3">Booking & tracking rules</h2>
        {F('accept_timeout_seconds', 'Driver accept window (s)', s.accept_timeout_seconds, 'number')}
        {F('location_interval_seconds', 'Driver GPS interval (s)', s.location_interval_seconds, 'number')}
        {F('location_stale_seconds', 'Hide driver after no GPS (s)', s.location_stale_seconds, 'number')}
        {F('sos_cancel_window_seconds', 'SOS cancel window (s)', s.sos_cancel_window_seconds, 'number')}
        {F('nearby_radius_km', 'Dispatch radius (km)', s.nearby_radius_km, 'number')}
        {F('service_radius_km', 'Service area radius (km)', s.service_radius_km, 'number')}
        <label className="flex items-center gap-2 text-sm text-console-text sm:col-span-3"><input type="checkbox" name="share_phone_during_trip" defaultChecked={s.share_phone_during_trip} /> Share passenger & driver phone numbers with each other during an active trip</label>
      </section>
      <section className="c-panel grid gap-3 p-4 sm:grid-cols-3">
        <h2 className="font-semibold text-white sm:col-span-3">Fare guide (per passenger)</h2>
        {F('fare_base', 'Base fare (₱)', fare.base, 'number')}
        {F('fare_base_km', 'Base fare covers (km)', fare.base_km, 'number')}
        {F('fare_per_km', 'Each extra km (₱)', fare.per_km, 'number')}
        {F('fare_discount_pct', 'Student / senior / PWD discount (%)', fare.discount_pct, 'number')}
        {F('fare_max_passengers', 'Max passengers per booking', fare.max_passengers, 'number')}
      </section>
      <ErrorNote error={err} />{msg &&<p className="text-sm text-emerald-300">{msg}</p>}
    </form>
  )
}

// ---------------- Moderation ----------------
const RATING_COLS = (moderate: (r: any, status: string) => void): Col<any>[] => [
  { key: 'trip', label: 'Trip', render: (r) => r.booking?.reference, className: 'font-mono text-xs' },
  { key: 'from', label: 'From', render: (r) => <>{r.rater?.name ?? 'Guest'} <span className="text-xs text-console-mute">({r.rater_role})</span></> },
  { key: 'about', label: 'About', render: (r) => r.ratee?.name },
  { key: 'stars', label: 'Stars', render: (r) => `${r.stars}★`, sort: true },
  { key: 'comment', label: 'Comment', render: (r) => r.comment ?? '—', className: 'max-w-[280px] truncate' },
  { key: 'status', label: 'Status', render: (r) => <Pill tone={statusTone(r.moderation_status)}>{r.moderation_status}</Pill>, sort: true },
  { key: 'date', label: 'Date', render: (r) => dateTime(r.created_at), sort: true, className: 'whitespace-nowrap text-console-mute' },
  { key: 'act', label: '', align: 'right', render: (r) => <button className="c-btn-ghost" onClick={() => moderate(r, r.moderation_status === 'visible' ? 'hidden' : 'visible')}>{r.moderation_status === 'visible' ? 'Hide' : 'Restore'}</button> },
]
const REPORT_COLS = (setReport: (r: any, status: string) => void): Col<any>[] => [
  { key: 'date', label: 'Date', render: (r) => dateTime(r.created_at), sort: true, className: 'text-console-mute' },
  { key: 'reporter', label: 'Reporter', render: (r) => r.reporter?.role, className: 'capitalize' },
  { key: 'category', label: 'Category', render: (r) => r.category.replace('_', ' '), sort: true, className: 'capitalize' },
  { key: 'trip', label: 'Trip', render: (r) => r.booking?.reference ?? '—', className: 'font-mono text-xs' },
  { key: 'details', label: 'Details', render: (r) => r.details, className: 'max-w-[300px] truncate' },
  { key: 'status', label: 'Status', sort: true, render: (r) => <select aria-label="Report status" className="c-field" value={r.status} onChange={(e) => setReport(r, e.target.value)}>{['open', 'reviewing', 'actioned', 'dismissed'].map((s) => <option key={s}>{s}</option>)}</select> },
]

export function Moderation() {
  const [tab, setTab] = useState<'ratings' | 'reports'>('ratings')
  const [filter, setFilter] = useState('low')
  const [n, setN] = useState(0)
  const rows = usePatch<any>((r) => `${'reason' in r ? 'rep' : 'rat'}${r.id}`)
  const moderate = async (r: any, status: string) => {
    const note = prompt(status === 'hidden' ? 'Reason for hiding this rating:' : 'Reason for restoring:')
    if (!note) return
    void act(() => apost(`/admin/ratings/${r.id}`, { moderation_status: status, note }, 'PATCH'), { done: status === 'hidden' ? 'Rating hidden' : 'Rating restored',
      apply: () => rows.set(r, { moderation_status: status }), after: () => setN((x) => x + 1) })
  }
  const setReport = (r: any, status: string) => void act(() => apost(`/admin/safety-reports/${r.id}`, { status }, 'PATCH'), { done: `Report marked ${status}`,
    apply: () => rows.set(r, { status }), after: () => setN((x) => x + 1) })
  const tabs = (['ratings', 'reports'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`c-tab ${tab === t ? 'c-tab-on' : ''}`}>{t === 'ratings' ? 'Ratings' : 'Safety reports'}</button>)
  return (
    <div>
      <PageHead title="Ratings & safety reports" subtitle="Review abusive feedback and complaints. Every moderation action is recorded." />
      <div className="mt-2">
        {tab === 'ratings' ? (
          <DataTable key="ratings" source={`/admin/ratings?filter=${filter}`} reloadKey={n} patch={rows.view} columns={RATING_COLS(moderate)} rowKey={(r) => r.id}
            searchPlaceholder="Search trip, name or comment"
            filters={<>{tabs}<select aria-label="Filter" className="c-field w-auto max-w-[200px]" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="low">Low ratings (≤2★)</option><option value="hidden">Hidden</option><option value="">All</option></select></>} />
        ) : (
          <DataTable key="reports" source="/admin/safety-reports" reloadKey={n} patch={rows.view} columns={REPORT_COLS(setReport)} rowKey={(r) => r.id}
            searchPlaceholder="Search trip, category or details" filters={tabs} />
        )}
      </div>
    </div>
  )
}

// ---------------- Audit ----------------
const AUDIT_COLS: Col<any>[] = [
  { key: 'date', label: 'Time', render: (l) => dateTime(l.created_at), sort: true, className: 'whitespace-nowrap text-console-mute' },
  { key: 'actor', label: 'Actor', render: (l) => <>#{l.actor_id ?? '—'} <span className="text-xs text-console-mute">{l.actor_role}</span></>, sort: true },
  { key: 'action', label: 'Action', render: (l) => l.action, sort: true, className: 'font-mono text-xs' },
  { key: 'subject', label: 'Subject', render: (l) => (l.subject_type ? `${l.subject_type} #${l.subject_id}` : '—'), className: 'text-xs' },
  { key: 'meta', label: 'Details', render: (l) => (l.meta ? JSON.stringify(l.meta) : ''), className: 'max-w-[320px] truncate font-mono text-xs text-console-mute' },
  { key: 'ip', label: 'IP', render: (l) => l.ip, sort: true, className: 'text-xs text-console-mute' },
]

export function Audit() {
  const [action, setAction] = useState('')
  return (
    <div>
      <PageHead title="Audit trail" subtitle="Administrative and user activity from the separate audit database. Read-only." />
      <DataTable source={`/admin/audit?action=${action}`} columns={AUDIT_COLS} rowKey={(l) => l.id} defaultSort={{ k: 'date', dir: 'desc' }}
        searchPlaceholder="Search: Rider #5, #44, action, IP or details"
        filters={<select aria-label="Filter actions" className="c-field w-auto max-w-[240px]" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">All actions</option>{['application', 'driver', 'booking', 'staff', 'city', 'rating', 'report', 'profile'].map((a) => <option key={a} value={a}>{a}.*</option>)}
        </select>} />
    </div>
  )
}

/** Fake-booking protection: passengers paused for cancelling or not showing up, and those red-flagged for review. */
export function PassengerReviews() {
  const list = useLoad<any[]>('/admin/passenger-reviews')
  const decide = async (p: any, decision: 'clear' | 'suspend') => {
    if (decision === 'suspend' && !confirm(`Suspend ${p.name ?? 'this passenger'}? They will be signed out and cannot book.`)) return
    const note = prompt(decision === 'clear' ? 'Note (why you are clearing this passenger):' : 'Reason for suspending:')
    if (note === null) return
    void act(() => apost(`/admin/passenger-reviews/${p.id}`, { decision, note }), { done: decision === 'clear' ? `${p.name ?? 'Passenger'} cleared` : `${p.name ?? 'Passenger'} suspended`,
      apply: () => change(list.setData, (d) => decision === 'clear' ? d.filter((x) => x.id !== p.id) : d.map((x) => x.id === p.id ? { ...x, status: 'suspended' } : x)), after: list.reload })
  }
  const cols: Col<any>[] = [
    { key: 'name', label: 'Passenger', render: (p) => <>{p.name ?? 'No name'} <span className="text-xs text-console-mute">{p.phone}</span></>, sort: (p) => p.name, text: (p) => `${p.name ?? ''} ${p.phone ?? ''}` },
    { key: 'joined', label: 'Joined', render: (p) => p.joined, sort: (p) => p.joined, className: 'text-console-mute' },
    { key: 'week', label: 'Strikes (7 days)', render: (p) => p.strikes_week, sort: (p) => p.strikes_week, className: 'tnum' },
    { key: 'month', label: 'Strikes (30 days)', render: (p) => p.strikes_month, sort: (p) => p.strikes_month, className: 'tnum' },
    { key: 'done', label: 'Completed trips', render: (p) => p.completed, sort: (p) => p.completed, className: 'tnum' },
    { key: 'status', label: 'Status', sort: (p) => (p.status === 'suspended' ? 'suspended' : p.red_flag_at ? 'under review' : 'paused'),
      text: (p) => (p.status === 'suspended' ? 'suspended' : p.red_flag_at ? `under review ${p.red_flag_reason ?? ''}` : 'paused'),
      render: (p) => (p.status === 'suspended' ? <Pill tone="red">Suspended</Pill>
        : p.red_flag_at ? <Pill tone="red">Under review · {p.red_flag_reason}</Pill>
        : <Pill tone="amber">Paused until {dateTime(p.paused_until)}</Pill>) },
    { key: 'act', label: '', align: 'right', className: 'whitespace-nowrap', render: (p) => <>
      <button className="c-btn-ghost" onClick={() => decide(p, 'clear')}>Clear</button>
      {p.status !== 'suspended' && <button className="c-btn-ghost text-red-300" onClick={() => decide(p, 'suspend')}>Suspend</button>}
    </> },
  ]
  return (
    <div>
      <PageHead title="Flagged passengers" subtitle="Passengers who cancel after a driver accepts, or don't show up, are paused automatically. Repeated cases are flagged here and cannot book until you clear them. Drivers never see these flags." />
      
      <div className="mt-2">
        {list.error && !list.data ? <ErrorNote error={list.error} />
          : <DataTable rows={list.data} columns={cols} rowKey={(p) => p.id} searchPlaceholder="Search name, phone or status" />}
      </div>
    </div>
  )
}
