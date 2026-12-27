import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Modal, ViewableImage } from '../../components/ui'
import { API_BASE, auth } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { ErrorNote, Loading, PageHead, Pager, Pill, Table, apost, can, statusTone, useLoad, useStaff } from './aui'

// ---------------- Applications ----------------
export function Applications({ embedded = false }: { embedded?: boolean } = {}) {
  const [status, setStatus] = useState('pending')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<number | null>(null)
  const list = useLoad<any>(`/admin/applications?status=${status}&q=${encodeURIComponent(q)}&page=${page}`)
  return (
    <div>
      {!embedded && <PageHead title="Driver applications" subtitle="Review accreditation requests. A driver can only accept bookings after approval." />}
      <div className="mb-3 flex flex-wrap gap-2">
        {['pending', 'needs_documents', 'approved', 'rejected'].map((s) => (
          <button key={s} onClick={() => { setStatus(s); setPage(1) }} className={`c-tab capitalize ${status === s ? 'c-tab-on' : ''}`}>{s.replace('_', ' ')}</button>
        ))}
        <label htmlFor="aq" className="sr-only">Search</label>
        <input id="aq" className="c-field ml-auto max-w-xs" placeholder="Name, plate, phone, reference" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
      </div>
      <section className="c-panel">
        {!list.data ? <Loading /> : (
          <>
            <Table head={['Reference', 'Applicant', 'Plate', 'Franchise', 'License expiry', 'Submitted', 'Status']} empty={!list.data.data.length}>
              {list.data.data.map((a: any) => (
                <tr key={a.id} className="cursor-pointer hover:bg-console-panel2" onClick={() => setOpen(a.id)}>
                  <td className="c-td font-mono text-xs"><button className="underline-offset-2 hover:underline" onClick={() => setOpen(a.id)}>{a.reference}</button></td>
                  <td className="c-td">{a.full_name}<span className="block text-xs text-console-mute">{a.phone}{a.barangay ? ` · ${a.barangay.name}` : ''}</span></td>
                  <td className="c-td font-mono">{a.plate_no}</td><td className="c-td">{a.franchise_no}</td>
                  <td className="c-td">{a.license_expiry?.slice(0, 10)}</td><td className="c-td text-console-mute">{dateTime(a.created_at)}</td>
                  <td className="c-td"><Pill tone={statusTone(a.status)}>{a.status.replace('_', ' ')}</Pill></td>
                </tr>
              ))}
            </Table>
            <Pager page={list.data.current_page} last={list.data.last_page} onPage={setPage} />
          </>
        )}
      </section>
      {open && <ApplicationDetail id={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); list.reload() }} />}
    </div>
  )
}

/** Private files are fetched with the admin token and shown as blob URLs (never public links). */
function SecureImage({ path, label }: { path: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [isPdf, setIsPdf] = useState(false)
  useEffect(() => {
    let u: string | null = null
    fetch(API_BASE + path, { headers: { Authorization: `Bearer ${auth.get('admin')}` } }).then(async (r) => {
      if (!r.ok) return
      const b = await r.blob(); setIsPdf(b.type === 'application/pdf'); u = URL.createObjectURL(b); setUrl(u)
    })
    return () => { if (u) URL.revokeObjectURL(u) }
  }, [path])
  if (!url) return <div className="grid h-32 place-items-center rounded-lg bg-console-panel2 text-xs text-console-mute">{label}</div>
  return isPdf ? <a href={url} target="_blank" rel="noreferrer" className="grid h-32 place-items-center rounded-lg bg-console-panel2 text-sm text-console-link underline">{label} (PDF)</a>
    : <ViewableImage src={url} alt={label} fit="cover" className="h-32 w-full overflow-hidden rounded-lg" />
}

function ApplicationDetail({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: () => void }) {
  const { data } = useLoad<any>(`/admin/applications/${id}`)
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const decide = async (path: string) => {
    setBusy(true); setErr(null)
    try { const r = await apost(`/admin/applications/${id}/${path}`, { notes: notes || undefined }); if (r.driver_code) setResult(r.driver_code); else onDone() }
    catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={data ? `Application ${data.reference}` : 'Application'} dark>
      {!data ? <Loading /> : result ? (
        <div className="space-y-3 text-center"><p className="text-lg font-bold text-white">Approved</p><p className="text-console-mute">Official driver ID</p><p className="font-mono text-2xl font-bold text-emerald-300">{result}</p><button className="c-btn-primary w-full" onClick={onDone}>Done</button></div>
      ) : (
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-2">{data.files.map((f: any) => <div key={f.key}><SecureImage path={`/admin/applications/${id}/files/${f.key}`} label={f.label} /><p className="mt-1 truncate text-xs text-console-mute">{f.label}</p></div>)}</div>
          <dl className="grid grid-cols-2 gap-3">
            {[['Name', data.full_name], ['Phone', data.phone], ['Address', data.address], ['Barangay', data.barangay?.name ?? '—'], ['License no.', data.license_no], ['License expiry', data.license_expiry?.slice(0, 10)],
              ['Plate', data.plate_no], ['Body no.', data.body_no ?? '—'], ['Franchise / MTOP', data.franchise_no], ['Franchise expiry', data.franchise_expiry?.slice(0, 10) ?? '—'], ['Vehicle', `${data.vehicle_color ?? ''} ${data.vehicle_make ?? ''}`.trim() || '—'], ['Status', data.status]]
              .map(([k, v]) => <div key={k}><dt className="text-console-mute">{k}</dt><dd className="text-white">{v}</dd></div>)}
          </dl>
          {data.review_notes && <p className="rounded-lg bg-console-panel2 p-3 text-console-mute">Previous notes: {data.review_notes}</p>}
          {['pending', 'needs_documents'].includes(data.status) && (
            <>
              <label htmlFor="rn" className="block text-console-mute">Review notes (required to reject or request documents)</label>
              <textarea id="rn" className="c-field min-h-[70px] py-2" value={notes} onChange={(e) => setNotes(e.target.value)} />
              <ErrorNote error={err} />
              <div className="grid grid-cols-3 gap-2">
                <button className="c-btn-danger" disabled={busy || !notes.trim()} onClick={() => decide('reject')}>Reject</button>
                <button className="c-btn-ghost" disabled={busy || !notes.trim()} onClick={() => decide('request-documents')}>Request docs</button>
                <button className="c-btn-primary" disabled={busy} onClick={() => decide('approve')}>Approve</button>
              </div>
              <p className="text-xs text-console-mute">Approval verifies identity, license and franchise against the originals presented at the office.</p>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}

// ---------------- Drivers ----------------
export function Drivers() {
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [expiring, setExpiring] = useState(false)
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<number | null>(null)
  const list = useLoad<any>(`/admin/drivers?status=${status}&q=${encodeURIComponent(q)}&page=${page}${expiring ? '&expiring=1' : ''}`)
  return (
    <div>
      <PageHead title="Accredited drivers" subtitle="Driver identity, permits and authorization status." />
      <div className="mb-3 flex flex-wrap gap-2">
        <label htmlFor="dq" className="sr-only">Search</label>
        <input id="dq" className="c-field max-w-xs" placeholder="Driver ID, name or plate" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
        <label htmlFor="ds" className="sr-only">Status</label>
        <select id="ds" className="c-field max-w-[180px]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="revoked">Revoked</option></select>
        <label className="flex items-center gap-2 text-sm text-console-mute"><input type="checkbox" checked={expiring} onChange={(e) => setExpiring(e.target.checked)} /> Permits expiring ≤ 30 days</label>
      </div>
      <section className="c-panel">
        {!list.data ? <Loading /> : (
          <>
            <Table head={['Driver ID', 'Name', 'Plate', 'License exp.', 'Franchise exp.', 'Rating', 'Trips', 'Status']} empty={!list.data.data.length}>
              {list.data.data.map((d: any) => (
                <tr key={d.id} className="cursor-pointer hover:bg-console-panel2" onClick={() => setOpen(d.id)}>
                  <td className="c-td font-mono text-xs"><button className="hover:underline" onClick={() => setOpen(d.id)}>{d.driver_code}</button></td>
                  <td className="c-td">{d.name}{d.is_online && <span className="ml-2 text-xs text-emerald-300">● online</span>}</td>
                  <td className="c-td font-mono">{d.plate_no}</td>
                  <td className={`c-td ${d.issues.some((i: string) => i.includes('license')) ? 'text-red-300' : ''}`}>{d.license_expiry}</td>
                  <td className={`c-td ${d.issues.some((i: string) => i.includes('Franchise')) ? 'text-red-300' : ''}`}>{d.franchise_expiry ?? '—'}</td>
                  <td className="c-td tabular-nums">{d.rating_count ? `${d.rating_avg.toFixed(2)} (${d.rating_count})` : '—'}</td>
                  <td className="c-td tabular-nums">{d.trips_count}</td>
                  <td className="c-td"><Pill tone={statusTone(d.status)}>{d.status}</Pill>{d.issues.length > 0 && d.status === 'active' && <span className="ml-1"><Pill tone="red">{d.issues.length} issue</Pill></span>}</td>
                </tr>
              ))}
            </Table>
            <Pager page={list.data.current_page} last={list.data.last_page} onPage={setPage} />
          </>
        )}
      </section>
      {open && <DriverDetail id={open} onClose={() => { setOpen(null); list.reload() }} />}
    </div>
  )
}

function DriverDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const staff = useStaff()
  const { data, reload } = useLoad<any>(`/admin/drivers/${id}`)
  const [qr, setQr] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [edit, setEdit] = useState(false)
  useEffect(() => { if (data?.verify_url) QRCode.toDataURL(data.verify_url, { width: 180, margin: 1 }).then(setQr) }, [data?.verify_url])
  const setStatus = async (status: string) => {
    setErr(null)
    try { await apost(`/admin/drivers/${id}/status`, { status, reason }); setReason(''); reload() } catch (e: any) { setErr(e.message) }
  }
  const saveCreds = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null)
    const body = Object.fromEntries([...new FormData(e.currentTarget).entries()].filter(([, v]) => v !== ''))
    try { await apost(`/admin/drivers/${id}`, body, 'PATCH'); setEdit(false); reload() } catch (e: any) { setErr(e.message) }
  }
  return (
    <Modal open onClose={onClose} title={data ? `${data.driver_code} · ${data.name}` : 'Driver'} dark>
      {!data ? <Loading /> : (
        <div className="space-y-4 text-sm">
          <div className="flex gap-4">
            {qr && <img src={qr} alt="Verification QR" className="keep-white h-28 w-28 rounded-lg bg-white p-1" />}
            <dl className="grid flex-1 grid-cols-2 gap-2">
              {[['Status', <Pill key="s" tone={statusTone(data.status)}>{data.status}</Pill>], ['Plate', data.plate_no], ['Phone', data.phone], ['License', `${data.license_no} · exp ${data.license_expiry}`], ['Franchise', `${data.franchise_no} · exp ${data.franchise_expiry ?? '—'}`], ['Accredited', `${data.accredited_at} · renew ${data.renewal_due ?? '—'}`]]
                .map(([k, v]) => <div key={String(k)}><dt className="text-console-mute">{k}</dt><dd className="text-white">{v}</dd></div>)}
            </dl>
          </div>
          {data.status_reason && <p className="text-console-mute">Reason: {data.status_reason}</p>}
          {data.issues.length > 0 && <ul className="list-disc rounded-lg bg-red-500/10 p-3 pl-7 text-red-200">{data.issues.map((i: string) => <li key={i}>{i}</li>)}</ul>}
          <div className="grid grid-cols-4 gap-2 text-center">
            {[['Completed', data.stats.completed], ['Driver cancels', data.stats.cancelled_by_driver], ['Declined', data.stats.rejected], ['Missed', data.stats.expired]].map(([k, v]) => <div key={k} className="rounded-lg bg-console-panel2 p-2"><p className="text-lg font-bold text-white">{v}</p><p className="text-[11px] text-console-mute">{k}</p></div>)}
          </div>
          {can(staff, 'drivers.manage') && (
            <div className="space-y-2 rounded-lg border border-console-line p-3">
              <label htmlFor="sr" className="block text-console-mute">Reason for status change (required, recorded in the audit trail)</label>
              <input id="sr" className="c-field" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                {data.status !== 'active' && <button className="c-btn-primary" disabled={!reason.trim()} onClick={() => setStatus('active')}>Reactivate</button>}
                {data.status === 'active' && <button className="c-btn-ghost" disabled={!reason.trim()} onClick={() => setStatus('suspended')}>Suspend</button>}
                {data.status !== 'revoked' && <button className="c-btn-danger" disabled={!reason.trim()} onClick={() => setStatus('revoked')}>Revoke authorization</button>}
                <button className="c-btn-ghost ml-auto" onClick={() => setEdit((x) => !x)}>{edit ? 'Close editor' : 'Update permits'}</button>
              </div>
              {edit && (
                <form onSubmit={saveCreds} className="grid grid-cols-2 gap-2 pt-2">
                  {[['license_expiry', 'License expiry', 'date'], ['franchise_no', 'Franchise no.', 'text'], ['franchise_expiry', 'Franchise expiry', 'date'], ['renewal_due', 'Renewal due', 'date'], ['plate_no', 'Plate no.', 'text'], ['body_no', 'Body no.', 'text']].map(([n, l, t]) => (
                    <div key={n}><label htmlFor={n} className="text-xs text-console-mute">{l}</label><input id={n} name={n} type={t} className="c-field" /></div>
                  ))}
                  <button className="c-btn-primary col-span-2">Save changes</button>
                </form>
              )}
            </div>
          )}
          <ErrorNote error={err} />
          <div>
            <p className="mb-1 font-semibold text-white">Recent bookings</p>
            <ul className="max-h-40 space-y-1 overflow-y-auto">{data.bookings.map((b: any) => <li key={b.id} className="flex justify-between gap-2 text-xs"><span className="truncate text-console-mute">{b.reference} · {b.dest_address ?? '—'}</span><Pill tone={statusTone(b.status)}>{b.status}</Pill></li>)}</ul>
          </div>
        </div>
      )}
    </Modal>
  )
}
