import { useState } from 'react'
import { Modal } from '../../components/ui'
import { BOOKING_LABEL, dateTime, km } from '../../lib/format'
import { ErrorNote, Loading, PageHead, Pager, Pill, Table, apost, can, statusTone, useLoad, useStaff } from './aui'

export default function Bookings() {
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<number | null>(null)
  const list = useLoad<any>(`/admin/bookings?status=${status}&q=${encodeURIComponent(q)}&from=${from}&to=${to}&page=${page}`)
  return (
    <div>
      <PageHead title="Trips & bookings" subtitle="All booking records for the city. Completed trips are also archived in the transaction database." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label htmlFor="bq" className="sr-only">Search</label>
        <input id="bq" className="c-field max-w-xs" placeholder="Reference, plate, driver ID, place" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
        <label htmlFor="bs" className="sr-only">Status</label>
        <select id="bs" className="c-field max-w-[180px]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
          <option value="">All statuses</option><option value="active">Active now</option>{Object.entries(BOOKING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label htmlFor="bf" className="text-xs text-console-mute">From</label><input id="bf" type="date" className="c-field max-w-[160px]" value={from} onChange={(e) => setFrom(e.target.value)} />
        <label htmlFor="bt" className="text-xs text-console-mute">To</label><input id="bt" type="date" className="c-field max-w-[160px]" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <section className="c-panel">
        {!list.data ? <Loading /> : (
          <>
            <Table head={['Reference', 'Booked', 'Passenger', 'Driver / plate', 'Pickup → destination', 'Distance', 'Status']} empty={!list.data.data.length}>
              {list.data.data.map((b: any) => (
                <tr key={b.id} className="cursor-pointer hover:bg-console-panel2" onClick={() => setOpen(b.id)}>
                  <td className="c-td font-mono text-xs"><button className="hover:underline" onClick={() => setOpen(b.id)}>{b.reference}</button></td>
                  <td className="c-td text-console-mute">{dateTime(b.created_at)}</td>
                  <td className="c-td">{b.passenger.label}</td>
                  <td className="c-td">{b.driver?.name ?? '—'}<span className="block font-mono text-xs text-console-mute">{b.driver?.plate_no}</span></td>
                  <td className="c-td max-w-[260px] truncate">{b.pickup.address ?? 'Pin'} → {b.destination.address ?? 'Pin'}</td>
                  <td className="c-td">{km(b.distance_m)}</td>
                  <td className="c-td"><Pill tone={statusTone(b.status)}>{BOOKING_LABEL[b.status]}</Pill></td>
                </tr>
              ))}
            </Table>
            <Pager page={list.data.current_page} last={list.data.last_page} onPage={setPage} />
          </>
        )}
      </section>
      {open && <BookingDetail id={open} onClose={() => { setOpen(null); list.reload() }} />}
    </div>
  )
}

function BookingDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const staff = useStaff()
  const { data, reload } = useLoad<any>(`/admin/bookings/${id}`)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const cancel = async () => { setErr(null); try { await apost(`/admin/bookings/${id}/cancel`, { reason }); reload() } catch (e: any) { setErr(e.message) } }
  return (
    <Modal open onClose={onClose} title={data ? `Booking ${data.reference}` : 'Booking'} dark>
      {!data ? <Loading /> : (
        <div className="space-y-4 text-sm">
          <dl className="grid grid-cols-2 gap-3">
            {[['Status', <Pill key="s" tone={statusTone(data.status)}>{BOOKING_LABEL[data.status]}</Pill>], ['Passenger', data.passenger.label], ['Driver', data.driver ? `${data.driver.name} (${data.driver.driver_code})` : '—'], ['Plate', data.driver?.plate_no ?? '—'],
              ['Pickup', data.pickup.address ?? `${data.pickup.lat}, ${data.pickup.lng}`], ['Destination', data.destination.address ?? `${data.destination.lat}, ${data.destination.lng}`], ['Distance', km(data.distance_m)], ['Archived', data.archived_at ? dateTime(data.archived_at) : 'Not yet'],
              ...(data.cancel_reason ? [['Cancellation', `${data.cancelled_by}: ${data.cancel_reason}`]] : [])]
              .map(([k, v]) => <div key={String(k)}><dt className="text-console-mute">{k}</dt><dd className="text-white">{v}</dd></div>)}
          </dl>
          {data.sos.length > 0 && <p className="rounded-lg bg-red-500/10 p-2 text-red-200">SOS raised on this trip: {data.sos.map((s: any) => s.reference).join(', ')}</p>}
          <div>
            <p className="mb-1 font-semibold text-white">Status timeline <span className="font-normal text-console-mute">(audit database)</span></p>
            <ol className="space-y-1">{data.timeline.map((t: any) => <li key={t.id} className="text-xs text-console-mute"><span className="text-white">{dateTime(t.created_at)}</span> · {t.from_status ?? '—'} → <b className="text-white">{t.to_status}</b> by {t.actor_role}{t.note ? ` (${t.note})` : ''}</li>)}</ol>
          </div>
          <p className="text-xs text-console-mute">{data.message_count} chat message(s). Message content is not shown here to protect participant privacy.</p>
          {can(staff, 'bookings.manage') && ['pending', 'accepted', 'driver_arriving', 'arrived', 'in_progress'].includes(data.status) && (
            <div className="space-y-2 rounded-lg border border-console-line p-3">
              <label htmlFor="cr" className="block text-console-mute">Administrative cancellation reason (audited)</label>
              <input id="cr" className="c-field" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button className="c-btn-danger" disabled={!reason.trim()} onClick={cancel}>Cancel booking</button>
            </div>
          )}
          <ErrorNote error={err} />
        </div>
      )}
    </Modal>
  )
}
