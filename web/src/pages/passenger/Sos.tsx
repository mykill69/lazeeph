import { useCallback, useEffect, useRef, useState } from 'react'
import { api, newKey } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { useNow } from '../../lib/hooks'
import type { Fix } from '../../lib/hooks'
import { SOS_LABEL } from '../../lib/format'
import { Modal, Spinner } from '../../components/ui'
import type { Booking } from './PassengerApp'

type Incident = { id: number; reference: string; status: string; created_at: string; cancel_until: string | null; passenger_cancelled: boolean; emergency_contacts: { label: string; number: string }[] }
type Pending = { client_ref: string; booking_id: number; lat?: number; lng?: number; accuracy?: number; triggered_at: string }

const OUTBOX = 'trisakay.sos.outbox'
const CURRENT = 'trisakay.sos.current'

/**
 * SOS delivery: plain HTTPS POST (not WebSocket) with a client UUID so retries can never duplicate.
 * The request is kept in localStorage until the server confirms, and retried with backoff,
 * including after a reload or when the connection returns.
 */
export function useSos(booking: Booking | null) {
  const [pending, setPending] = useState<Pending | null>(() => JSON.parse(localStorage.getItem(OUTBOX) || 'null'))
  const [incident, setIncident] = useState<Incident | null>(null)
  const [sending, setSending] = useState(false)
  const [lastError, setLastError] = useState<string | null>(null)
  // A rejected SOS keeps the emergency screen open with the reason; it must never just disappear.
  const [failed, setFailed] = useState<string | null>(null)
  const attempt = useRef(0)

  const deliver = useCallback(async (p: Pending) => {
    setSending(true)
    try {
      const inc = await api<Incident>('/passenger/sos', { scope: 'passenger', body: p })
      localStorage.removeItem(OUTBOX)
      localStorage.setItem(CURRENT, String(inc.id))
      setPending(null); setIncident(inc); setLastError(null); attempt.current = 0
    } catch (e: any) {
      // 4xx other than rate limiting will not succeed on retry: stop and show the reason.
      if (e.status && e.status >= 400 && e.status < 500 && e.status !== 429) { localStorage.removeItem(OUTBOX); setPending(null); setLastError(e.message); setFailed(e.message) }
      else { setLastError('Not yet confirmed by the server. Retrying…'); attempt.current++ }
    } finally { setSending(false) }
  }, [])

  // Retry loop for an unconfirmed SOS.
  useEffect(() => {
    if (!pending || sending) return
    const delay = attempt.current === 0 ? 0 : Math.min(15000, 2000 * attempt.current)
    const t = setTimeout(() => deliver(pending), delay)
    const onOnline = () => deliver(pending)
    window.addEventListener('online', onOnline)
    return () => { clearTimeout(t); window.removeEventListener('online', onOnline) }
  }, [pending, sending, deliver])

  // Restore an incident after reload, then poll its status.
  useEffect(() => {
    const id = incident?.id ?? Number(localStorage.getItem(CURRENT) || 0)
    if (!id) return
    let stop = false
    const load = () => api<Incident>(`/passenger/sos/${id}`, { scope: 'passenger' }).then((i) => {
      if (stop) return
      if (['resolved', 'closed'].includes(i.status)) { localStorage.removeItem(CURRENT) }
      setIncident(i)
    }).catch(() => {})
    load()
    const t = setInterval(load, 8000)
    return () => { stop = true; clearInterval(t) }
  }, [incident?.id])

  // Send the passenger's location to responders while the incident is open.
  useEffect(() => {
    if (!incident || ['resolved', 'closed'].includes(incident.status) || !('geolocation' in navigator)) return
    const t = setInterval(() => navigator.geolocation.getCurrentPosition(
      (p) => api(`/passenger/sos/${incident.id}/location`, { scope: 'passenger', body: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } }).catch(() => {}),
      () => {}, { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }), 15000)
    return () => clearInterval(t)
  }, [incident?.id, incident?.status])

  const trigger = (fix: Fix | null) => {
    if (!booking || pending) return
    const p: Pending = { client_ref: newKey(), booking_id: booking.id, lat: fix?.lat, lng: fix?.lng, accuracy: fix?.accuracy, triggered_at: new Date().toISOString() }
    localStorage.setItem(OUTBOX, JSON.stringify(p))
    attempt.current = 0
    setFailed(null); setLastError(null)
    setPending(p)
    if (navigator.vibrate) navigator.vibrate([200, 100, 200])
  }

  const cancel = async (reason: string) => {
    if (!incident) return
    try { setIncident(await api<Incident>(`/passenger/sos/${incident.id}/cancel`, { scope: 'passenger', body: { reason } })) }
    catch (e: any) { setLastError(e.message) }
  }

  const dismiss = () => { localStorage.removeItem(CURRENT); setIncident(null); setFailed(null); setLastError(null) }

  return { pending, incident, sending, lastError, failed, trigger, cancel, dismiss }
}

/** Press-and-hold (1.5 s) to send, or tap to open a confirmation dialog. */
export function SosButton({ onTrigger, disabled, compact = false }: { onTrigger: () => void; disabled?: boolean; compact?: boolean }) {
  const [holding, setHolding] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const fired = useRef(false)
  const start = () => {
    if (disabled) return
    fired.current = false; setHolding(true)
    timer.current = window.setTimeout(() => { fired.current = true; setHolding(false); onTrigger() }, 1500)
  }
  const end = () => { window.clearTimeout(timer.current); setHolding(false) }
  const dialog = (
    <Modal open={confirm} onClose={() => setConfirm(false)} title="Send an emergency alert?">
      <p className="text-sm text-ink-2">Responders will receive your live location, this trip, the driver's ID and plate number.</p>
      <button className="btn-sos mt-4 w-full text-base" onClick={() => { setConfirm(false); onTrigger() }}>Send SOS now</button>
      <button className="btn-quiet mt-2 w-full" onClick={() => setConfirm(false)}>Cancel</button>
    </Modal>
  )
  if (compact) return (
    <>
      <button type="button" disabled={disabled} onClick={() => setConfirm(true)}
        className="inline-flex h-11 items-center rounded-full bg-sos px-4 text-sm font-bold tracking-eyebrow text-white shadow-float hover:bg-sos-dark disabled:opacity-45">SOS</button>
      {dialog}
    </>
  )
  return (
    <div>
      <button type="button" disabled={disabled}
        onPointerDown={start} onPointerUp={end} onPointerLeave={end} onPointerCancel={end}
        onClick={() => { if (!fired.current) setConfirm(true) }}
        className="btn-sos relative w-full overflow-hidden text-base" aria-describedby="sos-help">
        <span className="absolute inset-y-0 left-0 bg-white/25" style={{ width: holding ? '100%' : '0%', transition: holding ? 'width 1.5s linear' : 'none' }} aria-hidden />
        <span className="relative font-bold tracking-wide">SOS emergency</span>
      </button>
      <p id="sos-help" className="mt-1.5 text-center text-[11px] text-ink-3">Hold, or tap to confirm. Alerts the city emergency team with your location.</p>
      {dialog}
    </div>
  )
}

export default function SosPanel({ sos, onRetry }: { sos: ReturnType<typeof useSos>; onRetry: () => void }) {
  const { city } = useConfig()
  const now = useNow(1000)
  const [reasonOpen, setReasonOpen] = useState(false)
  const inc = sos.incident
  const cancelLeft = inc?.cancel_until ? Math.max(0, Math.round((new Date(inc.cancel_until).getTime() - now) / 1000)) : 0
  const done = inc && ['resolved', 'closed'].includes(inc.status)
  // After saying "I'm safe" the passenger may leave this screen; staff still verify and close the incident.
  const cancelled = !!inc?.passenger_cancelled && !done
  const contacts = inc?.emergency_contacts ?? city.emergency_contacts
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-sos text-white" role="alertdialog" aria-modal="true" aria-labelledby="sos-title">
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="relative mb-6 h-28 w-28">
          {!done && <span className="sos-ping absolute inset-0 rounded-full bg-white/40" aria-hidden />}
          <span className="absolute inset-3 grid place-items-center rounded-full bg-white text-2xl font-bold tracking-eyebrow text-sos">SOS</span>
        </div>
        {!inc && sos.failed ? (
          <>
            <h1 id="sos-title" className="text-2xl font-semibold">Your SOS was not sent</h1>
            <p className="mt-2 max-w-xs text-white/90">{sos.failed}</p>
            <p className="mt-4 max-w-xs text-sm font-semibold">If you are in danger, call the emergency hotline below now.</p>
          </>
        ) : !inc ? (
          <>
            <h1 id="sos-title" className="text-2xl font-semibold">Sending emergency alert…</h1>
            <p className="mt-2 flex items-center gap-2 text-white/90">{sos.sending && <Spinner className="h-4 w-4" />}{sos.lastError ?? 'Contacting the city emergency team'}</p>
            <p className="mt-4 max-w-xs text-sm text-white/80">If you are in immediate danger, call the emergency hotline now.</p>
          </>
        ) : (
          <>
            <h1 id="sos-title" className="text-2xl font-semibold">{done ? (inc.passenger_cancelled ? 'Alert cancelled' : 'Incident resolved') : cancelled ? 'You marked yourself safe' : 'Help has been alerted'}</h1>
            <p className="mt-1 text-white/90">Reference <b className="font-mono">{inc.reference}</b></p>
            <p className="mt-3 rounded-full bg-white/15 px-4 py-1.5 text-sm font-semibold" aria-live="assertive">Status: {SOS_LABEL[inc.status]}</p>
            {cancelled && <p className="mt-3 max-w-xs text-sm">Responders may still call you to confirm you are safe, then they will close the incident.</p>}
            {!done && !cancelled && <p className="mt-3 max-w-xs text-sm text-white/85">Stay on this screen if you can. Your location is being shared with responders.</p>}
          </>
        )}
      </div>
      <div className="space-y-2 rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink">
        {contacts.map((c) => <a key={c.number} href={`tel:${c.number}`} className="btn-sos w-full text-base">Call {c.label} · {c.number}</a>)}
        {city.office.phone && <a href={`tel:${city.office.phone}`} className="btn-ghost w-full">Call {city.office.short_name} · {city.office.phone}</a>}
        {!inc && sos.failed && (
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-ink" onClick={onRetry}>Try again</button>
            <button className="btn-quiet" onClick={sos.dismiss}>Close</button>
          </div>
        )}
        {inc && !done && !cancelled && (
          <button className="btn-ghost w-full" onClick={() => setReasonOpen(true)}>
            I'm safe, cancel the alert{cancelLeft > 0 && <span className="tnum"> ({cancelLeft}s)</span>}
          </button>
        )}
        {inc && !done && !cancelled && cancelLeft === 0 && <p className="text-center text-xs text-ink-3">Responders will confirm with you before closing the incident.</p>}
        {(done || cancelled) && <button className="btn-ink w-full" onClick={sos.dismiss}>Close</button>}
        {sos.lastError && inc && <p role="alert" className="text-center text-sm text-sos">{sos.lastError}</p>}
        <p className="pt-1 text-center text-[11px] leading-snug text-ink-3">This SOS alerts the {city.office.short_name} monitoring team. It does not replace calling emergency services directly.</p>
      </div>
      <Modal open={reasonOpen} onClose={() => setReasonOpen(false)} title="Why are you cancelling?">
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {['Pressed by mistake', 'The situation is resolved', 'I am safe now'].map((r) => (
            <button key={r} className="block w-full px-4 py-3.5 text-left font-medium hover:bg-paper" onClick={() => { setReasonOpen(false); sos.cancel(r) }}>{r}</button>
          ))}
        </div>
      </Modal>
    </div>
  )
}
