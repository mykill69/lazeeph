import { useNativeBanners } from '../../lib/banners'
import { useKeepAlive } from '../../lib/keepAlive'
import LogoLoader from '../../components/LogoLoader'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { Map as MLMap } from 'maplibre-gl'
import MapView, { type MarkerSpec, type RouteSpec } from '../../components/Map'
import OtpLogin from '../../components/OtpLogin'
import Chat from '../../components/Chat'
import { PlaceSearchModal, SearchShortcut } from '../../components/PlaceSearch'
import { Avatar, Banner, DemoBadge, Modal, PushPrompt, Spinner, StarInput, Toast } from '../../components/ui'
import { ArtTricycle } from '../../components/illustrations'
import { IconBack, IconCalendar, IconChat, IconChevronUp, IconClock, IconPhone, IconRoute, IconX, IconCrosshair, IconPin, IconMinus, IconPlus, IconSearch, IconShield, IconStar, IconUsers, TrikeIcon } from '../../components/icons'
import { api, auth, newKey } from '../../lib/api'
import { fareFor, useConfig, type Party } from '../../lib/config'
import { useGeolocation, useNow, useOnline, usePoll } from '../../lib/hooks'
import { haversine, reverseGeocode, snapToRoute, useRoute, type LatLng } from '../../lib/geo'
import { BOOKING_LABEL, dateTime, km, mins, partyLabel, peso } from '../../lib/format'
import { unlinkPush, useAppManifest, usePush, useServiceWorkerMessages } from '../../lib/push'
import { useUnreadMessages } from '../../lib/inbox'
import SosPanel, { SosButton, useSos } from './Sos'
import Splash from '../../components/Splash'
import { AccountScreen, type Me } from './Account'
import { Register } from './Register'
import Inbox from './Inbox'
import Home, { greeting } from './Home'
import Activity from './Activity'
import FoodApp from './Food'
import { CartProvider } from '../../lib/food'
import { ShareTripPanel } from './TrustedContacts'
import { locationSignals } from '../../lib/native'

// iLista is its own chunk: it loads only when opened.
const ILista = lazy(() => import('../ilista/ILista'))

type Place = LatLng & { name: string; address?: string }
type Nearby = { driver_code: string; first_name: string; plate_no: string; body_no: string | null; rating_avg: number; rating_count: number; lat: number; lng: number; heading: number | null; distance_m: number; eta_min: number }
export type Booking = {
  id: number; reference: string; status: string; dispatch_mode: string
  pickup: Place & { address: string | null }; destination: Place & { address: string | null }
  distance_m: number | null; duration_s: number | null; route_approximate: boolean; fare_estimate: number | null; passengers?: Party
  expires_at: string | null; created_at: string; cancel_reason: string | null; cancelled_by: string | null; my_rating: number | null
  scheduled_at?: string | null; stops?: { lat: number; lng: number; address?: string | null }[]; share_ok?: boolean; sabay?: boolean
  sabay_discount?: number | null; fare_to_pay?: number | null
  pickup_fee?: { asked: number; agreed: number | null; driver_away_m: number | null } | null
  cancel_strike?: boolean; strike?: string | null; shared_with?: number[]
  driver: null | { driver_code: string; name: string; photo_url: string | null; plate_no: string; body_no: string | null; vehicle: string | null; franchise_no: string; rating_avg: number; rating_count: number; trips_count: number; phone: string | null; verify_path: string; location: null | { lat: number; lng: number; heading: number | null; at: string; stale: boolean } }
}

const pk0 = (p: LatLng) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`
const mapBtn = 'liquid pointer-events-auto grid h-12 w-12 place-items-center rounded-full text-ink transition-transform active:scale-95'


export default function PassengerApp() {
  const [authed, setAuthed] = useState(!!auth.get('passenger'))
  const [me, setMe] = useState<Me | null>(null)
  const { city } = useConfig()
  useAppManifest('ride')
  useEffect(() => {
    const h = (e: Event) => (e as CustomEvent).detail === 'passenger' && (setAuthed(false), setMe(null))
    window.addEventListener('trisakay:logout', h)
    return () => window.removeEventListener('trisakay:logout', h)
  }, [])
  useEffect(() => { if (authed && !me) api<Me>('/me', { scope: 'passenger' }).then(setMe).catch(() => {}) }, [authed, me])
  const logout = async () => {
    // The next person on this phone must not see this person's cart or delivery address.
    ['trisakay.cart', 'trisakay.deliver_to'].forEach((k) => localStorage.removeItem(k))
    await unlinkPush('passenger'); api('/auth/logout', { method: 'POST', scope: 'passenger' }).catch(() => {}); auth.clear('passenger'); setMe(null); setAuthed(false) }

  return (
    <>
      <Splash app="ride" />
      {!authed ? <OtpLogin role="passenger" title={`Welcome to ${city.app_name}`} subtitle={`Rides, food, Pabakal and Padala in ${city.name}. Enter your mobile number to sign in, or to create an account if you are new.`} onDone={(u: Me) => { setMe(u); setAuthed(true) }} />
        : !me ? <LogoLoader label={`Opening ${city.app_name}`} />
        : !me.profile_complete ? <Register me={me} onDone={setMe} onLogout={logout} />
        : <Shell me={me} onMe={setMe} onLogout={logout} />}
    </>
  )
}

/** Signed in and registered: Home (all services), Sakay (rides), Kaon (food), Activity and Account. */
function Shell({ me, onMe, onLogout }: { me: Me; onMe: (m: Me) => void; onLogout: () => void }) {
  const nav = useNavigate()
  const location = useLocation()
  const push = usePush('passenger')
  useNativeBanners('passenger')
  // While a ride or an order is under way, keep updates coming when the user switches apps (Android).
  const { city } = useConfig()
  const ride = usePoll<{ booking: Booking | null }>('/passenger/bookings/active', 30000, 'passenger')
  const orders = usePoll<{ orders: unknown[] }>('/passenger/food/orders/active', 30000, 'passenger')
  const trip = !!ride.data?.booking
  useKeepAlive(trip || !!orders.data?.orders.length, `${city.app_name} is on`, trip ? 'Your ride is in progress.' : 'Your order is in progress.')
  // A notification tapped while the app is open: go where it points (ride chat is handled by the ride screen).
  useServiceWorkerMessages(useCallback((m) => {
    if (m.type !== 'open' || !m.url) return
    const i = m.url.indexOf('/ride/')
    if (i >= 0 && !m.url.includes('chat')) nav(m.url.slice(i))
  }, [nav]))
  // Old links to /ride?chat=1 belong to the ride screen now.
  if (location.pathname.replace(/\/$/, '').endsWith('/ride') && location.search.includes('chat')) return <Navigate to={`/ride/book${location.search}`} replace />
  return (
    <CartProvider>
      <Routes>
        <Route index element={<Home me={me} />} />
        <Route path="book" element={<Ride me={me} />} />
        <Route path="food/*" element={<FoodApp me={me} />} />
        <Route path="ilista/*" element={<Suspense fallback={<LogoLoader label="Opening iLista" />}><ILista name={me.first_name || me.name || ''} /></Suspense>} />
        <Route path="activity" element={<Activity />} />
        <Route path="inbox" element={<Inbox />} />
        <Route path="account" element={<AccountScreen me={me} onChange={onMe} onClose={() => nav('/ride')} onLogout={onLogout} push={push} />} />
        <Route path="*" element={<Navigate to="/ride" replace />} />
      </Routes>
    </CartProvider>
  )
}

function Ride({ me }: { me: Me }) {
  const { city, platform } = useConfig()
  const online = useOnline()
  const geo = useGeolocation()
  const push = usePush('passenger')
  const location = useLocation()
  const navigate = useNavigate()
  const [manualPickup, setManualPickup] = useState<(LatLng & { name?: string }) | null>(null)
  const [pickupSearch, setPickupSearch] = useState(false)
  const [pickingPickup, setPickingPickup] = useState(false)
  const pickup: LatLng | null = manualPickup ?? (geo.fix ? { lat: geo.fix.lat, lng: geo.fix.lng } : null)
  const [pickupAddr, setPickupAddr] = useState<string | null>(null)
  const [dest, setDest] = useState<Place | null>(null)
  const [selected, setSelected] = useState<string | null>(null) // driver_code or null = nearest
  const [party, setParty] = useState<Party>({ regular: 1, discounted: 0 })
  const [stops, setStops] = useState<Place[]>([])
  const [share, setShare] = useState(false)
  const [when, setWhen] = useState<string | null>(null) // datetime-local value; null = now
  const [stopSearch, setStopSearch] = useState(false)
  const [sheetMin, setSheetMin] = useState(false) // bottom sheet collapsed so the map is visible
  const [searchOpen, setSearchOpen] = useState(false)
  const [recents, setRecents] = useState<Place[]>([])
  const [chatOpen, setChatOpen] = useState(() => new URLSearchParams(location.search).has('chat'))
  const [toast, setToast] = useState<{ text: React.ReactNode; action?: { label: string; onClick: () => void } } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const idemKey = useRef<string | null>(null)

  const [tripOn, setTripOn] = useState(false) // poll faster only while a trip is on
  const active = usePoll<{ booking: Booking | null; recent: Booking | null; upcoming?: Booking[] }>('/passenger/bookings/active', tripOn ? 3000 : 8000, 'passenger')
  const booking = active.data?.booking ?? null
  // A finished ride the passenger dismissed (or skipped rating) stays hidden; the server keeps sending it for a while.
  const [dismissed, setDismissed] = useState<number[]>(() => { try { return JSON.parse(localStorage.getItem('lazee.dismissed-rides') ?? '[]') } catch { return [] } })
  const dismiss = (id: number) => setDismissed((d) => { const n = [...d.filter((x) => x !== id), id].slice(-20); localStorage.setItem('lazee.dismissed-rides', JSON.stringify(n)); return n })
  const recent = active.data?.recent && !dismissed.includes(active.data.recent.id) ? active.data.recent : null
  // The passenger declined the driver's pickup fee: their own choice, not the driver turning them down.
  const feeDeclined = recent?.status === 'rejected' && recent.cancelled_by === 'passenger'
  const upcoming = active.data?.upcoming ?? []
  useEffect(() => setTripOn(!!booking), [!!booking]) // eslint-disable-line react-hooks/exhaustive-deps
  const sos = useSos(booking)

  // Opened from a chat notification (?chat=1): show the chat, then tidy the URL.
  useEffect(() => { if (location.search.includes('chat')) navigate(location.pathname, { replace: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // "Book for later": the earliest allowed pickup time, then pick where to. Home's Schedule card opens /ride/book?later=1.
  const bookLater = () => { const d = new Date(Date.now() + ((city.rides?.schedule.min_lead_minutes ?? 20) + 1) * 60000); setWhen(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)); setSearchOpen(true) }
  const laterAsked = useRef(new URLSearchParams(location.search).has('later'))
  useEffect(() => {
    if (!laterAsked.current || !pickup) return
    laterAsked.current = false
    navigate(location.pathname, { replace: true })
    if (!booking && city.rides?.schedule.enabled) bookLater()
  }, [!!pickup]) // eslint-disable-line react-hooks/exhaustive-deps
  const openChat = useCallback(() => setChatOpen(true), [])
  const unread = useUnreadMessages('passenger', booking?.id ?? null, chatOpen, useCallback((n) => {
    setToast({ text: <><b className="font-semibold">{n.title}</b><span className="block truncate text-white/75">{n.body}</span></>, action: { label: 'Reply', onClick: openChat } })
  }, [openChat]))
  useServiceWorkerMessages(useCallback((m) => {
    if (m.type === 'open' && m.url?.includes('chat')) openChat()
    if (m.type === 'push') active.reload()
  }, [openChat])) // eslint-disable-line react-hooks/exhaustive-deps

  const nearbyPath = !booking && pickup ? `/passenger/drivers/nearby?lat=${pickup.lat.toFixed(5)}&lng=${pickup.lng.toFixed(5)}` : null
  const nearby = usePoll<{ drivers: Nearby[]; open: boolean }>(nearbyPath, 6000, 'passenger')
  const drivers = nearby.data?.drivers ?? []
  // A chosen tricycle that went offline or got booked is no longer selectable.
  useEffect(() => { if (selected && nearby.data && !drivers.some((d) => d.driver_code === selected)) setSelected(null) }, [nearby.data]) // eslint-disable-line react-hooks/exhaustive-deps
  // A new booking starts with the full sheet showing.
  useEffect(() => setSheetMin(false), [booking?.id])
  // Last few distinct destinations, offered as one-tap shortcuts on the home sheet.
  useEffect(() => {
    if (booking) return
    api<{ data: Booking[] }>('/passenger/bookings', { scope: 'passenger' }).then((r) => {
      const seen = new Set<string>()
      setRecents(r.data.filter((b) => b.status === 'completed' && b.destination.address).filter((b) => !seen.has(b.destination.address!) && !!seen.add(b.destination.address!))
        .slice(0, 4).map((b) => ({ lat: b.destination.lat, lng: b.destination.lng, name: b.destination.address! })))
    }).catch(() => {})
  }, [booking?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Reverse-geocode the pickup point (debounced by rounding).
  const pk = pickup ? `${pickup.lat.toFixed(4)},${pickup.lng.toFixed(4)}` : ''
  useEffect(() => { if (manualPickup?.name) setPickupAddr(manualPickup.name); else if (pickup) reverseGeocode(pickup).then(setPickupAddr) }, [pk]) // eslint-disable-line react-hooks/exhaustive-deps

  // Planned route (before booking) and live routes (during booking).
  const planRoute = useRoute(!booking ? pickup : null, !booking ? dest : null)
  const drv = booking?.driver?.location
  const toPickup = useRoute(drv && booking && ['accepted', 'driver_arriving'].includes(booking.status) ? drv : null, booking?.pickup, 30000)
  const tripRoute = useRoute(booking ? booking.pickup : null, booking ? booking.destination : null)

  const localFare = planRoute && city.fare.display ? fareFor(city.fare, planRoute.distance_m, party) : null
  // With stops the distance runs through them, so the server works the fare out (same formula, real legs).
  const [serverEst, setServerEst] = useState<{ fare_estimate: number | null; sabay_saving: number | null; distance_m: number | null } | null>(null)
  const estKey = !booking && pickup && dest && (stops.length || share) ? JSON.stringify([pk0(pickup), pk0(dest), stops.map(pk0), share, party]) : ''
  useEffect(() => {
    setServerEst(null)
    if (!estKey || !pickup || !dest) return
    const t = setTimeout(() => {
      api<any>('/passenger/estimate', { scope: 'passenger', body: { pickup_lat: pickup.lat, pickup_lng: pickup.lng, dest_lat: dest.lat, dest_lng: dest.lng,
        passengers_regular: party.regular, passengers_discounted: party.discounted, stops: stops.map((s) => ({ lat: s.lat, lng: s.lng, address: s.name })), share } })
        .then(setServerEst).catch(() => {})
    }, 500)
    return () => clearTimeout(t)
  }, [estKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const fare = localFare && stops.length ? (serverEst?.fare_estimate != null ? { ...localFare, total: serverEst.fare_estimate } : null) : localFare
  const sabaySaving = share ? serverEst?.sabay_saving ?? null : null

  // Clear plan when a booking becomes active; surface terminal outcomes.
  const lastStatus = useRef<string | null>(null)
  useEffect(() => {
    const s = booking?.status ?? null
    if (lastStatus.current && lastStatus.current !== s && !s && recent) {
      if ((recent.status === 'rejected' && recent.cancelled_by !== 'passenger') || recent.status === 'expired') setToast({ text: recent.status === 'rejected' ? 'The driver declined. You can request another tricycle.' : 'No response from the driver. Please try again.' })
    }
    if (s) { setDest(null); setSelected(null); setStops([]); setShare(false); setWhen(null) }
    if (!s) setChatOpen(false)
    lastStatus.current = s
  }, [booking?.status, recent])

  const request = async () => {
    if (!pickup || !dest) return
    setBusy(true); setErr(null)
    idemKey.current ??= newKey() // same key on retry → never a duplicate booking
    try {
      const at = when ? new Date(when).toISOString() : undefined
      await api('/passenger/bookings', { scope: 'passenger', headers: { 'Idempotency-Key': idemKey.current }, body: {
        pickup_lat: pickup.lat, pickup_lng: pickup.lng, pickup_address: pickupAddr, dest_lat: dest.lat, dest_lng: dest.lng,
        dest_address: dest.name, driver_code: at ? undefined : selected ?? undefined, passengers_regular: party.regular, passengers_discounted: party.discounted,
        stops: stops.length ? stops.map((s) => ({ lat: s.lat, lng: s.lng, address: s.name })) : undefined, share, scheduled_at: at,
        ...(await locationSignals(true)) } }) // fake-GPS phones cannot book
      idemKey.current = null
      if (at) {
        // A booked-ahead ride has no driver yet: go back to the start screen, where it is listed.
        setToast({ text: `Ride booked for ${dateTime(at)}. We will find a tricycle a few minutes before.` })
        setDest(null); setSelected(null); setStops([]); setShare(false); setWhen(null)
      }
      await active.reload()
    } catch (e: any) {
      setErr(e.message)
      if (e.status && e.status < 500) idemKey.current = null
    } finally { setBusy(false) }
  }

  const cancelUpcoming = async (b: Booking) => {
    try { await api(`/passenger/bookings/${b.id}/cancel`, { scope: 'passenger', body: { reason: 'Changed my plans' } }); setToast({ text: 'Booked ride cancelled' }); active.reload() }
    catch (e: any) { setToast({ text: e.message }) }
  }

  const retryFromRecent = () => {
    if (!recent) return
    setDest({ lat: recent.destination.lat, lng: recent.destination.lng, name: recent.destination.address || 'Destination' })
    dismiss(recent.id)
  }

  const cancel = async (reason: string) => {
    if (!booking) return
    try { await api(`/passenger/bookings/${booking.id}/cancel`, { scope: 'passenger', body: { reason } }); setToast({ text: 'Booking cancelled' }); active.reload() }
    catch (e: any) { setToast({ text: e.message }) }
  }

  // The driver asked for a pickup fee: show the answer card at once (the sheet may be folded down).
  const feeAsked = booking?.status === 'pending' && booking.pickup_fee?.agreed == null ? booking.pickup_fee?.asked : undefined
  useEffect(() => { if (feeAsked != null) setSheetMin(false) }, [feeAsked])
  const answerFee = async (agree: boolean) => {
    if (!booking) return
    // Optimistic: show the answer at once; the server's reply (or the next poll) confirms it.
    const prev = active.data
    active.setData({ ...(prev ?? { recent: null }), booking: agree ? { ...booking, status: 'accepted', fare_to_pay: booking.fare_to_pay != null ? booking.fare_to_pay + booking.pickup_fee!.asked : null, pickup_fee: { ...booking.pickup_fee!, agreed: booking.pickup_fee!.asked } } : null })
    try {
      await api(`/passenger/bookings/${booking.id}/pickup-fee`, { scope: 'passenger', body: { agree } })
      setToast({ text: agree ? 'Pickup fee agreed. Your tricycle is on the way.' : 'Pickup fee declined. You can book again.' })
    } catch (e: any) { if (prev) active.setData(prev); setToast({ text: e.message }) }
    active.reload()
  }

  // Share where the passenger actually is with the driver until pickup (they may walk to the road, or the
  // pickup pin may have been placed by hand). Sent every 10 s, or sooner after moving ~15 m.
  const sent = useRef<{ id: number; at: number; lat: number; lng: number } | null>(null)
  const sharing = !!booking && ['pending', 'accepted', 'driver_arriving', 'arrived'].includes(booking.status)
  useEffect(() => {
    if (!sharing || !booking || !geo.fix || !online) return
    const last = sent.current
    const fresh = last && last.id === booking.id
    if (fresh && Date.now() - last.at < 10000 && haversine(last, geo.fix) < 15) return
    sent.current = { id: booking.id, at: Date.now(), lat: geo.fix.lat, lng: geo.fix.lng }
    const f = geo.fix
    locationSignals().then((sig) => api(`/passenger/bookings/${booking.id}/location`, { scope: 'passenger', body: { lat: f.lat, lng: f.lng, accuracy: f.accuracy ? Math.round(f.accuracy) : undefined, ...sig } })).catch(() => {})
  }, [sharing, booking?.id, geo.fix, online, active.data]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Map content ----------
  const markers: MarkerSpec[] = useMemo(() => {
    const m: MarkerSpec[] = []
    if (booking) {
      m.push({ id: 'pickup', kind: 'pickup-pin', lat: booking.pickup.lat, lng: booking.pickup.lng, label: 'Pickup' })
      ;(booking.stops ?? []).forEach((s, i) => m.push({ id: `stop${i}`, kind: 'stop', lat: s.lat, lng: s.lng, label: `Stop ${i + 1}` }))
      m.push({ id: 'dest', kind: 'dest', lat: booking.destination.lat, lng: booking.destination.lng, label: 'Destination' })
      // Drawn on the road it is driving (to the pickup, then the trip route), not a few metres beside it.
      const on = drv && snapToRoute(drv, (booking.status === 'in_progress' ? tripRoute : toPickup)?.coordinates)
      if (drv && on) m.push({ id: 'driver', kind: drv.stale ? 'trike-stale' : 'trike-selected', lat: on.lat, lng: on.lng, heading: drv.heading, label: `Your tricycle ${booking.driver?.plate_no}` })
      if (geo.fix) m.push({ id: 'me', kind: 'me', lat: geo.fix.lat, lng: geo.fix.lng, label: 'You are here' })
    } else {
      // Blue dot = where the phone is; pin = where the tricycle should come (the same spot unless moved by hand).
      if (geo.fix) m.push({ id: 'me', kind: 'me', lat: geo.fix.lat, lng: geo.fix.lng, label: 'You are here' })
      if (pickup) m.push({ id: 'pickup', kind: 'pickup-pin', lat: pickup.lat, lng: pickup.lng, label: 'Pickup' })
      if (dest) m.push({ id: 'dest', kind: 'dest', lat: dest.lat, lng: dest.lng, label: dest.name })
      stops.forEach((s, i) => m.push({ id: `stop${i}`, kind: 'stop', lat: s.lat, lng: s.lng, label: `Stop ${i + 1}: ${s.name}` }))
      drivers.forEach((d) => m.push({ id: d.driver_code, kind: selected === d.driver_code ? 'trike-selected' : 'trike', lat: d.lat, lng: d.lng, heading: d.heading,
        label: `${d.plate_no}, ${d.eta_min} min away`, onClick: () => setSelected((s) => (s === d.driver_code ? null : d.driver_code)) }))
    }
    return m
  }, [booking, drv, pickup, dest, drivers, selected, geo.fix, stops, toPickup, tripRoute])

  const routes: RouteSpec[] = useMemo(() => {
    const r: RouteSpec[] = []
    if (booking) {
      if (toPickup) r.push({ id: 'to-pickup', coordinates: toPickup.coordinates, color: '#4A2511', dashed: true, width: 4 })
      if (tripRoute) r.push({ id: 'trip', coordinates: tripRoute.coordinates, color: booking.status === 'in_progress' ? '#EE6A12' : '#9A9EA4', width: 5 })
    } else if (planRoute) r.push({ id: 'plan', coordinates: planRoute.coordinates, color: '#4A2511', width: 5 })
    return r
  }, [booking, toPickup, tripRoute, planRoute])

  const nearestKey = drivers.filter((d) => d.distance_m <= 1500).slice(0, 3).map((d) => d.driver_code).join()
  const fit: [number, number][] | undefined = useMemo(() => {
    if (booking) {
      const pts: [number, number][] = [[booking.pickup.lng, booking.pickup.lat]]
      if (booking.status === 'in_progress') pts.push([booking.destination.lng, booking.destination.lat])
      else if (drv) pts.push([drv.lng, drv.lat])
      return pts
    }
    if (pickup && dest) return [[pickup.lng, pickup.lat], [dest.lng, dest.lat]]
    // Before choosing a destination, keep the closest few tricycles in view so the passenger can see them.
    // Only close ones (≤1.5 km): a far-off tricycle would zoom the map out and lose the passenger's own spot.
    if (pickup) return [[pickup.lng, pickup.lat], ...drivers.filter((d) => d.distance_m <= 1500).slice(0, 3).map((d) => [d.lng, d.lat] as [number, number])]
    return undefined
  }, [booking?.status, booking?.id, !!drv, pickup && dest ? 1 : 0, pk, nearestKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const onMapClick = (lng: number, lat: number) => {
    if (booking) return
    if (pickingPickup) { setManualPickup({ lat, lng }); setPickingPickup(false); setSheetMin(false); return }
    if (pickup && !dest) {
      setDest({ lat, lng, name: 'Pinned location' })
      reverseGeocode({ lat, lng }).then((a) => a && setDest((d) => (d && d.lat === lat ? { ...d, name: a } : d)))
    }
  }

  const needsLocation = !pickup && (geo.status === 'denied' || geo.status === 'unavailable' || geo.status === 'insecure')
  const mapObj = useRef<MLMap | null>(null)
  // "Locate me": drop any hand-placed pickup and bring the map back to the passenger.
  const locateMe = () => {
    if (!geo.fix) return
    if (!booking) setManualPickup(null)
    mapObj.current?.easeTo({ center: [geo.fix.lng, geo.fix.lat], zoom: Math.max(mapObj.current.getZoom(), 16), duration: 600 })
  }
  // Keep the map points above whatever covers the bottom: the chat panel or the sheet (measured, so a
  // collapsed sheet frees the map for the route). Bucketed to 40px so small reflows don't re-fit the map.
  const sheetRef = useRef<HTMLDivElement>(null)
  const swipeY = useRef(0)
  const [sheetH, setSheetH] = useState(300)
  useEffect(() => {
    const el = sheetRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSheetH(Math.ceil(el.offsetHeight / 40) * 40))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const bottomPad = chatOpen && booking ? 470 : Math.max(120, sheetH) + 20

  return (
    <div className="relative h-full overflow-hidden bg-line">
      <MapView styleUrl={city.map.style_url} center={city.map.center} zoom={city.map.zoom} markers={markers} routes={routes} fit={fit}
        fitPadding={{ top: 90, bottom: bottomPad, left: 50, right: 50 }} onMapClick={onMapClick} controls={false} mapRef={(m) => { mapObj.current = m }} />

      {/* Top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 p-4 pt-[max(1rem,env(safe-area-inset-top))]">
        {dest && !booking
          ? <button className={mapBtn} onClick={() => { setDest(null); setSelected(null); setErr(null); setStops([]); setShare(false); setWhen(null) }} aria-label="Back"><IconBack size={22} /></button>
          : <button className={mapBtn} onClick={() => navigate('/ride')} aria-label="Back to home"><IconBack size={22} /></button>}
        <div className="pointer-events-auto flex items-center gap-2">
          <DemoBadge env={platform.env} />
          {/* The trip sheet is hidden while chatting or collapsed, so SOS stays reachable up here. */}
          {booking && (chatOpen || sheetMin) && booking.status !== 'pending' && <SosButton compact disabled={!!sos.incident || sos.sending} onTrigger={() => sos.trigger(geo.fix)} />}
          {planRoute && !booking && <span className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white tnum">{mins(planRoute.duration_s)}{planRoute.approximate && <span className="font-normal text-white/60"> approx.</span>}</span>}
        </div>
      </div>
      <div className="absolute inset-x-3 top-[4.25rem] z-10 space-y-2">
        {!online && <Banner tone="error">You are offline. Live updates are paused{sos.pending ? '; your SOS will be sent when the connection returns' : ''}.</Banner>}
        {active.error && online && <Banner tone="warn">Connection problem. Showing the last known information.</Banner>}
        {pickingPickup && <Banner>Move the map to the spot, then tap it to set your pickup point. <button className="ml-1 font-semibold underline" onClick={() => { setPickingPickup(false); setSheetMin(false) }}>Cancel</button></Banner>}
      </div>

      {/* Bottom sheet (with the pickup-adjust button riding on its top edge) */}
      <div ref={sheetRef} className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex max-h-[78%] flex-col ${chatOpen && booking ? 'hidden' : ''}`}>
      {geo.fix && (!booking && manualPickup
        ? <button onClick={locateMe} className="liquid pointer-events-auto mb-4 mr-4 flex h-11 shrink-0 items-center gap-2 self-end rounded-full px-4 text-sm font-semibold text-ink"><IconCrosshair size={18} />Use my location</button>
        : <button onClick={locateMe} className={`${mapBtn} mb-4 mr-4 shrink-0 self-end`} aria-label="Show my location"><IconCrosshair size={20} /></button>)}
      <section className="liquid pointer-events-auto overflow-y-auto rounded-t-3xl px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <button type="button" onClick={() => setSheetMin((m) => !m)} aria-expanded={!sheetMin}
          onTouchStart={(e) => { swipeY.current = e.touches[0].clientY }}
          onTouchEnd={(e) => { const dy = e.changedTouches[0].clientY - swipeY.current; if (Math.abs(dy) > 30) { e.preventDefault(); setSheetMin(dy > 0) } }}
          className="relative -mx-5 mb-1 flex w-[calc(100%+2.5rem)] touch-none items-center justify-center pb-2.5 pt-2.5">
          <span className="h-1 w-9 rounded-full bg-line-2" aria-hidden />
          <span className="absolute right-5 text-xs font-semibold text-ink-3">{sheetMin ? 'Show details' : 'Hide to see map'}</span>
        </button>
        {sheetMin ? (
          <MiniSheet booking={booking} etaRoute={toPickup} title={dest ? dest.name : 'Where to?'} sub={dest ? (fare ? `${peso(fare.total)} est. · ${partyLabel(party)}` : partyLabel(party)) : drivers.length ? `${drivers.length} tricycle${drivers.length > 1 ? 's' : ''} nearby` : ''} onOpen={() => setSheetMin(false)} />
        ) : booking ? (
          <ActiveTrip booking={booking} etaRoute={toPickup} unread={unread} onChat={() => setChatOpen((o) => !o)} chatOpen={chatOpen} onCancel={cancel} onAnswerFee={answerFee}
            sosSlot={<SosButton disabled={!!sos.incident || sos.sending} onTrigger={() => sos.trigger(geo.fix)} />} />
        ) : recent && ['completed'].includes(recent.status) && !recent.my_rating ? (
          <RateTrip booking={recent} onDone={(rated) => { if (rated) setToast({ text: 'Thanks for your feedback.' }); dismiss(recent.id); active.reload() }} />
        ) : recent && ['rejected', 'expired'].includes(recent.status) && !dest ? (
          <div className="space-y-3 py-1">
            <p className="eyebrow">{feeDeclined ? 'Pickup fee declined' : recent.status === 'rejected' ? 'Declined' : 'No response'}</p>
            <h2 className="t-headline">{feeDeclined ? `You declined the ${recent.pickup_fee ? peso(recent.pickup_fee.asked) + ' ' : ''}pickup fee` : recent.status === 'rejected' ? 'The driver declined your request' : 'The driver did not respond'}</h2>
            <p className="text-ink-3">{feeDeclined ? 'No charge and no strike. Try another tricycle nearby.' : `Your trip to ${recent.destination.address ?? 'your destination'} was not booked.`}</p>
            <button className="btn-brand w-full" onClick={retryFromRecent}>Find another tricycle</button>
            <button className="btn-quiet w-full" onClick={() => dismiss(recent.id)}>Dismiss</button>
          </div>
        ) : needsLocation && !manualPickup ? (
          <div className="space-y-3 py-1">
            <h2 className="t-headline">Where should we pick you up?</h2>
            <p className="text-ink-3">{geo.status === 'insecure' ? 'Your browser only shares location on a secure (https) link, so open the app from its https address.' : geo.status === 'denied' ? 'Location permission was denied.' : 'We could not get your location.'} Tap the map to set your pickup point, or allow location in your browser settings.</p>
            <button className="btn-brand w-full" onClick={() => setPickupSearch(true)}><IconSearch size={18} />Search pickup place</button>
            <button className="btn-quiet w-full" onClick={() => { setPickingPickup(true); setSheetMin(true) }}>Pin it on the map</button>
          </div>
        ) : !dest ? (
          <div className="space-y-4 pb-1">
            {/* Pickup as a location chip, then the greeting and the one question */}
            <button className="-ml-1 flex max-w-full items-center gap-2 rounded-full py-1 pl-1 pr-3 text-left active:bg-ink/[0.04]" onClick={() => setPickupSearch(true)} aria-label="Change pickup point">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><IconPin size={18} /></span>
              <span className="min-w-0">
                <span className="block t-caption text-ink-3">{manualPickup ? 'Pickup · pinned' : 'Current location'}</span>
                <span className="flex items-center gap-1 font-semibold"><span className="truncate">{pickup ? pickupAddr ?? 'Your current location' : 'Finding your location…'}</span><IconChevronUp size={16} className="shrink-0 rotate-180 text-ink-3" /></span>
              </span>
            </button>
            <h1 className="t-title">{greeting(city.province)}, <span className="text-brand-700">{me.name?.split(' ')[0]}</span></h1>
            <button className="flex h-14 w-full items-center gap-3 rounded-full bg-ink/[0.06] px-5 text-left active:bg-ink/10 disabled:opacity-60" onClick={() => setSearchOpen(true)} disabled={!pickup}>
              <IconSearch size={20} className="text-ink-3" /><span className="t-headline font-semibold text-ink-3">Where to?</span>
            </button>

            {/* Choose your ride: now, or booked for a time */}
            <div className={`grid gap-2 ${city.rides?.schedule.enabled ? 'grid-cols-2' : ''}`}>
              <button className="flex min-h-[92px] flex-col justify-between rounded-[20px] bg-white p-3.5 text-left shadow-card active:scale-[0.98] disabled:opacity-60" disabled={!pickup} onClick={() => { setWhen(null); setSearchOpen(true) }}>
                <span className="flex w-full items-center justify-between"><span className="font-semibold">Ride now</span><ArtTricycle size={40} className="-my-1" /></span>
                <span className="t-caption text-ink-3">{drivers[0] ? `Nearest in ${drivers[0].eta_min} min` : 'Tricycle to your door'}</span>
              </button>
              {city.rides?.schedule.enabled && (
                <button className="flex min-h-[92px] flex-col justify-between rounded-[20px] bg-ink p-3.5 text-left text-white active:scale-[0.98] disabled:opacity-60 dark:bg-white/10" disabled={!pickup}
                  onClick={bookLater}>
                  <span className="flex w-full items-center justify-between"><span className="font-semibold">Book for later</span><span className="grid h-9 w-9 place-items-center rounded-full bg-white/15"><IconCalendar size={18} /></span></span>
                  <span className="t-caption text-white/70">Pick a pickup time</span>
                </button>
              )}
            </div>

            {recents.length > 0 && (
              <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-0.5" aria-label="Recent destinations">
                {recents.map((r) => (
                  <button key={r.name} className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 t-body font-semibold ring-1 ring-inset ring-line-2 disabled:opacity-60" onClick={() => setDest(r)} disabled={!pickup}>
                    <IconClock size={16} className="text-brand-700" /><span className="max-w-[170px] truncate">{r.name}</span>
                  </button>
                ))}
              </div>
            )}

            {upcoming.length > 0 && (
              <section aria-label="Booked rides">
                <h2 className="t-headline mb-2">Booked rides</h2>
                <ul className="space-y-2">{upcoming.map((u) => (
                  <li key={u.id} className="flex items-center gap-3 rounded-[20px] bg-white px-4 py-3 shadow-card">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-brand-50 text-brand-700"><IconCalendar size={20} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{dateTime(u.scheduled_at)}</span>
                      <span className="block truncate text-sm text-ink-3">To {u.destination.address ?? 'destination'}{u.stops?.length ? ` · ${u.stops.length} stop${u.stops.length > 1 ? 's' : ''}` : ''}{u.fare_estimate != null ? ` · ${peso(u.fare_estimate)} est.` : ''}</span>
                    </span>
                    <button className="shrink-0 py-2 text-sm font-semibold text-ink-3 hover:text-sos" onClick={() => cancelUpcoming(u)}>Cancel</button>
                  </li>
                ))}</ul>
              </section>
            )}

            <section>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="t-headline">Tricycles near you</h2>
                {drivers.length > 0 && <span className="flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 t-caption font-semibold text-brand-700"><span className="relative flex h-2 w-2" aria-hidden><span className="sos-ping absolute inset-0 rounded-full bg-brand" /><span className="relative h-2 w-2 rounded-full bg-brand" /></span>{drivers.length} online</span>}
              </div>
              {nearby.data && !nearby.data.open ? <NoTrikes text="Booking is closed outside operating hours." />
                : drivers.length ? (
                  <>
                    <TrikePicker drivers={drivers} selected={selected} onSelect={(c) => { setSelected(c); if (c) setSearchOpen(true) }} />
                    <p className="mt-2 t-caption text-ink-3">Tap one to request that driver, or just choose where to go and we'll send the nearest.</p>
                  </>
                )
                : <NoTrikes text={pickup ? 'No tricycles are online near you right now. Try again in a few minutes.' : 'Looking for tricycles once we know where you are…'} />}
            </section>

            <p className="flex items-start gap-2 t-caption text-ink-3">
              <IconShield size={16} className="shrink-0" />
              <span>Every driver here is verified by LazeePH. On every trip, SOS alerts the LazeePH safety monitor on duty.</span>
            </p>
            <PushPrompt push={push} what="driver messages and trip updates" />
          </div>
        ) : (
          <PlanTrip pickupAddr={pickupAddr} dest={dest} drivers={drivers} selected={selected} onSelect={setSelected}
            party={party} onParty={setParty} route={planRoute} fare={fare} busy={busy} err={err} onEditDest={() => setSearchOpen(true)} onRequest={request}
            stops={stops} onAddStop={() => setStopSearch(true)} onRemoveStop={(i) => setStops((s) => s.filter((_, j) => j !== i))}
            share={share} onShare={setShare} sabaySaving={sabaySaving} when={when} onWhen={setWhen} />
        )}
      </section>
      </div>

      {sos.incident || sos.pending || sos.failed ? <SosPanel sos={sos} onRetry={() => sos.trigger(geo.fix)} /> : null}
      <PlaceSearchModal open={pickupSearch} label="Set pickup point" onClose={() => setPickupSearch(false)} onPick={(p) => { setManualPickup({ lat: p.lat, lng: p.lng, name: p.name }); setPickupSearch(false) }}>
        <SearchShortcut icon={<IconCrosshair size={20} />} title="Use my current location" sub={geo.fix ? undefined : 'Location is off or not found yet'} disabled={!geo.fix} onClick={() => { setManualPickup(null); setPickupSearch(false) }} />
        <SearchShortcut icon={<IconPin size={20} />} title="Choose on the map" sub="Move the map and tap the exact spot" onClick={() => { setPickupSearch(false); setPickingPickup(true); setSheetMin(true) }} />
      </PlaceSearchModal>
      <PlaceSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} onPick={(p) => { setDest(p); setSearchOpen(false) }} />
      <PlaceSearchModal open={stopSearch} label="Add a stop" onClose={() => setStopSearch(false)} onPick={(p) => { setStops((s) => [...s, p]); setStopSearch(false) }} />
      {booking && <Chat bookingId={booking.id} scope="passenger" open={chatOpen} onClose={() => setChatOpen(false)} title={booking.driver?.name ?? 'Your driver'} />}
      <Toast message={toast?.text ?? null} action={toast?.action} onDone={useCallback(() => setToast(null), [])} />
    </div>
  )
}

/** Pickup → destination as one connected list (dots and a rule, no icons). */
function Stops({ from, to, onTo, via = [], onRemove }: { from: string; to: string; onTo?: () => void; via?: string[]; onRemove?: (i: number) => void }) {
  const row = 'flex min-h-[52px] items-center gap-4 px-4'
  const To = onTo ? 'button' : 'div'
  return (
    <div className="relative overflow-hidden rounded-[20px] bg-white shadow-card">
      <span className="absolute left-[21px] top-[26px] w-px bg-line-2" style={{ height: 52 * (via.length + 1) }} aria-hidden />
      <div className={row}>
        <span className="relative h-2.5 w-2.5 shrink-0 rounded-full bg-brand ring-4 ring-brand/15" aria-hidden />
        <div className="min-w-0"><p className="text-xs text-ink-3">Pickup</p><p className="truncate font-medium">{from}</p></div>
      </div>
      {via.map((v, i) => (
        <div key={i} className={`${row} border-t border-line`}>
          <span className="relative h-2.5 w-2.5 shrink-0 rounded-full bg-ink-3" aria-hidden />
          <div className="min-w-0 flex-1"><p className="text-xs text-ink-3">Stop {i + 1}</p><p className="truncate font-medium">{v}</p></div>
          {onRemove && <button className="py-2 text-sm font-semibold text-ink-3 hover:text-sos" onClick={() => onRemove(i)} aria-label={`Remove stop ${i + 1}`}>Remove</button>}
        </div>
      ))}
      <To onClick={onTo} className={`${row} w-full border-t border-line text-left ${onTo ? 'hover:bg-paper' : ''}`}>
        <span className="relative h-2.5 w-2.5 shrink-0 bg-ink" aria-hidden />
        <div className="min-w-0 flex-1"><p className="text-xs text-ink-3">Destination</p><p className="truncate font-medium">{to}</p></div>
        {onTo && <span className="text-sm font-semibold text-ink-3">Change</span>}
      </To>
    </div>
  )
}

/** No tricycle to show: the tricycle drawing and one line, instead of a bare grey box. */
function NoTrikes({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-[20px] bg-white p-3 shadow-card">
      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-[16px] bg-brand-50"><ArtTricycle size={40} /></span>
      <p className="t-body text-ink-2">{text}</p>
    </div>
  )
}

/** Horizontal list of nearby tricycles. With `nearest`, the first chip means "send to the nearest one". */
function TrikePicker({ drivers, selected, onSelect, nearest }: { drivers: Nearby[]; selected: string | null; onSelect: (c: string | null) => void; nearest?: boolean }) {
  // The chosen card is white and lifted, the rest sit back on a soft fill (like picking a ride class).
  const card = (on: boolean) => `relative w-[140px] shrink-0 rounded-[20px] p-3 text-left transition-[background-color,box-shadow,transform] active:scale-[0.98] ${on ? 'bg-white shadow-[0_10px_28px_-14px_rgba(60,25,5,0.5)] ring-2 ring-brand' : 'bg-ink/[0.05] hover:bg-ink/[0.08]'}`
  return (
    <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1" role="radiogroup" aria-label="Choose tricycle">
      {nearest && (
        <button role="radio" aria-checked={!selected} onClick={() => onSelect(null)} className={card(!selected)}>
          <span className="mb-2 grid h-10 w-10 place-items-center rounded-full hero-brand text-white"><IconCrosshair size={18} /></span>
          <p className="font-semibold">Nearest</p>
          <p className="text-sm text-ink-3">{drivers[0] ? `${drivers[0].eta_min} min away` : 'None online'}</p>
        </button>
      )}
      {drivers.slice(0, 8).map((d) => {
        const on = selected === d.driver_code
        return (
          <button key={d.driver_code} role="radio" aria-checked={on} onClick={() => onSelect(on && !nearest ? null : d.driver_code)} className={card(on)}>
            <span className="mb-2 flex items-center justify-between">
              <span className={`grid h-10 w-10 place-items-center rounded-full ${on ? 'hero-brand text-white' : 'bg-white text-brand-700'}`}><TrikeIcon size={22} /></span>
              <span className={`rounded-full px-2 py-0.5 t-caption font-semibold tnum ${on ? 'bg-brand-50 text-brand-700' : 'bg-white text-ink-2'}`}>{d.eta_min} min</span>
            </span>
            <p className="plate">{d.plate_no}</p>
            <p className="mt-1 truncate text-sm text-ink-3">{d.first_name} · {d.rating_count ? <span className="inline-flex items-center gap-1 text-ink-2"><IconStar filled size={14} className="-mt-px inline-block align-middle text-accent-700" />{d.rating_avg.toFixed(1)}</span> : 'New'}</p>
          </button>
        )
      })}
    </div>
  )
}

function Counter({ label, hint, value, onChange, min, max }: { label: string; hint: string; value: number; onChange: (n: number) => void; min: number; max: number }) {
  const btn = 'tap-44 relative grid h-9 w-9 place-items-center rounded-full border border-line-2 text-ink hover:border-ink-4 disabled:opacity-35'
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1"><p className="font-medium">{label}</p><p className="text-xs text-ink-3">{hint}</p></div>
      <button type="button" className={btn} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer ${label} passengers`}><IconMinus size={18} /></button>
      <span className="w-5 text-center font-semibold tnum" aria-live="polite">{value}</span>
      <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${label} passengers`}><IconPlus size={18} /></button>
    </div>
  )
}

function PlanTrip({ pickupAddr, dest, drivers, selected, onSelect, party, onParty, route, fare, busy, err, onEditDest, onRequest, stops, onAddStop, onRemoveStop, share, onShare, sabaySaving, when, onWhen }: {
  pickupAddr: string | null; dest: Place; drivers: Nearby[]; selected: string | null; onSelect: (c: string | null) => void
  party: Party; onParty: (p: Party) => void
  route: ReturnType<typeof useRoute>; fare: ReturnType<typeof fareFor> | null; busy: boolean; err: string | null; onEditDest: () => void; onRequest: () => void
  stops: Place[]; onAddStop: () => void; onRemoveStop: (i: number) => void
  share: boolean; onShare: (b: boolean) => void; sabaySaving: number | null; when: string | null; onWhen: (w: string | null) => void
}) {
  const { city } = useConfig()
  const rides = city.rides
  const chosen = drivers.find((d) => d.driver_code === selected)
  const max = city.fare.max_passengers ?? 4
  const pct = city.fare.discount_pct ?? 0
  const total = party.regular + party.discounted
  const later = when !== null
  // The booking window the server accepts: from min_lead_minutes ahead up to max_days ahead.
  const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  const minAt = new Date(Date.now() + ((rides?.schedule.min_lead_minutes ?? 20) + 1) * 60000)
  const maxAt = new Date(Date.now() + (rides?.schedule.max_days ?? 7) * 86400000)
  const seg = (on: boolean) => `flex-1 rounded-full py-2 text-sm font-semibold transition-colors ${on ? 'bg-brand-700 text-white' : 'text-ink-3 hover:text-ink'}`
  return (
    <div className="space-y-4">
      <div className="hero-brand flex min-h-[44px] items-center gap-2.5 rounded-[16px] px-4 text-white">
        <IconRoute size={20} /><span className="min-w-0 flex-1 truncate t-body font-semibold">To {dest.name}</span>
        {route && <span className="shrink-0 t-body font-semibold tnum">{mins(route.duration_s)}</span>}
      </div>
      <Stops from={pickupAddr ?? 'Your current location'} to={dest.name} onTo={onEditDest} via={stops.map((s) => s.name)} onRemove={onRemoveStop} />
      {rides && stops.length < rides.max_stops && (
        <button className="-mt-2 text-sm font-semibold text-brand-700" onClick={onAddStop}>+ Add a stop{city.fare.stop_fee ? ` (+${peso(city.fare.stop_fee)} each)` : ''}</button>
      )}
      {rides?.schedule.enabled && (
        <div>
          <p className="eyebrow mb-2">When</p>
          <div className="flex gap-1 rounded-full bg-ink/[0.06] p-1" role="radiogroup" aria-label="When">
            <button role="radio" aria-checked={!later} className={seg(!later)} onClick={() => onWhen(null)}>Now</button>
            <button role="radio" aria-checked={later} className={seg(later)} onClick={() => onWhen(when ?? local(minAt))}>Book for later</button>
          </div>
          {later && (
            <>
              <label htmlFor="ride-when" className="sr-only">Pickup time</label>
              <input id="ride-when" type="datetime-local" className="field mt-2" value={when ?? ''} min={local(minAt)} max={local(maxAt)} onChange={(e) => onWhen(e.target.value || null)} />
              <p className="mt-1 text-xs text-ink-3">We look for a tricycle a few minutes before this time and tell you who is coming.</p>
            </>
          )}
        </div>
      )}
      {rides?.pool && (
        <label className="flex cursor-pointer items-start gap-3 rounded-[20px] bg-white px-4 py-3 shadow-card">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-[rgb(var(--brand))]" checked={share} onChange={(e) => onShare(e.target.checked)} />
          <span className="min-w-0">
            <span className="block font-medium">Sabay: OK to share the tricycle</span>
            <span className="block text-xs text-ink-3">The driver may pick up one more passenger going your way. If that happens you pay less{sabaySaving ? ` (about ${peso(sabaySaving)} off)` : city.fare.pool_discount_pct ? ` (${city.fare.pool_discount_pct}% off)` : ''}.</span>
          </span>
        </label>
      )}
      <div>
        <p className="eyebrow mb-2">Passengers</p>
        <div className="divide-y divide-line rounded-[20px] bg-white shadow-card">
          <Counter label="Regular" hint={fare ? `${peso(fare.perHead)} each` : 'Regular fare'} value={party.regular} min={total > 1 ? 0 : party.regular} max={max - party.discounted}
            onChange={(n) => onParty({ ...party, regular: n })} />
          <Counter label="Student / Senior / PWD" hint={`${pct ? `${pct}% off${fare ? `, ${peso(fare.discountedHead)} each` : ''}` : 'Discounted fare'} · show a valid ID`} value={party.discounted}
            min={total > 1 ? 0 : party.discounted} max={max - party.regular} onChange={(n) => onParty({ ...party, discounted: n })} />
        </div>
      </div>
      {!later && (
        <div>
          <p className="eyebrow mb-2">Tricycle</p>
          <TrikePicker drivers={drivers} selected={selected} onSelect={onSelect} nearest />
        </div>
      )}
      <div className="flex items-center justify-between gap-3 rounded-[20px] bg-ink/[0.04] px-4 py-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-full bg-white px-2.5 py-1 t-caption font-semibold text-ink ring-1 ring-inset ring-line-2">Cash</span>
          <span className="truncate t-caption text-ink-3 tnum">{route ? `${km(route.distance_m)} · ${mins(route.duration_s)}${route.approximate ? ' (approx.)' : ''}` : 'Calculating route…'}</span>
        </span>
        {fare != null && <span className="shrink-0 text-[22px] font-semibold leading-none tnum">{peso(fare.total)} <span className="t-caption font-normal text-ink-3">est.</span></span>}
      </div>
      {fare != null && <p className="-mt-2 text-xs text-ink-3">Total for {partyLabel(party)}{stops.length ? `, ${stops.length} stop${stops.length > 1 ? 's' : ''}` : ''}. {city.fare.note}</p>}
      {err && <Banner tone="error">{err}</Banner>}
      <button className="btn-brand w-full text-base" disabled={busy || (!later && !drivers.length) || (later && !when)} onClick={onRequest}>
        {busy ? <Spinner /> : later ? `Book for ${when ? dateTime(new Date(when).toISOString()) : 'later'}` : !drivers.length ? 'No tricycles online' : chosen ? `Request ${chosen.plate_no}` : 'Request a tricycle'}
      </button>
    </div>
  )
}

/** Headline and the big countdown/ETA figure for an active trip (full sheet and collapsed bar). */
function useTripSummary(b: Booking, etaRoute: ReturnType<typeof useRoute>) {
  const now = useNow(1000)
  const d = b.driver
  const left = b.expires_at ? Math.max(0, Math.round((new Date(b.expires_at).getTime() - now) / 1000)) : 0
  const eta = etaRoute ? mins(etaRoute.duration_s) : d?.location ? mins((haversine(d.location, b.pickup) * 1.3) / 5.5) : null
  const headline = b.status === 'pending' ? (b.pickup_fee && b.pickup_fee.agreed == null ? 'Your driver asks for a pickup fee' : `Waiting for ${d?.name?.split(' ')[0] ?? 'the driver'} to accept`)
    : b.status === 'arrived' ? 'Your tricycle is here' : b.status === 'in_progress' ? 'On the way to your destination' : 'Your tricycle is coming'
  const big = b.status === 'pending' ? `${left}s` : ['accepted', 'driver_arriving'].includes(b.status) ? eta : b.status === 'in_progress' ? mins(b.duration_s) : null
  return { left, headline, big }
}

/** Collapsed sheet: one line of status so the map stays visible. Tap to expand. */
function MiniSheet({ booking, etaRoute, title, sub, onOpen }: { booking: Booking | null; etaRoute: ReturnType<typeof useRoute>; title: string; sub: string; onOpen: () => void }) {
  return booking ? <MiniTrip booking={booking} etaRoute={etaRoute} onOpen={onOpen} /> : (
    <button className="flex w-full items-center justify-between gap-3 pb-1 text-left" onClick={onOpen}>
      <span className="min-w-0"><span className="block truncate text-lg font-semibold">{title}</span>{sub && <span className="block truncate text-sm text-ink-3">{sub}</span>}</span>
    </button>
  )
}

function MiniTrip({ booking: b, etaRoute, onOpen }: { booking: Booking; etaRoute: ReturnType<typeof useRoute>; onOpen: () => void }) {
  const { headline, big } = useTripSummary(b, etaRoute)
  return (
    <button className="flex w-full items-center justify-between gap-3 pb-1 text-left" onClick={onOpen}>
      <span className="min-w-0">
        <span className="eyebrow block text-brand-700">{BOOKING_LABEL[b.status]}</span>
        <span className="block truncate font-semibold">{headline}</span>
      </span>
      {big && <span className="shrink-0 text-2xl font-semibold tnum">{big}</span>}
    </button>
  )
}

function ActiveTrip({ booking: b, etaRoute, unread, chatOpen, onChat, onCancel, onAnswerFee, sosSlot }: { booking: Booking; etaRoute: ReturnType<typeof useRoute>; unread: number; chatOpen: boolean; onChat: () => void; onCancel: (r: string) => void; onAnswerFee: (agree: boolean) => void; sosSlot: React.ReactNode }) {
  const [cancelOpen, setCancelOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareNote, setShareNote] = useState<string | null>(null)
  const d = b.driver
  const { left, headline, big } = useTripSummary(b, etaRoute)
  const shared = b.shared_with?.length ?? 0
  const steps = ['pending', 'accepted', 'driver_arriving', 'arrived', 'in_progress']
  const idx = steps.indexOf(b.status)
  return (
    <div className="space-y-4">
      <div className="hero-brand flex items-center justify-between gap-4 rounded-[20px] px-4 py-3 text-white">
        <div className="min-w-0">
          <p className="t-caption font-semibold text-white/80">{BOOKING_LABEL[b.status]}</p>
          <h2 className="t-headline leading-snug">{headline}</h2>
        </div>
        {big && <p className="shrink-0 text-[28px] font-semibold leading-none tnum" aria-label={b.status === 'pending' ? `${left} seconds left` : `About ${big}`}>{big}</p>}
      </div>
      {b.status === 'pending' && !(b.pickup_fee && b.pickup_fee.agreed == null) && <Radar />}
      <ol className="flex gap-1" aria-label="Trip progress">{steps.map((s, i) => <li key={s} className={`h-1 flex-1 rounded-full ${i <= idx ? 'bg-brand' : 'bg-line'}`}><span className="sr-only">{BOOKING_LABEL[s]}{i <= idx ? ' done' : ''}</span></li>)}</ol>
      {d?.location?.stale && b.status !== 'pending' && <Banner tone="warn">Driver location is not updating (last seen {new Date(d.location.at).toLocaleTimeString()}). They may be out of signal.</Banner>}

      {d && (
        <>
          {/* The plate first: it is what the passenger looks for on the street */}
          <div className="flex items-center gap-3 rounded-[20px] bg-white p-4 shadow-card">
            <div className="min-w-0 flex-1">
              <p className="t-caption text-ink-3">Plate number</p>
              <p className="truncate font-mono text-[26px] font-semibold leading-tight tracking-wide">{d.plate_no}</p>
              <p className="truncate t-caption text-ink-3">{[d.vehicle, d.body_no ? `Body #${d.body_no}` : null].filter(Boolean).join(' · ') || 'Tricycle'}</p>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 t-caption font-semibold text-ink-2 tnum">
                {b.fare_estimate != null && <span>{peso(b.fare_to_pay ?? b.fare_estimate)}</span>}
                {big && b.status !== 'pending' && <span className="inline-flex items-center gap-1"><IconClock size={14} />{big}</span>}
                <span className="inline-flex items-center gap-1"><IconUsers size={14} />{b.passengers ? b.passengers.regular + b.passengers.discounted : 1}</span>
              </p>
            </div>
            <ArtTricycle size={88} className="shrink-0" />
          </div>
          <div className="flex items-center gap-3 rounded-[20px] bg-ink/[0.04] p-3">
            <Avatar name={d.name} src={d.photo_url} size={48} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{d.name}</p>
              <p className="t-caption text-ink-3">{d.rating_count ? <span className="inline-flex items-center gap-1"><IconStar filled size={13} className="-mt-px inline-block align-middle text-accent-700" />{d.rating_avg.toFixed(1)}</span> : 'New driver'} · {d.trips_count} trip{d.trips_count === 1 ? '' : 's'}</p>
            </div>
            {b.status !== 'pending' && (
              <>
                <a href={d.phone ? `tel:${d.phone}` : undefined} aria-label="Call the driver" aria-disabled={!d.phone}
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 active:scale-95 ${d.phone ? '' : 'pointer-events-none opacity-40'}`}><IconPhone size={20} /></a>
                <button type="button" onClick={onChat} aria-label={chatOpen ? 'Hide chat' : 'Message the driver'} aria-pressed={chatOpen}
                  className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95 ${chatOpen ? 'bg-brand text-white' : 'bg-white text-ink ring-1 ring-inset ring-line-2'}`}>
                  <IconChat size={20} />
                  {unread > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-[20px] place-items-center rounded-full bg-brand-700 px-1 t-caption font-semibold text-white tnum">{unread}</span>}
                </button>
              </>
            )}
          </div>
        </>
      )}

      {b.status === 'pending' && b.pickup_fee && b.pickup_fee.agreed == null && (
        <div className="space-y-3 rounded-2xl border-2 border-brand bg-brand-50 p-4" role="alert">
          <p className="font-semibold text-ink">{d?.name?.split(' ')[0] ?? 'Your driver'} asks for a pickup fee</p>
          <p className="text-sm text-ink-2">The driver is {b.pickup_fee.driver_away_m != null ? `${(b.pickup_fee.driver_away_m / 1000).toFixed(1)} km` : 'far'} away and asks <span className="font-semibold tnum">{peso(b.pickup_fee.asked)}</span> extra to come get you.
            {b.fare_to_pay != null && <> New total: <span className="font-semibold tnum">{peso(b.fare_to_pay + b.pickup_fee.asked)}</span>.</>}</p>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-ghost" onClick={() => onAnswerFee(false)}>Decline</button>
            <button className="btn-primary" onClick={() => onAnswerFee(true)}>Agree, {peso(b.pickup_fee.asked)}</button>
          </div>
          <p className="text-xs text-ink-3">If you decline, the ride closes. It does not count against you.</p>
        </div>
      )}
      {b.pickup_fee?.agreed != null && b.status !== 'pending' && <p className="text-sm text-ink-3">Includes a {peso(b.pickup_fee.agreed)} pickup fee you agreed to.</p>}
      {b.sabay && <Banner>Sabay: your tricycle is shared with another passenger going your way{b.sabay_discount ? `, so you save ${peso(b.sabay_discount)}` : ''}.</Banner>}
      <Stops from={b.pickup.address ?? 'Pickup'} to={b.destination.address ?? 'Destination'} via={(b.stops ?? []).map((s, i) => s.address || `Stop ${i + 1}`)} />
      <p className="flex items-baseline justify-between text-sm text-ink-3">
        <span>{partyLabel(b.passengers)}</span>
        {b.fare_estimate != null && <span>
          {b.sabay_discount ? <span className="mr-1.5 line-through tnum">{peso(b.fare_estimate)}</span> : null}
          <span className="text-base font-semibold text-ink tnum">{peso(b.fare_to_pay ?? b.fare_estimate)}</span> est.</span>}
      </p>
      {d && <a href={`${import.meta.env.VITE_BASENAME ?? '/klik'}${d.verify_path}`} target={import.meta.env.VITE_BASENAME === '' ? undefined : '_blank'} rel="noreferrer" className="block text-sm text-ink-3">Verified driver <span className="font-mono">{d.driver_code}</span> · <span className="link">Verify</span></a>}

      {b.status !== 'pending' && (
        <button className="flex w-full items-center gap-3 rounded-[20px] bg-white px-4 py-3 text-left shadow-card active:bg-paper" onClick={() => setShareOpen(true)}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-brand-50 text-brand-700"><IconUsers size={20} /></span>
          <span className="min-w-0 flex-1"><span className="block font-semibold">{shared ? `Shared with ${shared} contact${shared === 1 ? '' : 's'}` : 'Share this ride'}</span>
            <span className="block truncate text-sm text-ink-3">{shareNote ?? 'Let family or friends follow your tricycle live'}</span></span>
        </button>
      )}
      {b.status !== 'pending' && sosSlot}
      <div className="flex items-center justify-between text-xs text-ink-3">
        <span>Ref {b.reference}</span>
        {b.status !== 'in_progress' && <button className="inline-flex items-center gap-1.5 py-2 text-sm font-semibold text-ink-3 hover:text-sos" onClick={() => setCancelOpen(true)}><IconX size={15} />Cancel booking</button>}
      </div>

      <Modal open={shareOpen} onClose={() => setShareOpen(false)} title="Share this ride">
        {shareOpen && <ShareTripPanel bookingId={b.id} sharedWith={b.shared_with ?? []} onDone={(m) => { setShareNote(m); setShareOpen(false) }} />}
      </Modal>
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel this booking?">
        {b.cancel_strike
          ? <p className="mb-3 rounded-xl bg-orange-50 px-3 py-2 text-sm text-orange-900">Your driver is already on the way, so cancelling now counts as a strike. Too many strikes in a week pause booking for a while.</p>
          : <p className="mb-3 text-sm text-ink-3">Please tell us why. Frequent cancellations are reviewed.</p>}
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {['Driver is taking too long', 'Changed my plans', 'Booked by mistake', 'Found another ride', 'Safety concern'].map((r) => (
            <button key={r} className="block w-full px-4 py-4 text-left font-medium hover:bg-paper" onClick={() => { setCancelOpen(false); onCancel(r) }}>{r}</button>
          ))}
        </div>
      </Modal>
    </div>
  )
}

/** Looking for the driver to accept: a slow pulse around the tricycle, so the wait reads as "searching". */
function Radar() {
  return (
    <div className="relative mx-auto grid h-28 w-28 place-items-center" aria-hidden>
      <span className="sos-ping absolute inset-0 rounded-full bg-brand/20" />
      <span className="absolute inset-3 rounded-full bg-brand/10" />
      <span className="relative grid h-14 w-14 place-items-center rounded-full hero-brand text-white"><TrikeIcon size={28} /></span>
    </div>
  )
}

function RateTrip({ booking: b, onDone }: { booking: Booking; onDone: (rated: boolean) => void }) {
  const [stars, setStars] = useState(0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const submit = async () => {
    setBusy(true); setErr(null)
    try { await api(`/bookings/${b.id}/rating`, { scope: 'passenger', body: { stars, comment: comment || undefined } }); onDone(true) }
    catch (e: any) { setErr(e.message); if (e.code === 'already_rated') onDone(true) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-4 pb-1 text-center">
      <p className="eyebrow">Trip completed</p>
      <div>
        <h2 className="t-headline">How was your trip with {b.driver?.name?.split(' ')[0]}?</h2>
        <p className="mt-0.5 text-sm text-ink-3"><span className="font-mono">{b.driver?.plate_no}</span> · {km(b.distance_m)}</p>
      </div>
      <StarInput value={stars} onChange={setStars} />
      <label htmlFor="rate-comment" className="sr-only">Comment</label>
      <textarea id="rate-comment" className="field min-h-[80px] py-3" maxLength={500} placeholder="Add a comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
      {err && <Banner tone="error">{err}</Banner>}
      <button className="btn-brand w-full" disabled={!stars || busy} onClick={submit}>{busy ? <Spinner /> : 'Submit rating'}</button>
      <button className="w-full py-1 text-sm font-semibold text-ink-3 hover:text-ink" onClick={() => onDone(false)}>Skip</button>
    </div>
  )
}

