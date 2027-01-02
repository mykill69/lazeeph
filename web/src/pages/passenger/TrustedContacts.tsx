import { useEffect, useState } from 'react'
import MapView, { type MarkerSpec } from '../../components/Map'
import { Avatar, Banner, Spinner } from '../../components/ui'
import { IconBack, IconCheck, IconUsers, IconX } from '../../components/icons'
import { api } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { usePoll } from '../../lib/hooks'
import { BOOKING_LABEL, initials, time } from '../../lib/format'
import { useBackClose } from '../../lib/back'

export type TrustedContact = { id: number; user_id: number | null; name: string | null; phone: string | null; status: 'pending' | 'accepted' }
export type ContactsOverview = {
  auto_share_night: boolean; max: number
  contacts: TrustedContact[]; requests: TrustedContact[]; following: TrustedContact[]
  shared_with_me: { booking_id: number; name: string | null; status: string }[]
}

/** Account → Trusted contacts: add family or friends who use LazeePH, answer requests, auto-share night rides. */
export function TrustedContactsPanel() {
  const [data, setData] = useState<ContactsOverview | null>(null)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const call = async (path: string, method = 'GET', body?: object) => {
    setBusy(true); setNote(null)
    try {
      const r = await api<ContactsOverview & { message?: string }>(path, { scope: 'passenger', method, body })
      setData(r)
      if (r.message) setNote({ tone: 'ok', text: r.message })
      return true
    } catch (e: any) { setNote({ tone: 'error', text: e.message }); return false } finally { setBusy(false) }
  }
  useEffect(() => { call('/passenger/trusted-contacts') }, [])
  if (!data) return <div className="grid place-items-center py-8"><Spinner /></div>
  const full = data.contacts.length >= data.max
  return (
    <div className="space-y-6">
      <p className="text-sm text-ink-3">Trusted contacts can follow a ride live, only when you choose to share it, and only until it ends. They must have a LazeePH account and accept your request. If you press SOS, they are alerted too.</p>
      {note && <Banner tone={note.tone}>{note.text}</Banner>}

      {data.requests.length > 0 && (
        <section>
          <h3 className="mb-2 t-body font-semibold">Requests for you</h3>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
            {data.requests.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-3 py-3">
                <Avatar name={r.name} size={36} />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.name ?? 'LazeePH passenger'}</span><span className="text-xs text-ink-3">wants to share rides with you</span></span>
                <button className="btn-primary btn-sm" disabled={busy} onClick={() => call(`/passenger/trusted-contacts/${r.id}/respond`, 'POST', { accept: true })}>Accept</button>
                <button className="btn-quiet btn-sm" disabled={busy} onClick={() => call(`/passenger/trusted-contacts/${r.id}/respond`, 'POST', { accept: false })}>Decline</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3 className="mb-2 t-body font-semibold">Your trusted contacts <span className="font-normal text-ink-3">({data.contacts.length} of {data.max})</span></h3>
        {data.contacts.length > 0 && (
          <ul className="mb-3 divide-y divide-line overflow-hidden rounded-2xl border border-line">
            {data.contacts.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-3">
                <Avatar name={c.name} size={36} />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name ?? c.phone ?? 'LazeePH passenger'}</span>
                  <span className="text-xs text-ink-3">{c.status === 'accepted' ? 'Can follow rides you share' : 'Waiting for them to accept'}</span></span>
                <button className="tap-44 relative grid h-9 w-9 place-items-center rounded-full text-ink-3 hover:bg-paper hover:text-sos" disabled={busy} aria-label={`Remove ${c.name ?? 'contact'}`}
                  onClick={() => confirm(`Remove ${c.name ?? 'this contact'}? They will stop seeing any ride you shared.`) && call(`/passenger/trusted-contacts/${c.id}`, 'DELETE')}><IconX size={16} /></button>
              </li>
            ))}
          </ul>
        )}
        {!full && (
          <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await call('/passenger/trusted-contacts', 'POST', { phone })) setPhone('') }}>
            <input className="field flex-1" inputMode="tel" autoComplete="tel" placeholder="Their mobile number (09…)" aria-label="Mobile number of your contact" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <button className="btn-primary" disabled={busy || phone.replace(/\D/g, '').length < 10}>Add</button>
          </form>
        )}
      </section>

      <label className="flex items-start gap-3 rounded-2xl border border-line p-3">
        <input type="checkbox" className="mt-1 h-5 w-5 accent-[rgb(var(--brand))]" checked={data.auto_share_night} disabled={busy}
          onChange={(e) => call('/passenger/trusted-contacts/settings', 'PATCH', { auto_share_night: e.target.checked })} />
        <span><span className="block font-medium">Always share night rides</span><span className="text-sm text-ink-3">From 6 PM to 5 AM, every ride is shared with all your trusted contacts once a driver accepts.</span></span>
      </label>

      {data.following.length > 0 && (
        <section>
          <h3 className="mb-1 t-body font-semibold">You can follow</h3>
          <p className="text-sm text-ink-3">{data.following.map((f) => f.name ?? 'LazeePH passenger').join(', ')}. You'll be notified when they share a ride.</p>
        </section>
      )}
    </div>
  )
}

/** During a ride: pick which trusted contacts may follow it. */
export function ShareTripPanel({ bookingId, sharedWith, onDone }: { bookingId: number; sharedWith: number[]; onDone: (msg: string) => void }) {
  const [data, setData] = useState<ContactsOverview | null>(null)
  const [pick, setPick] = useState<number[]>(sharedWith)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api<ContactsOverview>('/passenger/trusted-contacts', { scope: 'passenger' }).then(setData).catch((e) => setErr(e.message)) }, [])
  const accepted = (data?.contacts ?? []).filter((c) => c.status === 'accepted')
  const save = async () => {
    setBusy(true); setErr(null)
    try {
      const r = await api<{ shared_with: number[] }>(`/passenger/bookings/${bookingId}/share`, { scope: 'passenger', body: { contact_ids: pick } })
      onDone(r.shared_with.length ? `Shared with ${r.shared_with.length} contact${r.shared_with.length === 1 ? '' : 's'}` : 'Ride no longer shared')
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  if (!data) return err ? <Banner tone="error">{err}</Banner> : <div className="grid place-items-center py-8"><Spinner /></div>
  if (!accepted.length) return <p className="text-sm text-ink-3">You have no trusted contacts yet. Add family or friends in Account → Trusted contacts. They need a LazeePH account and must accept.</p>
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-3">They'll see your tricycle on the map, your driver and plate number, until the ride ends.</p>
      {err && <Banner tone="error">{err}</Banner>}
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
        {accepted.map((c) => {
          const uid = c.user_id!
          const on = pick.includes(uid)
          return (
            <li key={c.id}>
              <label className="flex items-center gap-3 px-3 py-3">
                <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--brand))]" checked={on} onChange={() => setPick(on ? pick.filter((x) => x !== uid) : [...pick, uid])} />
                <Avatar name={c.name} size={36} /><span className="font-medium">{c.name ?? 'LazeePH passenger'}</span>
              </label>
            </li>
          )
        })}
      </ul>
      <button className="btn-primary w-full" disabled={busy} onClick={save}>{busy ? <Spinner /> : <><IconCheck size={18} />Save</>}</button>
    </div>
  )
}

type Followed = {
  booking_id: number; reference: string; status: string; live: boolean; sos_open: boolean; passenger: { name: string | null }
  pickup: { lat: number; lng: number; address: string | null }; destination: { lat: number; lng: number; address: string | null }
  completed_at: string | null
  driver: null | { name: string; photo_url: string | null; plate_no: string; body_no: string | null; driver_code: string; verify_path: string
    location: null | { lat: number; lng: number; heading: number | null; at: string; stale: boolean } }
}

/** Home: "Mom is on a ride" when someone shares a ride with you. */
export function SharedTripsCard({ onOpen }: { onOpen: (bookingId: number) => void }) {
  const { data } = usePoll<{ trips: { booking_id: number; name: string | null; status: string }[] }>('/passenger/shared-trips', 20000, 'passenger')
  if (!data?.trips.length) return null
  return (
    <section className="mt-2 bg-white px-4 py-4" aria-label="Rides shared with you">
      <h2 className="t-headline mb-2">Shared with you</h2>
      <div className="divide-y divide-line">
        {data.trips.map((t) => (
          <button key={t.booking_id} onClick={() => onOpen(t.booking_id)} className="flex w-full items-center gap-3 py-3 text-left first:pt-1 last:pb-0">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50 font-bold text-brand">{initials(t.name)}</span>
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{t.name ?? 'Your contact'} is on a ride</span><span className="text-sm text-ink-3">{BOOKING_LABEL[t.status] ?? t.status} · Tap to follow</span></span>
            <IconUsers size={18} className="text-brand" />
          </button>
        ))}
      </div>
    </section>
  )
}

/** Full screen: follow a ride someone shared with you. */
export function FollowTrip({ bookingId, onClose }: { bookingId: number; onClose: () => void }) {
  useBackClose(true, onClose)
  const { city } = useConfig()
  const { data, error } = usePoll<{ trip: Followed }>(`/passenger/shared-trips/${bookingId}`, 5000, 'passenger')
  const t = data?.trip
  const loc = t?.driver?.location
  const markers: MarkerSpec[] = t ? [
    { id: 'pickup', kind: 'pickup', lat: t.pickup.lat, lng: t.pickup.lng },
    { id: 'dest', kind: 'dest', lat: t.destination.lat, lng: t.destination.lng },
    ...(loc ? [{ id: 'trike', kind: 'trike' as const, lat: loc.lat, lng: loc.lng, heading: loc.heading }] : []),
  ] : []
  const fit = markers.map((m) => [m.lng, m.lat] as [number, number])
  return (
    <div className="screen-in fixed inset-0 z-50 flex flex-col bg-paper" role="dialog" aria-modal="true" aria-label="Follow ride">
      <div className="flex items-center gap-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button className="grid h-11 w-11 place-items-center rounded-full hover:bg-line" onClick={onClose} aria-label="Back"><IconBack size={22} /></button>
        <h1 className="t-headline truncate">{t ? `${t.passenger.name ?? 'Your contact'}'s ride` : 'Shared ride'}</h1>
      </div>
      {error && !t ? <div className="p-4"><Banner tone="error">This ride is no longer shared with you.</Banner></div> : !t ? <div className="grid flex-1 place-items-center"><Spinner /></div> : <>
        <div className="relative min-h-0 flex-1">
          <MapView styleUrl={city.map.style_url} center={city.map.center} zoom={city.map.zoom} markers={markers} fit={fit} className="h-full w-full" />
        </div>
        <div className="liquid space-y-4 rounded-t-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {t.sos_open && <Banner tone="error">SOS is active on this ride. The LazeePH safety monitor on duty was alerted. Call them if you can help.</Banner>}
          {!t.live && <Banner tone={t.status === 'completed' ? 'ok' : 'info'}>{t.status === 'completed' ? `Arrived${t.completed_at ? ` at ${time(t.completed_at)}` : ''}. Sharing has ended.` : `This ride was ${t.status}. Sharing has ended.`}</Banner>}
          {t.live && <p className="eyebrow text-brand-700">{BOOKING_LABEL[t.status] ?? t.status}</p>}
          <p className="text-sm text-ink-2">To <span className="font-semibold">{t.destination.address ?? 'the drop-off point'}</span></p>
          {t.driver && (
            <div className="flex items-center gap-3">
              <Avatar name={t.driver.name} src={t.driver.photo_url} size={44} />
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{t.driver.name}</p>
                <p className="flex flex-wrap items-center gap-2 text-sm text-ink-3"><span className="plate">{t.driver.plate_no}</span><span className="font-mono">{t.driver.driver_code}</span></p></div>
            </div>
          )}
          {loc?.stale && <p className="text-xs text-ink-3">Location last updated {time(loc.at)}. The driver may be out of signal.</p>}
          <p className="text-xs text-ink-4">Ref {t.reference}</p>
        </div>
      </>}
    </div>
  )
}
