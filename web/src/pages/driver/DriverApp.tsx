import ThemeToggle from '../../components/ThemeToggle'
import QuickLoginToggle from '../../components/QuickLoginToggle'
import { ActionButtons, tripAction } from '../../components/ActionButtons'
import { useNativeBanners } from '../../lib/banners'
import { useKeepAlive } from '../../lib/keepAlive'
import LogoLoader from '../../components/LogoLoader'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import QRCode from 'qrcode'
import MapView, { type MarkerSpec, type RouteSpec } from '../../components/Map'
import OtpLogin from '../../components/OtpLogin'
import Chat from '../../components/Chat'
import Splash from '../../components/Splash'
import { Avatar, Banner, DemoBadge, Modal, PushPrompt, PushStatus, Spinner, StarInput, Toast } from '../../components/ui'
import { IconCheck, IconChevronUp, IconFlag, IconPin, IconPlay, IconRoute, IconStar, IconX } from '../../components/icons'
import { locationSignals } from '../../lib/native'
import { api, auth } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { useGeolocation, useNow, useOnline, usePoll, type Fix } from '../../lib/hooks'
import { haversine, useRoute } from '../../lib/geo'
import { BOOKING_LABEL, dateTime, km, mins, partyLabel, peso } from '../../lib/format'
import { unlinkPush, useAppManifest, usePush, useServiceWorkerMessages } from '../../lib/push'
import { useUnreadMessages } from '../../lib/inbox'
import { DeleteAccount } from '../passenger/Account'
import { LegalLink } from '../../components/LegalSheet'
import { ActiveDelivery, DeliveryJobs, type DeliveriesData } from './Deliveries'

type DBooking = {
  id: number; reference: string; status: string; pickup: { lat: number; lng: number; address: string | null }; destination: { lat: number; lng: number; address: string | null }
  distance_m: number | null; duration_s: number | null; fare_estimate: number | null; passengers?: { regular: number; discounted: number }; note: string | null; expires_at: string | null
  passenger: { name: string; is_guest: boolean; phone: string | null; location?: { lat: number; lng: number; accuracy_m: number | null; at: string } | null }
  slot?: number; sabay?: boolean; sabay_discount?: number | null; fare_to_pay?: number | null; scheduled_at?: string | null
  stops?: { lat: number; lng: number; address?: string | null }[]
  no_show_after?: string | null
  pickup_fee?: { asked: number; agreed: number | null; driver_away_m: number | null } | null
}
type Me = { profile: any; eligible: boolean; issues: string[]; is_online: boolean; verify_url: string; today: { completed: number; distance_m: number } }

export default function DriverApp() {
  const [authed, setAuthed] = useState(!!auth.get('driver'))
  const { city } = useConfig()
  useAppManifest('drive')
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]')
    meta?.setAttribute('content', '#16100C')
    return () => meta?.setAttribute('content', '#FBF6EF')
  }, [])
  useEffect(() => {
    const h = (e: Event) => (e as CustomEvent).detail === 'driver' && setAuthed(false)
    window.addEventListener('trisakay:logout', h)
    return () => window.removeEventListener('trisakay:logout', h)
  }, [])
  return (
    <>
      <Splash app="drive" tone="night" />
      {!authed
        ? <OtpLogin role="driver" dark title="Driver sign in" subtitle={`For verified tricycle drivers of ${city.name}.`} onDone={() => setAuthed(true)} />
        : <Drive onLogout={async () => { await unlinkPush('driver'); api('/auth/logout', { method: 'POST', scope: 'driver' }).catch(() => {}); auth.clear('driver'); setAuthed(false) }} />}
    </>
  )
}

function beep() {
  try {
    const ctx = new AudioContext(), o = ctx.createOscillator(), g = ctx.createGain()
    o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.15
    o.start(); o.stop(ctx.currentTime + 0.35)
  } catch { /* audio not allowed */ }
  navigator.vibrate?.([300, 150, 300])
}

function Drive({ onLogout }: { onLogout: () => void }) {
  const { city, platform } = useConfig()
  const netOnline = useOnline()
  const push = usePush('driver')
  useNativeBanners('driver')
  const location = useLocation()
  const navigate = useNavigate()
  const [simulate, setSimulate] = useState(false)
  const geo = useGeolocation(!simulate)
  const [simFix, setSimFix] = useState<Fix | null>(null)
  const fix = simulate ? simFix : geo.fix
  const [me, setMe] = useState<Me | null>(null)
  const [toggling, setToggling] = useState(false)
  const [acting, setActing] = useState(false)
  const [toast, setToast] = useState<{ text: React.ReactNode; action?: { label: string; onClick: () => void } } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [panel, setPanel] = useState<null | 'menu' | 'id' | 'history'>(null)
  const [chatOpen, setChatOpen] = useState(() => new URLSearchParams(location.search).has('chat'))
  const [rateFor, setRateFor] = useState<DBooking | null>(null)
  const [sheetOpen, setSheetOpen] = useState(true)
  const swipeY = useRef(0)

  const loadMe = useCallback(() => api<Me>('/driver/me', { scope: 'driver' }).then(setMe).catch(() => {}), [])
  useEffect(() => { loadMe() }, [loadMe])

  const [pollFast, setPollFast] = useState(false)
  const cur = usePoll<{ booking: DBooking | null; second?: DBooking | null; is_online: boolean; location_stale: boolean }>('/driver/current', pollFast ? 3000 : 6000, 'driver')
  // Push wakes the app the moment a request arrives; polling is the fallback, quicker only while a trip is on.
  // Sabay: up to two passengers at once. A new request always shows first; otherwise the one the driver picked.
  const [focusId, setFocusId] = useState<number | null>(null)
  const both = [cur.data?.booking, cur.data?.second].filter(Boolean) as DBooking[]
  const booking = both.find((b) => b.status === 'pending') ?? both.find((b) => b.id === focusId) ?? both[0] ?? null
  const other = both.length > 1 ? both.find((b) => b.id !== booking?.id) ?? null : null
  useEffect(() => setPollFast(!!booking), [!!booking]) // eslint-disable-line react-hooks/exhaustive-deps
  const isOnline = cur.data?.is_online ?? me?.is_online ?? false
  useKeepAlive(isOnline || !!booking, `${city.app_name} Driver is on`, booking ? 'Trip in progress. Updates keep coming.' : 'You are online and will get ride requests.')
  // Kaon: the delivery in hand, or the job board while free.
  const del = usePoll<DeliveriesData>(!booking ? '/driver/deliveries' : null, isOnline ? 8000 : 20000, 'driver')
  const delivery = !booking ? del.data?.current ?? null : null
  const jobs = del.data?.jobs ?? []
  const jobCount = useRef(0)
  useEffect(() => { if (jobs.length > jobCount.current && !delivery) beep(); jobCount.current = jobs.length }, [jobs.length]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (location.search.includes('chat')) navigate(location.pathname, { replace: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!booking) setChatOpen(false) }, [booking])
  const openChat = useCallback(() => { setChatOpen(true) }, [])
  const unread = useUnreadMessages('driver', booking && booking.status !== 'pending' ? booking.id : null, chatOpen, useCallback((n) => {
    setToast({ text: <><b className="font-semibold">{n.title}</b><span className="block truncate text-white/75">{n.body}</span></>, action: { label: 'Reply', onClick: openChat } })
  }, [openChat]))
  useServiceWorkerMessages(useCallback((m) => {
    if (m.type === 'open' && m.url?.includes('chat')) openChat()
    if (m.type === 'push') cur.reload()
  }, [openChat])) // eslint-disable-line react-hooks/exhaustive-deps

  // Alert on new incoming request.
  const lastReq = useRef<number | null>(null)
  useEffect(() => {
    if (booking?.status === 'pending' && lastReq.current !== booking.id) { lastReq.current = booking.id; beep(); setSheetOpen(true); setChatOpen(false) }
  }, [booking?.id, booking?.status])

  // Location heartbeat while online (or while on a trip).
  const fixRef = useRef(fix)
  fixRef.current = fix
  useEffect(() => {
    if (!(isOnline || booking || delivery)) return
    const send = () => {
      const f = fixRef.current
      if (!f) return
      locationSignals().then((sig) => api('/driver/location', { scope: 'driver', body: { lat: f.lat, lng: f.lng, accuracy: f.accuracy, heading: f.heading ?? undefined, ...sig } }))
        .catch((e) => { if (e?.code === 'location_rejected' || e?.code === 'location_blocked') { setErr(e.message); if (e.code === 'location_blocked') loadMe() } })
    }
    send()
    // On a trip the passenger watches the tricycle move, so report every 3 s; while waiting, the city's interval.
    const t = setInterval(send, (booking || delivery ? 3 : city.booking.location_interval_seconds) * 1000)
    return () => clearInterval(t)
  }, [isOnline, !!booking, !!delivery, city.booking.location_interval_seconds]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async () => {
    setErr(null)
    if (!isOnline && !fix) { setErr('Waiting for GPS. Turn on location to go online.'); return }
    setToggling(true)
    try {
      await api('/driver/availability', { scope: 'driver', body: isOnline ? { online: false } : { online: true, lat: fix!.lat, lng: fix!.lng, accuracy: fix!.accuracy, ...(await locationSignals()) } })
      await cur.reload(); loadMe()
    } catch (e: any) { setErr(e.message) } finally { setToggling(false) }
  }

  const act = async (action: string, reason?: string) => {
    if (!booking) return
    setActing(true); setErr(null)
    try {
      const body = action === 'pickup-fee' ? { amount: Number(reason) } : reason ? { reason } : {}
      const r = await api<{ booking: DBooking }>(`/driver/bookings/${booking.id}/${action}`, { scope: 'driver', body })
      if (action === 'pickup-fee') setToast({ text: `Asked ${peso(Number(reason))} extra. Waiting for the passenger.` })
      if (action === 'complete') { setRateFor(r.booking); setToast({ text: 'Trip completed' }); loadMe() }
      if (action === 'reject') setToast({ text: 'Request declined' })
      if (action === 'accept' && other) { setFocusId(other.id); setToast({ text: 'Sabay accepted. Finish your current passenger or pick up the new one on the way.' }) }
      await cur.reload()
    } catch (e: any) { setErr(e.message); cur.reload() } finally { setActing(false) }
  }

  const target = booking ? (booking.status === 'in_progress' ? booking.destination : booking.pickup) : null
  const navRoute = useRoute(booking && booking.status !== 'pending' ? fix : null, target, 20000)
  const tripRoute = useRoute(booking?.pickup, booking?.destination)
  const dTarget = delivery ? (delivery.status === 'picked_up' ? delivery.deliver : delivery.merchant) : null
  const deliveryRoute = useRoute(delivery ? fix : null, dTarget, 20000)

  const markers: MarkerSpec[] = useMemo(() => {
    const m: MarkerSpec[] = []
    if (fix) m.push({ id: 'self', kind: 'trike-self', lat: fix.lat, lng: fix.lng, heading: fix.heading, label: 'You' })
    if (booking) {
      m.push({ id: 'pickup', kind: 'pickup-pin', lat: booking.pickup.lat, lng: booking.pickup.lng, label: 'Pickup' })
      m.push({ id: 'dest', kind: 'dest', lat: booking.destination.lat, lng: booking.destination.lng, label: 'Destination' })
      // Live position of the passenger (sent by their phone from the request until they board).
      const pl = booking.passenger.location
      if (pl) m.push({ id: 'passenger', kind: 'passenger', lat: pl.lat, lng: pl.lng, label: `${booking.passenger.name || 'Passenger'} is here` })
      ;(booking.stops ?? []).forEach((s, i) => m.push({ id: `stop${i}`, kind: 'stop', lat: s.lat, lng: s.lng, label: `Stop ${i + 1}` }))
      if (other) {
        if (!['in_progress'].includes(other.status)) m.push({ id: 'pickup2', kind: 'pickup', lat: other.pickup.lat, lng: other.pickup.lng, label: `Pickup: ${other.passenger.name}` })
        m.push({ id: 'dest2', kind: 'stop', lat: other.destination.lat, lng: other.destination.lng, label: `Drop-off: ${other.passenger.name}` })
      }
    } else if (delivery) {
      m.push({ id: 'store', kind: 'pickup', lat: delivery.merchant.lat, lng: delivery.merchant.lng, label: delivery.merchant.name })
      m.push({ id: 'customer', kind: 'pickup-pin', lat: delivery.deliver.lat, lng: delivery.deliver.lng, label: 'Customer' })
    }
    return m
  }, [fix, booking, other, delivery])
  const routes: RouteSpec[] = useMemo(() => {
    const r: RouteSpec[] = []
    if (tripRoute) r.push({ id: 'trip', coordinates: tripRoute.coordinates, color: '#16A34A', width: 5 })
    if (navRoute) r.push({ id: 'nav', coordinates: navRoute.coordinates, color: '#4A2511', dashed: true, width: 4 })
    if (deliveryRoute && !booking) r.push({ id: 'delivery', coordinates: deliveryRoute.coordinates, color: '#D97706', width: 5 })
    return r
  }, [tripRoute, navRoute, deliveryRoute, booking])
  const fit: [number, number][] | undefined = useMemo(() => {
    if (booking) {
      const p: [number, number][] = [[booking.pickup.lng, booking.pickup.lat], [booking.destination.lng, booking.destination.lat]]
      if (fix && booking.status !== 'in_progress') p.push([fix.lng, fix.lat])
      const pl = booking.passenger.location
      if (pl && booking.status !== 'in_progress') p.push([pl.lng, pl.lat])
      return p
    }
    if (delivery) {
      const p: [number, number][] = [[delivery.merchant.lng, delivery.merchant.lat], [delivery.deliver.lng, delivery.deliver.lat]]
      if (fix) p.push([fix.lng, fix.lat])
      return p
    }
    return fix ? [[fix.lng, fix.lat]] : undefined
  }, [booking?.id, booking?.status, !!fix, !!booking?.passenger.location, delivery?.id, delivery?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const gpsProblem = !simulate && (geo.status === 'denied' || geo.status === 'unavailable')
  const name = me?.profile?.name ?? ''
  const showSheet = sheetOpen && !chatOpen

  return (
    <div className="relative flex h-full flex-col bg-night text-night-text">
      <header className="z-10 flex items-center justify-between gap-3 border-b border-night-line bg-night px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
        <div className="min-w-0">
          <p className="truncate font-semibold leading-tight">{name || 'Driver'}</p>
          <p className="truncate font-mono text-xs text-night-mute">{me?.profile?.driver_code}{me?.profile?.plate_no && ` · ${me.profile.plate_no}`}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <DemoBadge env={platform.env} dark />
          <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${isOnline ? 'bg-emerald-400/15 text-emerald-300' : 'bg-night-2 text-night-mute'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-night-mute'}`} aria-hidden />{isOnline ? 'Online' : 'Offline'}
          </span>
          <button onClick={() => setPanel('menu')} className="rounded-[10px] border border-night-line px-3 py-1.5 text-sm font-semibold hover:bg-night-2">Menu</button>
        </div>
      </header>

      <div className="relative flex-1">
        <MapView styleUrl={city.map.style_url} center={city.map.center} zoom={city.map.zoom} markers={markers} routes={routes} fit={fit}
          fitPadding={{ top: 60, bottom: chatOpen ? 460 : sheetOpen ? 380 : 80, left: 50, right: 50 }}
          onMapClick={simulate ? (lng, lat) => setSimFix({ lat, lng, accuracy: 5, heading: null, at: Date.now() }) : undefined} />
        <div className="absolute inset-x-3 top-3 z-10 space-y-2">
          {!netOnline && <Banner tone="error" dark>No internet. You will not receive bookings until you reconnect.</Banner>}
          {cur.data?.location_stale && <Banner tone="warn" dark>Your location is not reaching the server, so passengers cannot see you.</Banner>}
          {gpsProblem && (
            <Banner tone="warn" dark>
              GPS {geo.status === 'denied' ? 'permission denied' : 'unavailable'}. Enable location to go online.
              {platform.env !== 'production' && <button className="ml-2 font-semibold underline" onClick={() => setSimulate(true)}>Use simulated location (dev)</button>}
            </Banner>
          )}
          {simulate && <Banner dark>Development: tap the map to set your position.</Banner>}
          {fix?.accuracy && fix.accuracy > 100 && <Banner tone="warn" dark>Weak GPS signal (±{Math.round(fix.accuracy)} m).</Banner>}
        </div>
      </div>

      {/* Bottom panel */}
      {!chatOpen && (
        <section className="liquid-night absolute inset-x-0 bottom-0 z-20 rounded-t-3xl bg-night-1 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <button onClick={() => setSheetOpen((o) => !o)} aria-label={sheetOpen ? 'Hide panel to see the map' : 'Show panel'} aria-expanded={sheetOpen}
            onTouchStart={(e) => { swipeY.current = e.touches[0].clientY }}
            onTouchEnd={(e) => { const dy = e.changedTouches[0].clientY - swipeY.current; if (Math.abs(dy) > 30) { e.preventDefault(); setSheetOpen(dy < 0) } }}
            className="relative -mx-5 flex w-[calc(100%+2.5rem)] touch-none items-center justify-center pb-2.5 pt-2.5">
            <span className="h-1 w-9 rounded-full bg-night-3" aria-hidden />
            <span className="absolute right-5 flex items-center gap-1 text-xs font-semibold text-night-mute">
              <IconChevronUp size={14} className={sheetOpen ? 'rotate-180' : ''} />{sheetOpen ? 'Hide' : 'Show'}
            </span>
          </button>
          {!showSheet ? (
            <button className="w-full pb-1 text-left text-sm font-medium text-night-text" onClick={() => setSheetOpen(true)}>
              {booking ? `${BOOKING_LABEL[booking.status]} · tap to open` : delivery ? 'Food delivery in progress · tap to open' : isOnline ? `Online · waiting for requests${jobs.length ? ` · ${jobs.length} food job${jobs.length > 1 ? 's' : ''}` : ''}` : 'Offline · tap to go online'}
            </button>
          ) : (
            <div>
              {err && <div className="mb-3"><Banner tone="error" dark>{err}</Banner></div>}
              {booking && other && booking.status !== 'pending' && (
                <div className="mb-3 flex gap-1 rounded-xl bg-night-2 p-1" role="tablist" aria-label="Your passengers">
                  {both.map((b) => (
                    <button key={b.id} role="tab" aria-selected={b.id === booking.id} onClick={() => setFocusId(b.id)}
                      className={`flex-1 truncate rounded-lg px-2 py-2 text-sm font-semibold ${b.id === booking.id ? 'bg-night-3 text-night-text' : 'text-night-mute'}`}>
                      {b.passenger.name} · {BOOKING_LABEL[b.status]}
                    </button>
                  ))}
                </div>
              )}
              {booking?.status === 'pending' ? <Request b={booking} sabay={!!other} fix={fix} onAccept={() => act('accept')} onDecline={() => act('reject')} onAskFee={(n) => act('pickup-fee', String(n))} busy={acting} />
                : booking ? <ActiveTrip b={booking} busy={acting} onAct={act} onChat={openChat} unread={unread} navEta={navRoute} />
                : delivery ? <ActiveDelivery o={delivery} eta={deliveryRoute} onChanged={(msg) => { if (msg) setToast({ text: msg }); del.reload(); loadMe() }} onError={setErr} />
                : <>
                  <Idle me={me} online={isOnline} toggling={toggling} onToggle={toggle} push={push} />
                  {isOnline && <DeliveryJobs jobs={jobs} onTaken={() => { setErr(null); del.reload() }} onError={setErr} />}
                </>}
            </div>
          )}
        </section>
      )}

      {booking && <Chat bookingId={booking.id} scope="driver" dark open={chatOpen} onClose={() => setChatOpen(false)} title={booking.passenger.name} />}
      <Modal open={!!rateFor} onClose={() => setRateFor(null)} title="Rate your passenger">{rateFor && <RatePassenger b={rateFor} onDone={() => setRateFor(null)} />}</Modal>
      <Modal open={panel === 'menu'} onClose={() => setPanel(null)} title="Menu">
        <nav className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          <button className="flex w-full justify-between px-4 py-4 text-left font-medium hover:bg-paper" onClick={() => setPanel('id')}>Driver ID and QR code <span className="text-ink-4" aria-hidden>›</span></button>
          <button className="flex w-full justify-between px-4 py-4 text-left font-medium hover:bg-paper" onClick={() => setPanel('history')}>Trip history <span className="text-ink-4" aria-hidden>›</span></button>
          <button className="block w-full px-4 py-4 text-left font-medium text-sos hover:bg-paper disabled:text-ink-4" onClick={onLogout} disabled={!!booking}>Sign out{booking ? ' (finish the trip first)' : ''}</button>
        </nav>
        <div className="mt-3"><QuickLoginToggle role="driver" /></div>
        <div className="mt-3 rounded-2xl border border-line p-4"><ThemeToggle /></div>
        {!booking && <DeleteAccount scope="driver" onDeleted={() => window.location.reload()} />}
        <div className="mt-3"><PushStatus push={push} /></div>
        <p className="flex flex-wrap justify-center gap-x-4 gap-y-2 py-2 text-xs text-ink-3"><LegalLink doc="terms" className="py-2 underline-offset-2 hover:underline" /><LegalLink doc="privacy" className="py-2 underline-offset-2 hover:underline" /><LegalLink doc="eula" className="py-2 underline-offset-2 hover:underline">EULA</LegalLink></p>
      </Modal>
      {panel === 'id' && me && <IdCard me={me} onClose={() => setPanel(null)} />}
      {panel === 'history' && <History onClose={() => setPanel(null)} />}
      <Toast message={toast?.text ?? null} action={toast?.action} onDone={useCallback(() => setToast(null), [])} />
    </div>
  )
}

function Idle({ me, online, toggling, onToggle, push }: { me: Me | null; online: boolean; toggling: boolean; onToggle: () => void; push: ReturnType<typeof usePush> }) {
  if (!me) return <LogoLoader tone="night" label="Opening the driver app" />
  return (
    <div className="space-y-4">
      <div>
        <h2 className="t-headline">{online ? 'You are online' : 'You are offline'}</h2>
        <p className="text-sm text-night-mute">{online ? 'Waiting for booking requests nearby.' : 'Go online to appear on the passenger map.'}</p>
      </div>
      {!me.eligible && (
        <div className="rounded-xl border-l-[3px] border-l-sos bg-night-2 px-4 py-2.5 text-sm" role="alert">
          <p className="font-semibold">You cannot go online</p>
          <ul className="mt-0.5 text-night-mute">{me.issues.map((i) => <li key={i}>{i}</li>)}</ul>
          <p className="mt-2 text-night-mute">Renew your documents, then send them to LazeePH and sign in again.</p>
        </div>
      )}
      <dl className="grid grid-cols-3 divide-x divide-night-line rounded-xl border border-night-line text-center">
        <div className="px-2 py-3"><dt className="text-xs text-night-mute">Trips today</dt><dd className="mt-0.5 text-xl font-semibold tnum">{me.today.completed}</dd></div>
        <div className="px-2 py-3"><dt className="text-xs text-night-mute">Distance</dt><dd className="mt-0.5 text-xl font-semibold tnum">{km(me.today.distance_m)}</dd></div>
        <div className="px-2 py-3"><dt className="text-xs text-night-mute">Rating</dt><dd className="mt-0.5 text-xl font-semibold tnum">{me.profile.rating_count ? <span className="inline-flex items-center gap-1">{me.profile.rating_avg.toFixed(1)}<IconStar filled size={16} className="text-amber-300" /></span> : '—'}</dd></div>
      </dl>
      <PushPrompt push={push} tone="dark" what="booking requests and passenger messages" />
      <button onClick={onToggle} disabled={toggling || (!online && !me.eligible)} className={`${online ? 'btn-night' : 'btn-light'} w-full text-base`}>
        {toggling ? <Spinner /> : online ? <><IconX size={19} />Go offline</> : <><IconPlay size={19} />Go online</>}
      </button>
    </div>
  )
}

/** Incoming request with a countdown ring. */
/** Where the passenger is right now, relative to the pickup pin (blue dot on the map). */
function PassengerWhere({ b }: { b: DBooking }) {
  const pl = b.passenger.location
  if (!pl) return <p className="text-xs text-night-mute">Passenger's live location not shared yet. Go to the pickup pin.</p>
  const d = Math.round(haversine(pl, b.pickup))
  return (
    <p className="flex items-center gap-2 text-sm text-night-text">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-blue-500 ring-2 ring-white" aria-hidden />
      {d <= 30 ? 'Passenger is at the pickup point' : `Passenger is ${d < 1000 ? `${d} m` : km(d)} from the pickup point`}
      {pl.accuracy_m && pl.accuracy_m > 50 ? <span className="text-night-mute">(±{pl.accuracy_m} m)</span> : null}
    </p>
  )
}

function Request({ b, onAccept, onDecline, onAskFee, busy, sabay, fix }: { b: DBooking; onAccept: () => void; onDecline: () => void; onAskFee: (n: number) => void; busy: boolean; sabay?: boolean; fix: Fix | null }) {
  const { city } = useConfig()
  const now = useNow(250)
  const rule = city.rides?.pickup_fee
  const asked = b.pickup_fee?.asked ?? null
  const [feeOpen, setFeeOpen] = useState(false)
  // A hint only: the server checks the distance and the amount again.
  const away = fix ? Math.round(haversine(fix, b.pickup)) : null
  const canAsk = !!rule && !sabay && asked == null && away != null && away >= rule.min_distance_m
  const total = asked != null && rule ? rule.answer_seconds : city.booking.accept_timeout_seconds
  const left = b.expires_at ? Math.max(0, (new Date(b.expires_at).getTime() - now) / 1000) : 0
  const R = 26, C = 2 * Math.PI * R
  return (
    <div className="space-y-4" role="alert" aria-live="assertive">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow text-brand-300">{sabay ? 'Sabay: a passenger on your way' : b.scheduled_at ? `Booked ride for ${dateTime(b.scheduled_at)}` : 'New booking request'}</p>
          <h2 className="t-headline mt-1 truncate">{b.passenger.name}</h2>
          <p className="text-sm text-night-mute">{b.passenger.is_guest ? 'Guest passenger' : 'Registered passenger'} · <span className="tnum">{mins(b.duration_s)} · {km(b.distance_m)}</span></p>
        </div>
        <div className="relative h-16 w-16 shrink-0" aria-label={`${Math.ceil(left)} seconds to respond`}>
          <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90" aria-hidden>
            <circle cx="32" cy="32" r={R} stroke="#3A2D24" strokeWidth="5" fill="none" />
            <circle cx="32" cy="32" r={R} stroke={left < 8 ? '#F04438' : '#F6EEE6'} strokeWidth="5" fill="none" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - left / total)} style={{ transition: 'stroke-dashoffset 250ms linear' }} />
          </svg>
          <span className="absolute inset-0 grid place-items-center text-xl font-semibold tnum">{Math.ceil(left)}</span>
        </div>
      </div>
      {sabay && <p className="rounded-xl bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">This passenger is going your way and agreed to share. Your current passenger stays on board.</p>}
      <TripStops pickup={b.pickup.address} drop={b.destination.address} via={b.stops} />
      <p className="rounded-xl bg-night-2 px-3 py-2 text-sm font-semibold text-night-text">{partyLabel(b.passengers)}</p>
      <PassengerWhere b={b} />
      {b.note && <p className="rounded-xl bg-night-2 px-3 py-2 text-sm text-night-mute">Note: <span className="text-night-text">{b.note}</span></p>}
      {b.fare_estimate != null && (
        <p className="flex items-baseline justify-between border-t border-night-line pt-3 text-sm text-night-mute">Estimated fare, paid by the passenger <span className="text-xl font-semibold text-night-text tnum">{peso(b.fare_to_pay ?? b.fare_estimate)}</span></p>
      )}
      {asked != null ? (
        <>
          <p className="rounded-xl bg-brand-500/15 px-3 py-2.5 text-sm text-night-text" role="status">You asked <span className="font-semibold tnum">{peso(asked)}</span> extra to go get them. Waiting for {b.passenger.name} to agree. If they decline, the ride closes.</p>
          <button onClick={onDecline} disabled={busy} className="btn-night w-full text-base"><IconX size={19} />Withdraw and decline</button>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={onDecline} disabled={busy} className="btn-night text-base"><IconX size={19} />Decline</button>
            <button onClick={onAccept} disabled={busy || left <= 0} className="btn-light text-base">{busy ? <Spinner /> : <><IconCheck size={19} />Accept</>}</button>
          </div>
          {canAsk && (
            <button onClick={() => setFeeOpen(true)} disabled={busy || left <= 0} className="w-full rounded-xl border border-night-line py-3 text-sm font-semibold text-night-text">
              Pickup is {km(away)} away. Ask for a pickup fee
            </button>
          )}
        </>
      )}
      <Modal open={feeOpen} onClose={() => setFeeOpen(false)} title="Ask for a pickup fee">
        {rule && <FeePicker rule={rule} away={away} onPick={(n) => { setFeeOpen(false); onAskFee(n) }} />}
      </Modal>
    </div>
  )
}

function FeePicker({ rule, away, onPick }: { rule: { max: number; step: number }; away: number | null; onPick: (n: number) => void }) {
  const options = Array.from({ length: Math.floor(rule.max / rule.step) }, (_, i) => (i + 1) * rule.step)
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-3">The passenger sees your distance{away != null ? ` (${km(away)})` : ''} and the amount. They can agree or decline. If they decline, the ride closes and it does not count against either of you.</p>
      <div className="grid grid-cols-4 gap-2">
        {options.map((n) => <button key={n} onClick={() => onPick(n)} className="min-h-[48px] rounded-xl border-2 border-ink-3/40 bg-paper font-semibold tnum text-ink hover:border-brand hover:bg-brand-50 active:scale-[0.97]">{peso(n)}</button>)}
      </div>
    </div>
  )
}

function TripStops({ pickup, drop, active, via = [] }: { pickup: string | null; drop: string | null; active?: 'pickup' | 'drop'; via?: { address?: string | null }[] }) {
  return (
    <div className="relative space-y-3 rounded-xl border border-night-line p-4 text-sm">
      <span className="absolute left-[19px] top-[26px] h-[calc(100%-52px)] w-px bg-night-3" aria-hidden />
      <p className={`relative flex gap-3 ${active === 'drop' ? 'text-night-mute' : ''}`}><span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand-400" aria-hidden /><span><span className="block text-xs text-night-mute">Pickup</span>{pickup ?? 'See map'}</span></p>
      {via.map((s, i) => <p key={i} className="relative flex gap-3"><span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-night-mute" aria-hidden /><span><span className="block text-xs text-night-mute">Stop {i + 1}</span>{s.address || 'See map'}</span></p>)}
      <p className={`relative flex gap-3 ${active === 'pickup' ? 'text-night-mute' : ''}`}><span className="mt-2 h-2 w-2 shrink-0 bg-night-text" aria-hidden /><span><span className="block text-xs text-night-mute">Drop-off</span>{drop ?? 'See map'}</span></p>
    </div>
  )
}

function ActiveTrip({ b, busy, onAct, onChat, unread, navEta }: { b: DBooking; busy: boolean; onAct: (a: string, r?: string) => void; onChat: () => void; unread: number; navEta: ReturnType<typeof useRoute> }) {
  const [cancelOpen, setCancelOpen] = useState(false)
  const next: Record<string, [string, string]> = {
    accepted: ['arriving', 'Start heading to pickup'], driver_arriving: ['arrived', "I've arrived at pickup"],
    arrived: ['start', 'Passenger on board, start trip'], in_progress: ['complete', 'Complete trip'],
  }
  const [action, label] = next[b.status] ?? []
  const ActIcon = { arriving: IconRoute, arrived: IconPin, start: IconPlay, complete: IconFlag }[action as string] ?? IconCheck
  const target = b.status === 'in_progress' ? b.destination : b.pickup
  const steps = ['accepted', 'driver_arriving', 'arrived', 'in_progress']
  const idx = steps.indexOf(b.status)
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow text-brand-300">{BOOKING_LABEL[b.status]}</p>
          <h2 className="t-headline mt-1">{b.status === 'in_progress' ? 'Drop off at ' : 'Pick up at '}{target.address ?? 'the pin on the map'}</h2>
          {navEta && <p className="text-sm text-night-mute tnum">{mins(navEta.duration_s)} · {km(navEta.distance_m)} away</p>}
        </div>
      </div>
      <ol className="flex gap-1" aria-label="Trip progress">{steps.map((s, i) => <li key={s} className={`h-1 flex-1 rounded-full ${i <= idx ? 'bg-brand-400' : 'bg-night-3'}`}><span className="sr-only">{BOOKING_LABEL[s]}{i <= idx ? ' done' : ''}</span></li>)}</ol>
      <div className="flex items-center gap-3">
        <Avatar name={b.passenger.name} size={44} tone="dark" />
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{b.passenger.name}</p><p className="text-xs text-night-mute">{partyLabel(b.passengers)} · Ref {b.reference}</p></div>
      </div>
      {(b.stops?.length ?? 0) > 0 && <TripStops pickup={b.pickup.address} drop={b.destination.address} via={b.stops} active={b.status === 'in_progress' ? 'drop' : 'pickup'} />}
      {b.sabay_discount ? <p className="rounded-xl bg-night-2 px-3 py-2 text-sm text-night-mute">Sabay fare for this passenger: <span className="font-semibold text-night-text tnum">{peso(b.fare_to_pay)}</span> (was {peso(b.fare_estimate)})</p> : null}
      {b.status !== 'in_progress' && <PassengerWhere b={b} />}
      <ActionButtons tone="dark" items={[tripAction.message(onChat, unread), tripAction.call(b.passenger.phone), tripAction.navigate(target.lat, target.lng)]} />
      {action && <button onClick={() => onAct(action)} disabled={busy} className="btn-light w-full text-base">{busy ? <Spinner /> : <><ActIcon size={20} />{label}</>}</button>}
      {b.status !== 'in_progress' && <button onClick={() => setCancelOpen(true)} className="flex w-full items-center justify-center gap-1.5 py-1 text-sm font-semibold text-night-mute hover:text-red-300"><IconX size={15} />Cancel trip</button>}
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel this trip?">
        <p className="mb-3 text-sm text-ink-3">Cancellations are recorded and reviewed by LazeePH.</p>
        {b.status === 'arrived' && b.no_show_after && (Date.parse(b.no_show_after) <= Date.now()
          ? <button className="btn-primary mb-3 w-full" onClick={() => { setCancelOpen(false); onAct('no-show') }}>Passenger didn't show up</button>
          : <p className="mb-3 rounded-xl bg-paper px-3 py-2 text-sm text-ink-3">Passenger not here? Wait at the pickup point until {new Date(b.no_show_after).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, then report a no-show. It is checked by your GPS.</p>)}
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">{['Passenger not at pickup point', 'Passenger asked to cancel', 'Vehicle problem', 'Unsafe situation'].map((r) => (
          <button key={r} className="block w-full px-4 py-4 text-left font-medium hover:bg-paper" onClick={() => { setCancelOpen(false); onAct('cancel', r) }}>{r}</button>
        ))}</div>
      </Modal>
    </div>
  )
}

function RatePassenger({ b, onDone }: { b: DBooking; onDone: () => void }) {
  const [stars, setStars] = useState(0)
  const [err, setErr] = useState<string | null>(null)
  const submit = async () => {
    try { await api(`/bookings/${b.id}/rating`, { scope: 'driver', body: { stars } }); onDone() } catch (e: any) { setErr(e.message) }
  }
  return (
    <div className="space-y-4 text-center">
      <p className="text-ink-2">How was {b.passenger.name}?</p>
      <StarInput value={stars} onChange={setStars} />
      {err && <Banner tone="error">{err}</Banner>}
      <button className="btn-ink w-full" disabled={!stars} onClick={submit}>Submit</button>
      <button className="w-full text-sm font-semibold text-ink-3 hover:text-ink" onClick={onDone}>Skip</button>
    </div>
  )
}

function IdCard({ me, onClose }: { me: Me; onClose: () => void }) {
  const { city } = useConfig()
  const [qr, setQr] = useState<string | null>(null)
  useEffect(() => { QRCode.toDataURL(me.verify_url, { width: 240, margin: 1 }).then(setQr) }, [me.verify_url])
  const p = me.profile
  return (
    <Modal open onClose={onClose} title="Driver identification">
      <div className="overflow-hidden rounded-2xl border border-line">
        <div className="border-b border-line bg-paper px-4 py-3">
          <p className="eyebrow">LazeePH verified driver</p>
          <p className="mt-0.5 font-semibold">{city.name} · Verified tricycle driver</p>
        </div>
        <div className="flex gap-4 p-4">
          <Avatar name={p.name} src={p.photo_url} size={84} className="rounded-xl" />
          <div className="min-w-0 text-sm">
            <p className="text-lg font-semibold leading-tight">{p.name}</p>
            <p className="font-mono font-semibold text-brand-700">{p.driver_code}</p>
            <p className="mt-2">Plate <span className="plate">{p.plate_no}</span>{p.body_no && <> · Body #{p.body_no}</>}</p>
            <p className="mt-1">Franchise {p.franchise_no}</p>
            <p className="text-ink-3">License valid to {p.license_expiry}</p>
          </div>
        </div>
        <div className="flex flex-col items-center border-t border-line p-4">
          {qr ? <img src={qr} alt={`Verification QR code for ${p.driver_code}`} width={192} height={192} decoding="async" className="keep-white h-48 w-48 rounded-lg bg-white p-1" /> : <Spinner className="h-5 w-5 text-ink-3" />}
          <p className="mt-2 text-center text-xs text-ink-3">Passengers scan this to check your status live with LazeePH. Screenshots are not accepted as proof.</p>
        </div>
      </div>
    </Modal>
  )
}

function History({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<{ data: any[] } | null>(null)
  useEffect(() => { api<{ data: any[] }>('/driver/bookings', { scope: 'driver' }).then(setData).catch(() => setData({ data: [] })) }, [])
  return (
    <Modal open onClose={onClose} title="Trip history">
      {!data ? <Spinner className="h-5 w-5 text-ink-3" /> : data.data.length === 0 ? <p className="py-8 text-center text-ink-3">No trips yet.</p> : (
        <ul className="divide-y divide-line">{data.data.map((b) => (
          <li key={b.id} className="py-3">
            <div className="flex justify-between gap-2"><p className="truncate font-medium">{b.destination.address ?? 'Trip'}</p><span className="shrink-0 text-xs font-semibold text-ink-3">{BOOKING_LABEL[b.status]}</span></div>
            <p className="text-sm text-ink-3 tnum">{dateTime(b.created_at)} · {km(b.distance_m)}{b.fare_estimate ? ` · ${peso(b.fare_estimate)}` : ''}</p>
          </li>
        ))}</ul>
      )}
    </Modal>
  )
}
