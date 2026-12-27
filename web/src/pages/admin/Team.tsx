import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import MapView, { type MarkerSpec } from '../../components/Map'
import { Modal } from '../../components/ui'
import { useConfig } from '../../lib/config'
import { SOS_LABEL, ago, dateTime, initials } from '../../lib/format'
import { Applications } from './Drivers'
import { ErrorNote, Loading, PageHead, Pager, Pill, Stat, Table, apost, can, statusTone, useLoad, useStaff } from './aui'

type Officer = {
  id: number; name: string; email: string; phone: string | null; badge_no: string | null; role: string; status: string; city_id: number | null
  last_login_at: string | null; on_duty: boolean; duty_changed_at: string | null
  post: { name: string | null; barangay_id: number | null; barangay: string | null; lat: number | null; lng: number | null; shift: string | null }
  sos: { incidents: number; actions: number; resolved: number; open_assigned: number; last_action_at: string | null }
}
type TeamData = { staff: Officer[]; barangays: { id: number; name: string }[]; can_deploy: boolean; can_manage: boolean; assignable_roles: string[] }

const ROLE: Record<string, string> = { ctramo_admin: 'CTRAMO admin', responder: 'Responder', city_admin: 'City admin', commerce_admin: 'Business admin', group_admin: 'Rider group owner', super_admin: 'Super admin' }
const SHIFTS = ['06:00–14:00', '14:00–22:00', '22:00–06:00', '08:00–17:00']

export default function Team() {
  const staff = useStaff()
  const team = useLoad<TeamData>('/admin/team')
  const [tab, setTab] = useState<'officers' | 'sos' | 'drivers'>('officers')
  const tabs = [['officers', 'Officers & deployment'], ['sos', 'SOS actions'], ...(can(staff, 'applications.review') ? [['drivers', 'Driver registrations']] : [])] as [typeof tab, string][]
  const d = team.data
  const onDuty = d?.staff.filter((s) => s.on_duty && s.status === 'active').length ?? 0
  return (
    <div>
      <PageHead title="User management" subtitle="Staff accounts and the tricycle team: where each officer is posted, who is on duty, who acted on each SOS, and driver registrations." />
      {d && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="On duty now" value={onDuty} sub={`of ${d.staff.filter((s) => s.status === 'active').length} active accounts`} live={onDuty > 0} />
          <Stat label="Posted to a location" value={d.staff.filter((s) => s.post.lat != null).length} sub="Shown on the deployment map" />
          <Stat label="SOS incidents handled" value={d.staff.reduce((n, s) => n + s.sos.incidents, 0)} sub={`${d.staff.reduce((n, s) => n + s.sos.resolved, 0)} resolved by the team`} />
          <Stat label="Open SOS assigned" value={d.staff.reduce((n, s) => n + s.sos.open_assigned, 0)} tone="red" sub="Still waiting to be resolved" />
        </div>
      )}
      <div className="mb-4 flex flex-wrap gap-1" role="tablist">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`c-tab ${tab === k ? 'c-tab-on' : ''}`}>{l}</button>)}
      </div>
      <ErrorNote error={team.error} />
      {tab === 'officers' && (d ? <Officers data={d} reload={team.reload} /> : <Loading />)}
      {tab === 'sos' && <SosActions officers={d?.staff ?? []} />}
      {tab === 'drivers' && <Applications embedded />}
    </div>
  )
}

// ---------------- Officers & deployment ----------------
function Officers({ data, reload }: { data: TeamData; reload: () => void }) {
  const { city } = useConfig()
  const me = useStaff()
  const [focus, setFocus] = useState<number | null>(null)
  const [deploying, setDeploying] = useState<Officer | null>(null)
  const [adding, setAdding] = useState(false)
  const [filter, setFilter] = useState<'all' | 'on' | 'off'>('all')
  const [err, setErr] = useState<string | null>(null)

  const list = data.staff.filter((s) => filter === 'all' || (filter === 'on' ? s.on_duty : !s.on_duty))
  const markers: MarkerSpec[] = useMemo(() => data.staff.filter((s) => s.post.lat != null && s.status === 'active').map((s) => ({
    id: `o${s.id}`, lat: s.post.lat!, lng: s.post.lng!, kind: focus === s.id ? 'officer-selected' : s.on_duty ? 'officer' : 'officer-off',
    label: `${s.name} · ${s.post.name ?? 'Post'} · ${s.on_duty ? 'on duty' : 'off duty'}`, onClick: () => setFocus(s.id),
  })), [data, focus])
  const fit = useMemo(() => markers.map((m) => [m.lng, m.lat] as [number, number]), [markers.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const focused = data.staff.find((s) => s.id === focus)
  const canEdit = (o: Officer) => data.can_manage && o.id !== me.id && data.assignable_roles.includes(o.role)

  const toggleStatus = async (o: Officer) => {
    if (!confirm(`${o.status === 'active' ? 'Suspend' : 'Reactivate'} ${o.name}? ${o.status === 'active' ? 'They will be signed out immediately.' : ''}`)) return
    try { await apost(`/admin/users/${o.id}`, { status: o.status === 'active' ? 'suspended' : 'active' }, 'PATCH'); reload() } catch (e: any) { setErr(e.message) }
  }

  return (
    <div className="space-y-4">
      <section className="c-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-console-line px-4 py-3">
          <h2 className="font-semibold text-white">Deployment map</h2>
          <div className="flex items-center gap-4 text-xs text-console-mute">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-blue-600" />On duty</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-gray-500" />Off duty</span>
          </div>
        </div>
        <div className="relative h-[360px]">
          <MapView dark styleUrl={city.map.dark_style_url} center={city.map.center} zoom={city.map.zoom} markers={markers} fit={fit.length ? fit : undefined} fitPadding={{ top: 60, bottom: 60, left: 60, right: 60 }} />
          {focused && (
            <div className="absolute left-3 top-3 w-[280px] rounded-2xl border border-console-line bg-console-panel/95 p-3.5 text-sm shadow-2xl backdrop-blur">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><p className="truncate font-semibold text-white">{focused.name}</p><p className="text-xs text-console-mute">{ROLE[focused.role]}{focused.badge_no && ` · ${focused.badge_no}`}</p></div>
                <button className="text-xs font-semibold text-console-mute hover:text-white" onClick={() => setFocus(null)}>Close</button>
              </div>
              <p className="mt-2 text-console-text">{focused.post.name}{focused.post.barangay && <span className="text-console-mute"> · {focused.post.barangay}</span>}</p>
              <p className="text-xs text-console-mute">{focused.post.shift ? `Shift ${focused.post.shift}` : 'No shift set'} · {focused.on_duty ? `on duty ${focused.duty_changed_at ? ago(focused.duty_changed_at) : ''}` : 'off duty'}</p>
              {focused.phone && <a className="mt-2 inline-block font-semibold text-console-link" href={`tel:${focused.phone}`}>Call {focused.phone}</a>}
            </div>
          )}
          {!markers.length && <p className="absolute inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-console-panel px-4 py-2 text-xs text-console-mute">No officer has a post yet. Use “Deploy” in the roster below.</p>}
        </div>
      </section>

      <section className="c-panel">
        <div className="flex flex-wrap items-center gap-2 border-b border-console-line px-4 py-3">
          <h2 className="mr-auto font-semibold text-white">Team roster</h2>
          {(['all', 'on', 'off'] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`c-tab ${filter === f ? 'c-tab-on' : ''}`}>{f === 'all' ? 'All' : f === 'on' ? 'On duty' : 'Off duty'}</button>)}
          {data.can_manage && <button className="c-btn-primary ml-2" onClick={() => setAdding(true)}>Add officer</button>}
        </div>
        <ErrorNote error={err} />
        <Table head={['Officer', 'Post', 'Duty', 'SOS handled', 'Last sign-in', 'Account', '']} empty={!list.length}>
          {list.map((o) => (
            <tr key={o.id} className={focus === o.id ? 'bg-console-panel2' : ''}>
              <td className="c-td">
                <button className="flex items-center gap-3 text-left" onClick={() => setFocus(o.post.lat != null ? o.id : null)}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-console-panel2 text-xs font-bold text-console-text">{initials(o.name)}</span>
                  <span><span className="block font-semibold text-white">{o.name}{o.id === me.id && <span className="font-normal text-console-mute"> (you)</span>}</span>
                    <span className="block text-xs text-console-mute">{ROLE[o.role] ?? o.role}{o.badge_no && <> · <span className="font-mono">{o.badge_no}</span></>}</span></span>
                </button>
              </td>
              <td className="c-td">{o.post.name ? <><span className="block text-white">{o.post.name}</span><span className="block text-xs text-console-mute">{[o.post.barangay, o.post.shift].filter(Boolean).join(' · ') || '—'}</span></> : <span className="text-console-mute">Not posted</span>}</td>
              <td className="c-td">{o.on_duty ? <Pill tone="green">On duty</Pill> : <Pill tone="slate">Off duty</Pill>}{o.duty_changed_at && <span className="mt-1 block text-xs text-console-mute">since {ago(o.duty_changed_at)}</span>}</td>
              <td className="c-td tabular-nums">
                {o.sos.incidents ? <><span className="text-white">{o.sos.incidents}</span> <span className="text-console-mute">incidents · {o.sos.resolved} resolved</span>{o.sos.open_assigned > 0 && <span className="block text-xs text-amber-300">{o.sos.open_assigned} open assigned</span>}</> : <span className="text-console-mute">None yet</span>}
              </td>
              <td className="c-td text-console-mute">{o.last_login_at ? dateTime(o.last_login_at) : 'Never'}</td>
              <td className="c-td"><Pill tone={statusTone(o.status)}>{o.status}</Pill></td>
              <td className="c-td whitespace-nowrap text-right">
                {data.can_deploy && <button className="c-btn-ghost" onClick={() => setDeploying(o)}>Deploy</button>}
                {canEdit(o) && <button className="c-btn-ghost ml-1.5" onClick={() => toggleStatus(o)}>{o.status === 'active' ? 'Suspend' : 'Reactivate'}</button>}
                {canEdit(o) && me.role === 'super_admin' && <button className="c-btn-ghost ml-1.5" title="Lost phone: they set up two-step sign-in again at their next sign-in" onClick={async () => {
                  if (!confirm(`Reset two-step sign-in for ${o.name}? They will be signed out and set it up again.`)) return
                  try { await apost(`/admin/users/${o.id}`, { reset_two_factor: true }, 'PATCH'); reload() } catch (e: any) { setErr(e.message) }
                }}>Reset 2-step</button>}
              </td>
            </tr>
          ))}
        </Table>
      </section>

      <div className="c-panel p-4 text-sm text-console-mute">
        <p className="font-semibold text-white">Who can do what</p>
        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
          <li><b className="text-white">CTRAMO admin</b>: accreditation, drivers, bookings, live map, SOS handling on a summary view, and this team page (can add CTRAMO admins and responders).</li>
          <li><b className="text-white">Responder</b>: full SOS details (passenger identity, exact location) and the response workflow.</li>
          <li><b className="text-white">City admin</b>: everything for the city, including city admin accounts, settings and the audit trail.</li>
          <li><b className="text-white">Super admin</b>: every city and platform configuration.</li>
        </ul>
      </div>

      {deploying && <DeployModal officer={deploying} barangays={data.barangays} onClose={() => setDeploying(null)} onSaved={() => { setDeploying(null); reload() }} />}
      {adding && <AddOfficer roles={data.assignable_roles} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload() }} />}
    </div>
  )
}

function DeployModal({ officer: o, barangays, onClose, onSaved }: { officer: Officer; barangays: TeamData['barangays']; onClose: () => void; onSaved: () => void }) {
  const { city } = useConfig()
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(o.post.lat != null ? { lat: o.post.lat, lng: o.post.lng! } : null)
  const [onDuty, setOnDuty] = useState(o.on_duty)
  const [shift, setShift] = useState(o.post.shift ?? '')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const markers: MarkerSpec[] = pin ? [{ id: 'pin', lat: pin.lat, lng: pin.lng, kind: 'officer-selected' }] : []
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null); setBusy(true)
    const f = new FormData(e.currentTarget)
    try {
      await apost(`/admin/team/${o.id}/deployment`, {
        badge_no: f.get('badge_no') || null, post_name: f.get('post_name') || null, post_barangay_id: Number(f.get('post_barangay_id')) || null,
        post_lat: pin?.lat ?? null, post_lng: pin?.lng ?? null, shift: shift || null, on_duty: onDuty,
      }, 'PATCH')
      onSaved()
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Deploy ${o.name}`} dark>
      <form onSubmit={save} className="space-y-3 text-sm">
        <div className="grid grid-cols-2 gap-3">
          <div><label htmlFor="d-badge" className="mb-1 block text-console-mute">Badge / ID no.</label><input id="d-badge" name="badge_no" className="c-field font-mono" defaultValue={o.badge_no ?? ''} /></div>
          <div><label htmlFor="d-shift" className="mb-1 block text-console-mute">Shift</label>
            <input id="d-shift" list="shifts" className="c-field" value={shift} onChange={(e) => setShift(e.target.value)} placeholder="06:00–14:00" />
            <datalist id="shifts">{SHIFTS.map((s) => <option key={s} value={s} />)}</datalist></div>
        </div>
        <div><label htmlFor="d-post" className="mb-1 block text-console-mute">Post</label><input id="d-post" name="post_name" className="c-field" defaultValue={o.post.name ?? ''} placeholder="e.g. Public market terminal" /></div>
        <div><label htmlFor="d-brgy" className="mb-1 block text-console-mute">Barangay</label>
          <select id="d-brgy" name="post_barangay_id" className="c-field" defaultValue={o.post.barangay_id ?? ''}><option value="">—</option>{barangays.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
        <div>
          <p className="mb-1 flex items-center justify-between text-console-mute"><span>Location: click the map to place the post</span>{pin && <button type="button" className="text-xs font-semibold hover:text-white" onClick={() => setPin(null)}>Clear</button>}</p>
          <div className="h-[220px] overflow-hidden rounded-xl border border-console-line">
            <MapView dark controls={false} styleUrl={city.map.dark_style_url} center={pin ? [pin.lng, pin.lat] : city.map.center} zoom={15} markers={markers} onMapClick={(lng, lat) => setPin({ lat, lng })} />
          </div>
        </div>
        <label className="flex items-center gap-2.5 rounded-xl bg-console-panel2 px-3 py-2.5 text-console-text"><input type="checkbox" checked={onDuty} onChange={(e) => setOnDuty(e.target.checked)} /> On duty now</label>
        <ErrorNote error={err} />
        <button className="c-btn-primary w-full" disabled={busy}>Save deployment</button>
      </form>
    </Modal>
  )
}

function AddOfficer({ roles, onClose, onSaved }: { roles: string[]; onClose: () => void; onSaved: () => void }) {
  const staff = useStaff()
  const cities = useLoad<any[]>(staff.role === 'super_admin' ? '/admin/cities' : null)
  const [err, setErr] = useState<string | null>(null)
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null)
    const body = Object.fromEntries([...new FormData(e.currentTarget).entries()].filter(([, v]) => v !== ''))
    try { await apost('/admin/users', body); onSaved() } catch (e: any) { setErr(e.message) }
  }
  return (
    <Modal open onClose={onClose} title="Add officer" dark>
      <form onSubmit={add} className="space-y-3 text-sm">
        {[['name', 'Full name', 'text', true], ['email', 'Work email (used to sign in)', 'email', true], ['badge_no', 'Badge / ID no.', 'text', false], ['phone', 'Mobile', 'tel', false],
          ['password', 'Initial password: 12+ characters with upper, lower, number and symbol', 'password', true]].map(([n, l, t, req]) => (
          <div key={n as string}><label htmlFor={`u-${n}`} className="mb-1 block text-console-mute">{l}</label><input id={`u-${n}`} name={n as string} type={t as string} required={req as boolean} className="c-field" autoComplete="off" /></div>
        ))}
        <div><label htmlFor="u-role" className="mb-1 block text-console-mute">Role</label><select id="u-role" name="role" className="c-field">{roles.map((r) => <option key={r} value={r}>{ROLE[r] ?? r}</option>)}</select></div>
        {staff.role === 'super_admin' && <div><label htmlFor="u-city" className="mb-1 block text-console-mute">City</label><select id="u-city" name="city_id" className="c-field">{cities.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
        <p className="text-xs text-console-mute">Ask them to change the password after their first sign-in. You can set their post afterwards with “Deploy”.</p>
        <ErrorNote error={err} />
        <button className="c-btn-primary w-full">Create account</button>
      </form>
    </Modal>
  )
}

// ---------------- SOS actions (who did what) ----------------
function SosActions({ officers }: { officers: Officer[] }) {
  const nav = useNavigate()
  const [actor, setActor] = useState('')
  const [page, setPage] = useState(1)
  const log = useLoad<any>(`/admin/team/sos-actions?page=${page}${actor ? `&actor_id=${actor}` : ''}`)
  const describe = (l: any) => l.action === 'status' ? <>Marked <b className="text-white">{SOS_LABEL[l.to]?.toLowerCase() ?? l.to}</b>{l.from && <span className="text-console-mute"> (was {SOS_LABEL[l.from]?.toLowerCase() ?? l.from})</span>}</>
    : l.action === 'assigned' ? <>Assigned a responder</> : <>Added a note</>
  return (
    <section className="c-panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-console-line px-4 py-3">
        <h2 className="mr-auto font-semibold text-white">Who took action on SOS incidents</h2>
        <label htmlFor="sa-actor" className="sr-only">Officer</label>
        <select id="sa-actor" className="c-field max-w-[240px]" value={actor} onChange={(e) => { setActor(e.target.value); setPage(1) }}>
          <option value="">All officers</option>{officers.filter((o) => o.sos.actions > 0).map((o) => <option key={o.id} value={o.id}>{o.name} ({o.sos.actions})</option>)}
        </select>
      </div>
      {!log.data ? <Loading /> : <>
        <Table head={['When', 'Officer', 'Incident', 'Action', 'Notes']} empty={!log.data.data.length}>
          {log.data.data.map((l: any) => (
            <tr key={l.id}>
              <td className="c-td whitespace-nowrap text-console-mute">{dateTime(l.at)}</td>
              <td className="c-td"><span className="block font-semibold text-white">{l.actor.name}</span><span className="text-xs text-console-mute">{ROLE[l.actor.role] ?? l.actor.role}</span></td>
              <td className="c-td">{l.incident.reference ? <button className="font-mono text-console-link hover:underline" onClick={() => nav(`/admin/sos/${l.incident.id}`)}>{l.incident.reference}</button> : '—'}</td>
              <td className="c-td">{describe(l)}</td>
              <td className="c-td max-w-[360px] text-console-mute"><span className="line-clamp-2">{l.notes ?? '—'}</span></td>
            </tr>
          ))}
        </Table>
        <Pager page={log.data.current_page} last={log.data.last_page} onPage={setPage} />
      </>}
    </section>
  )
}
