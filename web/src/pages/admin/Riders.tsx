import { useEffect, useState } from 'react'
import { Modal, ViewableImage } from '../../components/ui'
import { api, privateImage } from '../../lib/api'
import { ago } from '../../lib/format'
import { ErrorNote, Loading, PageHead, Pill, Table, apost } from './aui'
import { usePoll } from '../../lib/hooks'

type AdminRider = {
  id: number; status: 'pending' | 'active' | 'rejected' | 'suspended'; name: string | null; phone: string; code: string | null
  group: string | null; group_color: string | null; group_id: number | null; vehicle: string; vehicle_type: string; plate_no: string | null
  id_type: string; id_number: string; has_id_photo: boolean; has_selfie: boolean; has_or?: boolean; has_cr?: boolean; review_note: string | null
  licence_class?: string | null; licence_expires_on?: string | null; registration_expires_on?: string | null
  face_status: 'needed' | 'passed' | 'failed' | null; face_score: number | null; face_checked_at: string | null; approve_at?: string | null; needs_check?: boolean
  is_online: boolean; busy: boolean; applied_at: string; rating_avg: number; rating_count: number; jobs_count: number
}
type Admin = { id: number; name: string; email: string; status: string; last_login_at: string | null }
type Group = { id: number; name: string; color: string; contact_phone: string | null; status: string; active_riders: number; pending_riders: number; admins: Admin[] }
type Data = { mode: 'owner' | 'admin'; can_approve: boolean; riders: AdminRider[]; counts: Record<string, number>; groups: Group[]; vehicles: Record<string, string>; id_types: string[] }

const TONE = { pending: 'amber', active: 'green', rejected: 'red', suspended: 'slate' } as const
const TABS = [['pending', 'Applications'], ['check', 'To spot-check'], ['active', 'Active'], ['suspended', 'Suspended'], ['rejected', 'Rejected'], ['', 'All']] as const

/**
 * Two views of riders:
 * - owner (rider group owner / in-charge): registers riders and approves applications for their own group.
 * - admin (Business / super admin): reviews applications, approves, rejects, suspends and reactivates every rider.
 *   Most applicants are approved automatically once their live face matches their licence.
 */
export function Riders({ mode = 'admin' }: { mode?: 'owner' | 'admin' }) {
  const owner = mode === 'owner'
  const base = owner ? '/admin/my-group/riders' : '/admin/riders'
  const [tab, setTab] = useState<string>('pending')
  // Refreshes itself, so new applications appear without reloading the page.
  const { data, error: pollError, reload } = usePoll<Data>(`${base}${tab ? `?status=${tab}` : ''}`, 15000, 'admin')
  const error = pollError?.message ?? null
  const [open, setOpen] = useState<AdminRider | null>(null)
  const [adding, setAdding] = useState(false)
  const g = owner ? data?.groups[0] : null
  const tabs = (
    <div className="mb-3 flex flex-wrap gap-1">
      {TABS.map(([k, l]) => <button key={k} className={`c-tab ${tab === k ? 'c-tab-on' : ''}`} onClick={() => setTab(k)}>{l}{k && data?.counts[k] ? <span className="ml-1.5 tabular-nums text-console-mute">{data.counts[k]}</span> : null}</button>)}
    </div>
  )
  const list = !data ? <Loading /> : (
    <div className="c-panel overflow-hidden">
      <Table head={['Rider', 'Vehicle', 'Status', 'Jobs', '']} empty={!data.riders.length}>
        {data.riders.map((r) => (
          <tr key={r.id}>
            <td className="c-td"><p className="font-semibold text-white">{r.name ?? '—'}</p><p className="font-mono text-xs text-console-mute">{r.code ?? r.phone}{r.code && ` · ${r.phone}`}</p></td>
            <td className="c-td">{r.vehicle}{r.plate_no && <p className="font-mono text-xs text-console-mute">{r.plate_no}</p>}</td>
            <td className="c-td"><Pill tone={TONE[r.status]}>{r.status === 'pending' ? (r.approve_at ? 'Verified, approving' : r.face_status === 'passed' ? 'For your review' : 'Face check pending') : r.status[0].toUpperCase() + r.status.slice(1)}</Pill>
              {r.needs_check && <span className="ml-1.5"><Pill tone="amber">Spot-check</Pill></span>}
              {r.status === 'active' && <p className="mt-1 text-xs text-console-mute">{r.busy ? 'On a job' : r.is_online ? 'Online' : 'Offline'}</p>}
              {r.status === 'pending' && <p className="mt-1 text-xs text-console-mute">applied {ago(r.applied_at)}{r.approve_at ? ` · auto-approves at ${new Date(r.approve_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</p>}</td>
            <td className="c-td tabular-nums">{r.jobs_count}{r.rating_count > 0 && <p className="text-xs text-console-mute">{r.rating_avg.toFixed(1)}★ ({r.rating_count})</p>}</td>
            <td className="c-td text-right"><button className={r.status === 'pending' ? 'c-btn-primary' : 'c-btn-ghost'} onClick={() => setOpen(r)}>{r.status === 'pending' ? 'Review' : 'Open'}</button></td>
          </tr>
        ))}
      </Table>
    </div>
  )

  return (
    <>
      {owner ? (
        <PageHead title={`${g?.name ?? 'Your group'} riders`} subtitle="You register and approve the riders in your group. Check the ID and selfie, and that you know the person."
          actions={<button className="c-btn-primary" onClick={() => setAdding(true)}>Register a rider</button>} />
      ) : (
        <PageHead title="Riders" subtitle="Riders whose live face matches their licence are approved automatically. Review the rest here, and suspend a rider for safety." />
      )}
      <ErrorNote error={error} />
      {owner ? <>{tabs}{list}</> : (
        <>
          {tabs}{list}
        </>
      )}
      {open && data && <RiderSheet r={open} base={base} canApprove={data.can_approve} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload() }} />}
      {adding && data && <RegisterRider data={data} groupName={g?.name ?? 'your group'} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setTab('active'); reload() }} />}
    </>
  )
}

/** Group owner adds a rider they know. The rider signs in to the Rider app with this number; no application needed. */
function RegisterRider({ data, groupName, onClose, onSaved }: { data: Data; groupName: string; onClose: () => void; onSaved: () => void }) {
  const [vehicle, setVehicle] = useState('motorcycle')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setErr(null)
    const fd = new FormData(e.currentTarget)
    for (const k of ['id_photo', 'selfie']) if (!(fd.get(k) as File)?.size) fd.delete(k)
    try { await api('/admin/my-group/riders', { scope: 'admin', body: fd }); onSaved() } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const plate = vehicle === 'motorcycle' || vehicle === 'tricycle'
  return (
    <Modal open dark title={`Register a ${groupName} rider`} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="sm:col-span-2"><label htmlFor="rr-name" className="mb-1 block text-console-mute">Full name (as on the ID)</label><input id="rr-name" name="name" required minLength={2} maxLength={80} className="c-field" autoComplete="off" /></div>
        <div><label htmlFor="rr-phone" className="mb-1 block text-console-mute">Mobile number (their login)</label><input id="rr-phone" name="phone" required inputMode="tel" placeholder="09XX XXX XXXX" className="c-field" autoComplete="off" /></div>
        <div><label htmlFor="rr-veh" className="mb-1 block text-console-mute">Vehicle</label>
          <select id="rr-veh" name="vehicle_type" className="c-field" value={vehicle} onChange={(e) => setVehicle(e.target.value)}>{Object.entries(data.vehicles).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        {plate && <div><label htmlFor="rr-plate" className="mb-1 block text-console-mute">Plate number</label><input id="rr-plate" name="plate_no" required maxLength={20} className="c-field uppercase" autoComplete="off" /></div>}
        <div><label htmlFor="rr-idt" className="mb-1 block text-console-mute">ID type</label>
          <select id="rr-idt" name="id_type" className="c-field">{data.id_types.map((t) => <option key={t}>{t}</option>)}</select></div>
        <div><label htmlFor="rr-idn" className="mb-1 block text-console-mute">ID number</label><input id="rr-idn" name="id_number" required minLength={4} maxLength={60} className="c-field" autoComplete="off" /></div>
        <div><label htmlFor="rr-idp" className="mb-1 block text-console-mute">ID photo (optional)</label><input id="rr-idp" name="id_photo" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-xs text-console-mute file:mr-2 file:rounded-lg file:border-0 file:bg-console-panel2 file:px-3 file:py-1.5 file:text-console-text" /></div>
        <div><label htmlFor="rr-self" className="mb-1 block text-console-mute">Selfie with ID (optional)</label><input id="rr-self" name="selfie" type="file" accept="image/jpeg,image/png,image/webp" capture="user" className="block w-full text-xs text-console-mute file:mr-2 file:rounded-lg file:border-0 file:bg-console-panel2 file:px-3 file:py-1.5 file:text-console-text" /></div>
        <p className="text-xs text-console-mute sm:col-span-2">The rider is active right away. They open the Rider app, sign in with this number (a code is sent), and go online. You are responsible for checking who they are.</p>
        <div className="sm:col-span-2"><ErrorNote error={err} /></div>
        <button className="c-btn-primary sm:col-span-2" disabled={busy}>Register rider</button>
      </form>
    </Modal>
  )
}

function Doc({ path, label }: { path: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let url: string | null = null, live = true
    privateImage(path, 'admin').then((u) => { url = u; if (live) setSrc(u); else URL.revokeObjectURL(u) }).catch(() => setFailed(true))
    return () => { live = false; if (url) URL.revokeObjectURL(url) }
  }, [path])
  return (
    <figure>
      <figcaption className="mb-1 text-xs text-console-mute">{label}</figcaption>
      <div className="grid aspect-[4/3] place-items-center overflow-hidden rounded-xl border border-console-line bg-black/30">
        {failed ? <span className="text-xs text-console-mute">Not available</span> : src ? <ViewableImage src={src} alt={label} className="h-full w-full" /> : <span className="text-xs text-console-mute">Loading…</span>}
      </div>
    </figure>
  )
}

function RiderSheet({ r, base, canApprove, onClose, onSaved }: { r: AdminRider; base: string; canApprove: boolean; onClose: () => void; onSaved: () => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const decide = async (decision: 'approve' | 'reject' | 'suspend' | 'reactivate' | 'confirm') => {
    if ((decision === 'reject' || decision === 'suspend') && !note.trim()) { setErr('Write the reason first. The rider sees it.'); return }
    setBusy(true); setErr(null)
    try { await apost(`${base}/${r.id}/decide`, { decision, note: note.trim() || undefined }); onSaved() }
    catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const canAct = canApprove || r.status === 'active'
  const today = new Date().toLocaleDateString('en-CA')
  return (
    <Modal open onClose={onClose} title={r.name ?? 'Rider'} dark>
      <div className="space-y-4 text-sm">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <div><dt className="text-xs text-console-mute">Mobile</dt><dd className="font-mono">{r.phone}</dd></div>
          <div><dt className="text-xs text-console-mute">Rider code</dt><dd className="font-mono">{r.code ?? 'Assigned on approval'}</dd></div>
          <div><dt className="text-xs text-console-mute">Vehicle</dt><dd>{r.vehicle}{r.plate_no && ` · ${r.plate_no}`}</dd></div>
          <div><dt className="text-xs text-console-mute">{r.id_type}</dt><dd className="font-mono">{r.id_number}</dd></div>
          {r.licence_class && <div><dt className="text-xs text-console-mute">Licence type</dt><dd>{r.licence_class === 'professional' ? 'Professional' : 'Non-professional'}</dd></div>}
          {r.licence_expires_on && <div><dt className="text-xs text-console-mute">Licence expires</dt><dd className={r.licence_expires_on < today ? 'text-red-300' : ''}>{r.licence_expires_on}</dd></div>}
          {r.registration_expires_on && <div><dt className="text-xs text-console-mute">Registration (OR) valid until</dt><dd className={r.registration_expires_on < today ? 'text-red-300' : ''}>{r.registration_expires_on}</dd></div>}
        </dl>
        <div className="grid grid-cols-2 gap-3">
          {r.has_id_photo ? <Doc path={`${base}/${r.id}/files/id`} label="ID photo" /> : <p className="text-console-mute">No ID photo</p>}
          {r.has_selfie ? <Doc path={`${base}/${r.id}/files/selfie`} label={r.face_status === 'passed' ? 'Live face check photo' : 'Selfie'} /> : <p className="text-console-mute">No selfie</p>}
          {r.has_or && <Doc path={`${base}/${r.id}/files/or`} label="OR (Official Receipt)" />}
          {r.has_cr && <Doc path={`${base}/${r.id}/files/cr`} label="CR (Certificate of Registration)" />}
        </div>
        {r.face_status && (
          <p className={`rounded-lg px-3 py-2 text-xs ${r.face_status === 'passed' ? 'bg-emerald-500/10 text-emerald-200' : 'bg-amber-500/10 text-amber-100'}`}>
            {r.face_status === 'passed'
              ? <>Live face check passed{r.face_score != null && <> · match with ID {Math.round(r.face_score * 100)}%</>}: a real, moving face (not a photo or screen), the same person as the ID photo, and not on another account. Still compare the two photos yourself.</>
              : r.face_status === 'failed' ? 'Face check not passed yet. The rider can try again; they can’t be approved until it passes.'
              : 'Waiting for the rider to do the live face check. They can’t be approved until it passes.'}
          </p>
        )}
        {r.needs_check && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-100">Approved automatically. Compare the licence photo with the live face check photo and the name. “Looks right” lifts the new-rider limit (parcels and Pabakal budgets up to ₱1,000); Suspend if something is wrong.</p>}
        {canApprove
          ? <p className="text-xs text-console-mute">Check: the face matches, the name matches the licence, the licence and OR are not expired, and the plate on the OR/CR matches.</p>
          : <p className="rounded-lg bg-console-panel2 px-3 py-2 text-xs text-console-mute">{r.group ?? 'The group'}’s owner approves this rider. You can only suspend an active rider for safety (for example after a complaint).</p>}
        {canAct && r.status !== 'rejected' && (
          <div><label htmlFor="r-note" className="mb-1 block text-console-mute">Note to the rider {r.status === 'pending' ? '(required to reject)' : r.status === 'active' ? '(required to suspend)' : ''}</label>
            <input id="r-note" className="c-field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder={r.status === 'active' ? 'Reason for suspension' : 'e.g. ID photo is blurry, please retake'} /></div>
        )}
        {r.review_note && <p className="text-xs text-console-mute">Last note: {r.review_note}</p>}
        <ErrorNote error={err} />
        <div className="flex flex-wrap justify-end gap-2 border-t border-console-line pt-4">
          {canApprove && r.status === 'pending' && <><button className="c-btn-ghost" disabled={busy} onClick={() => decide('reject')}>Reject</button><button className="c-btn-primary" disabled={busy} onClick={() => decide('approve')}>Approve rider</button></>}
          {r.status === 'active' && <button className="c-btn-danger" disabled={busy} onClick={() => decide('suspend')}>Suspend</button>}
          {r.needs_check && <button className="c-btn-primary" disabled={busy} onClick={() => decide('confirm')}>Looks right</button>}
          {canApprove && r.status === 'suspended' && <button className="c-btn-primary" disabled={busy} onClick={() => decide('reactivate')}>Reactivate</button>}
        </div>
      </div>
    </Modal>
  )
}
