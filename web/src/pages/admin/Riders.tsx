import { useEffect, useState } from 'react'
import { Modal, ViewableImage } from '../../components/ui'
import { privateImage } from '../../lib/api'
import { ago } from '../../lib/format'
import { ErrorNote, PageHead, Pill, act, apost, usePatch } from './aui'
import DataTable, { type Col } from './DataTable'
import { usePoll } from '../../lib/hooks'

type AdminRider = {
  id: number; status: 'pending' | 'active' | 'rejected' | 'suspended'; name: string | null; phone: string; code: string | null
  vehicle: string; vehicle_type: string; plate_no: string | null
  id_type: string; id_number: string; has_id_photo: boolean; has_selfie: boolean; has_or?: boolean; has_cr?: boolean; review_note: string | null
  licence_class?: string | null; licence_expires_on?: string | null; registration_expires_on?: string | null
  face_status: 'needed' | 'passed' | 'failed' | null; face_score: number | null; face_checked_at: string | null; approve_at?: string | null; needs_check?: boolean
  is_online: boolean; busy: boolean; applied_at: string; rating_avg: number; rating_count: number; jobs_count: number
}
type Data = { can_approve: boolean; riders: AdminRider[]; counts: Record<string, number> }

const TONE = { pending: 'amber', active: 'green', rejected: 'red', suspended: 'slate' } as const
const TABS = [['pending', 'Applications'], ['check', 'To spot-check'], ['active', 'Active'], ['suspended', 'Suspended'], ['rejected', 'Rejected'], ['', 'All']] as const

/**
 * LazeePH staff review rider applications, approve, reject, suspend and reactivate riders.
 * Most applicants are approved automatically once their live face matches their licence.
 */
export function Riders() {
  const base = '/admin/riders'
  const [tab, setTab] = useState<string>('pending')
  // Refreshes itself, so new applications appear without reloading the page.
  const { data, error: pollError, reload } = usePoll<Data>(`${base}${tab ? `?status=${tab}` : ''}`, 15000, 'admin')
  const error = pollError?.message ?? null
  const [open, setOpen] = useState<AdminRider | null>(null)
  const rows = usePatch<AdminRider>((r) => r.id)
  const tabs = TABS.map(([k, l]) => <button key={k} className={`c-tab ${tab === k ? 'c-tab-on' : ''}`} onClick={() => setTab(k)}>{l}{k && data?.counts[k] ? <span className="ml-1.5 tabular-nums text-console-mute">{data.counts[k]}</span> : null}</button>)
  const columns: Col<AdminRider>[] = [
    { key: 'rider', label: 'Rider', sort: (r) => r.name ?? '', text: (r) => `${r.name ?? ''} ${r.code ?? ''} ${r.phone}`,
      render: (r) => <><p className="font-semibold text-white">{r.name ?? '—'}</p><p className="font-mono text-xs text-console-mute">{r.code ?? r.phone}{r.code && ` · ${r.phone}`}</p></> },
    { key: 'vehicle', label: 'Vehicle', sort: (r) => r.vehicle, text: (r) => `${r.vehicle} ${r.plate_no ?? ''}`,
      render: (r) => <>{r.vehicle}{r.plate_no && <p className="font-mono text-xs text-console-mute">{r.plate_no}</p>}</> },
    { key: 'status', label: 'Status', sort: (r) => r.status, render: (r) => <><Pill tone={TONE[r.status]}>{r.status === 'pending' ? (r.approve_at ? 'Verified, approving' : r.face_status === 'passed' ? 'For your review' : 'Face check pending') : r.status[0].toUpperCase() + r.status.slice(1)}</Pill>
      {r.needs_check && <span className="ml-1.5"><Pill tone="amber">Spot-check</Pill></span>}
      {r.status === 'active' && <p className="mt-1 text-xs text-console-mute">{r.busy ? 'On a job' : r.is_online ? 'Online' : 'Offline'}</p>}
      {r.status === 'pending' && <p className="mt-1 text-xs text-console-mute">applied {ago(r.applied_at)}{r.approve_at ? ` · auto-approves at ${new Date(r.approve_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</p>}</> },
    { key: 'jobs', label: 'Jobs', sort: (r) => r.jobs_count, className: 'tabular-nums',
      render: (r) => <>{r.jobs_count}{r.rating_count > 0 && <p className="text-xs text-console-mute">{r.rating_avg.toFixed(1)}★ ({r.rating_count})</p>}</> },
    { key: 'open', label: '', align: 'right', render: (r) => <button className={r.status === 'pending' ? 'c-btn-primary' : 'c-btn-ghost'} onClick={() => setOpen(r)}>{r.status === 'pending' ? 'Review' : 'Open'}</button> },
  ]

  return (
    <>
      <PageHead title="Riders" subtitle="Riders whose live face matches their licence are approved automatically. Review the rest here, and suspend a rider for safety." />
      <ErrorNote error={error} />
      <DataTable<AdminRider> rows={data ? data.riders.map(rows.view).filter((r) => !tab || (tab === 'check' ? r.needs_check : r.status === tab)) : null} columns={columns} rowKey={(r) => r.id} filters={tabs} resetKey={tab} minWidth={640}
        searchPlaceholder="Name, code, phone, plate" empty="No riders here." />
      {open && data && <RiderSheet r={open} base={base} canApprove={data.can_approve} onClose={() => setOpen(null)} onSaved={reload} mark={(p) => rows.set(open, p)} />}
    </>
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

function RiderSheet({ r, base, canApprove, onClose, onSaved, mark }: { r: AdminRider; base: string; canApprove: boolean; onClose: () => void; onSaved: () => void; mark: (p: Partial<AdminRider>) => () => void }) {
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const decide = async (decision: 'approve' | 'reject' | 'suspend' | 'reactivate' | 'confirm') => {
    if ((decision === 'reject' || decision === 'suspend') && !note.trim()) { setErr('Write the reason first. The rider sees it.'); return }
    // Shown as done at once; if the server refuses, the row goes back and the reason pops up.
    const status = ({ approve: 'active', reject: 'rejected', suspend: 'suspended', reactivate: 'active', confirm: r.status } as const)[decision]
    const who = r.name ?? 'Rider'
    onClose()
    void act(() => apost(`${base}/${r.id}/decide`, { decision, note: note.trim() || undefined }), {
      done: { approve: `${who} approved`, reject: `${who} rejected`, suspend: `${who} suspended`, reactivate: `${who} reactivated`, confirm: `${who} checked` }[decision],
      apply: () => mark({ status, needs_check: false }), after: onSaved })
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
          : <p className="rounded-lg bg-console-panel2 px-3 py-2 text-xs text-console-mute">Approving riders needs the rider approval permission. You can only suspend an active rider for safety (for example after a complaint).</p>}
        {canAct && r.status !== 'rejected' && (
          <div><label htmlFor="r-note" className="mb-1 block text-console-mute">Note to the rider {r.status === 'pending' ? '(required to reject)' : r.status === 'active' ? '(required to suspend)' : ''}</label>
            <input id="r-note" className="c-field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder={r.status === 'active' ? 'Reason for suspension' : 'e.g. ID photo is blurry, please retake'} /></div>
        )}
        {r.review_note && <p className="text-xs text-console-mute">Last note: {r.review_note}</p>}
        <ErrorNote error={err} />
        <div className="flex flex-wrap justify-end gap-2 border-t border-console-line pt-4">
          {canApprove && r.status === 'pending' && <><button className="c-btn-ghost" onClick={() => decide('reject')}>Reject</button><button className="c-btn-primary" onClick={() => decide('approve')}>Approve rider</button></>}
          {r.status === 'active' && <button className="c-btn-danger" onClick={() => decide('suspend')}>Suspend</button>}
          {r.needs_check && <button className="c-btn-primary" onClick={() => decide('confirm')}>Looks right</button>}
          {canApprove && r.status === 'suspended' && <button className="c-btn-primary" onClick={() => decide('reactivate')}>Reactivate</button>}
        </div>
      </div>
    </Modal>
  )
}
