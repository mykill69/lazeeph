import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { AdCarousel } from '../../components/Ads'
import { StoreCardsSkeleton } from '../../components/Skeleton'
import { Modal } from '../../components/ui'
import { IconCalendar, IconChat, IconChevronRight, IconCopy, IconHistory, IconHome, IconPhone, IconPin, IconSearch, IconShield, IconStar, IconTag, IconUser } from '../../components/icons'
import { ArtDeals, ArtFood, ArtMore, ArtSupport, ArtWallet, ArtGrocery, ArtHotline, ArtIlista, ArtParcel, ArtPharmacy, ArtShopping, ArtTricycle, StoreArt } from '../../components/illustrations'
import { api } from '../../lib/api'
import { reverseGeocode } from '../../lib/geo'
import { useConfig } from '../../lib/config'
import { useGeolocation, usePoll } from '../../lib/hooks'
import { Avatar } from '../../components/Avatar'
import { BOOKING_LABEL, km, peso } from '../../lib/format'
import { FOOD_OPEN, orderHeadline, type FoodOrder, type MerchantCard } from '../../lib/food'
import type { Me } from './Account'
import type { Booking } from './PassengerApp'
import { FollowTrip, SharedTripsCard } from './TrustedContacts'

/** Local greeting. Kabankalan and most of Negros Occidental speak Hiligaynon; other cities get English. */
export function greeting(province: string | null) {
  const h = new Date().getHours()
  const ilonggo = /negros occidental|iloilo|capiz|guimaras|antique|aklan/i.test(province ?? '')
  if (ilonggo) return h < 12 ? 'Maayong aga' : h < 18 ? 'Maayong hapon' : 'Maayong gab-i'
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

/** The passenger app's front door: every service, what's in progress, and what's nearby. */
/** Kaon (store food delivery) is paused while LazeePH focuses on Sakay, Pabakal and Padala. Set to false to bring it back. */
const KAON_SOON = true

export default function Home({ me }: { me: Me }) {
  const { city, platform } = useConfig()
  const shops = KAON_SOON ? [] : city.store_types ?? ['food'] // grocery and pharmacy are paused until switched on
  const nav = useNavigate()
  const geo = useGeolocation()
  const [hotlines, setHotlines] = useState(false)
  const [more, setMore] = useState(false)
  const [support, setSupport] = useState(false)
  // A ride a trusted contact shared with you, opened full screen. ?follow=<id> opens it straight from a notification.
  const [follow, setFollow] = useState<number | null>(() => Number(new URLSearchParams(window.location.search).get('follow')) || null)
  const ride = usePoll<{ booking: Booking | null; upcoming?: Booking[] }>('/passenger/bookings/active', 8000, 'passenger')
  const food = usePoll<{ orders: FoodOrder[] }>('/passenger/food/orders/active', 8000, 'passenger')
  const pos = geo.fix ? `lat=${geo.fix.lat.toFixed(3)}&lng=${geo.fix.lng.toFixed(3)}` : ''
  const stores = usePoll<{ merchants: MerchantCard[] }>(KAON_SOON ? null : `/passenger/food/merchants?${pos}`, 120000, 'passenger')
  const booking = ride.data?.booking ?? null
  const upcoming = ride.data?.upcoming ?? []
  const orders = (food.data?.orders ?? []).filter((o) => FOOD_OPEN.includes(o.status))
  const open = (stores.data?.merchants ?? []).filter((m) => m.is_open)
  const deliverable = open.filter((m) => m.deliverable !== false)
  // Stores that can deliver here; if none can, still show what's on Kaon (labelled) rather than nothing.
  const near = (deliverable.length ? deliverable : open).slice(0, 8)
  const [vouchers, setVouchers] = useState<{ vouchers: unknown[] } | null>(null)
  useEffect(() => { api<{ vouchers: unknown[] }>('/passenger/food/vouchers', { scope: 'passenger' }).then(setVouchers).catch(() => {}) }, [])
  const [addr, setAddr] = useState<string | null>(null)
  const gk = geo.fix ? `${geo.fix.lat.toFixed(3)},${geo.fix.lng.toFixed(3)}` : ''
  useEffect(() => { if (geo.fix) reverseGeocode(geo.fix).then(setAddr) }, [gk]) // eslint-disable-line react-hooks/exhaustive-deps

  const deals = vouchers?.vouchers.length ?? 0
  const where = geo.fix ? addr ?? 'Your current location' : 'Finding your location…'

  return (
    <div className="screen-in flex h-full flex-col bg-paper">
      <main className="min-h-0 flex-1 overflow-y-auto pb-4">
        {/* Where you are and what you can use, then search */}
        <header className="bg-brand px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))] text-white">
          <div className="flex items-center gap-2">
            <button onClick={() => nav('/ride/book')} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl py-1 text-left">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15"><IconPin size={18} /></span>
              <span className="min-w-0"><span className="t-caption block text-white">{greeting(city.province)}, {me.name?.split(' ')[0]}</span><span className="t-body flex items-center gap-1 font-semibold"><span className="truncate">{where}</span><IconChevronRight size={16} className="shrink-0 rotate-90" /></span></span>
            </button>
            <button onClick={() => nav('/ride/account?deals=1')} className="flex h-11 shrink-0 items-center gap-1 rounded-full bg-accent px-4 t-caption font-semibold text-cocoa" aria-label={`${deals} vouchers`}>
              <IconTag size={15} /><span className="tnum">{deals}</span>
            </button>
            <button onClick={() => nav('/ride/account')} className="tap-44 relative shrink-0 rounded-full" aria-label="Account"><Avatar name={me.name} version={me.avatar} scope="passenger" className="h-9 w-9 bg-white t-caption text-brand" /></button>
          </div>
          <button onClick={() => nav(KAON_SOON ? '/ride/book' : '/ride/food?search=1')} className="mt-4 flex h-12 w-full items-center gap-2 rounded-2xl bg-white px-4 text-left text-ink-3">
            <IconSearch size={20} className="text-brand" /><span className="t-body truncate">{KAON_SOON ? 'Where to? Book a Sakay' : shops.includes('pharmacy') ? 'Search food, stores, medicine' : 'Search food and stores'}</span>
          </button>
        </header>

        {/* Services */}
        <nav className={`relative -mt-4 grid ${shops.length <= 1 ? 'grid-cols-3' : 'grid-cols-4'} gap-y-4 rounded-t-3xl bg-white px-2 pb-5 pt-6`} aria-label="Services">
          <Service label="Sakay" onClick={() => nav('/ride/book')}><ArtTricycle /></Service>
          <Service label="Pabakal" onClick={() => nav('/ride/food/pabakal')}><ArtShopping /></Service>
          <Service label="Padala" onClick={() => nav('/ride/food/padala')}><ArtParcel /></Service>
          {KAON_SOON
            ? <Service label="Kaon" soon><ArtFood /></Service>
            : <Service label="Kaon" onClick={() => nav('/ride/food')}><ArtFood /></Service>}
          {shops.includes('grocery') && <Service label="Grocery" onClick={() => nav('/ride/food?type=grocery')}><ArtGrocery /></Service>}
          {shops.includes('pharmacy') && <Service label="Botika" onClick={() => nav('/ride/food?type=pharmacy')}><ArtPharmacy /></Service>}
          <Service label="iLista" onClick={() => nav('/ride/ilista')}><ArtIlista /></Service>
          {/* Less-used services (Deals, Hotlines) live in "More" so the grid stays calm. */}
          <Service label="More" onClick={() => setMore(true)}><ArtMore /></Service>
        </nav>
        {/* Shortcut cards under the grid: the wallet (teased only: customers pay cash today, so it cannot be tapped)
            and "Book for later" when scheduled rides are on. */}
        <div className={`grid gap-3 bg-white px-4 pb-4 ${city.rides?.schedule.enabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <div aria-label="Wallet, coming soon" className="relative flex min-h-[72px] flex-col justify-between rounded-2xl border border-line bg-white px-3.5 py-3">
            <span className="flex items-center justify-between gap-2">
              <span className="t-caption text-ink-3">Wallet</span>
              <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wide text-cocoa">Soon</span>
            </span>
            <span className="flex items-center justify-between gap-2">
              <span className="text-[17px] font-bold tnum text-ink-3">₱0.00</span>
              <span className="opacity-60 grayscale [&>svg]:h-7 [&>svg]:w-7"><ArtWallet /></span>
            </span>
          </div>
          {city.rides?.schedule.enabled && (
            <button onClick={() => nav('/ride/book?later=1')} className="flex min-h-[72px] flex-col justify-between rounded-2xl border border-line bg-white px-3.5 py-3 text-left active:scale-[0.98]">
              <span className="t-caption text-ink-3">Schedule</span>
              <span className="flex w-full items-center justify-between gap-2">
                <span className="truncate text-[15px] font-bold">Book for later</span>
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><IconCalendar size={17} /></span>
              </span>
            </button>
          )}
        </div>

        {/* Not verified yet: one tap to the Verify card in Account */}
        {!me.email_verified && (
          <button onClick={() => nav('/ride/account?verify=1')} className="mx-4 mt-2 flex w-[calc(100%-2rem)] items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-800"><IconShield size={18} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-amber-900">Verify your account</span>
              <span className="block text-xs text-amber-800">{me.email ? `Confirm ${me.email} with the link we sent` : 'Add your email and confirm it, in a minute'}</span>
            </span>
            <IconChevronRight size={18} className="shrink-0 text-amber-700" />
          </button>
        )}

        {/* Someone shared their ride with you */}
        <SharedTripsCard onOpen={setFollow} />

        {/* In progress */}
        {(booking || orders.length > 0 || upcoming.length > 0) && (
          <section className="mt-2 bg-white px-4 py-4" aria-label="In progress">
            <h2 className="t-headline mb-2">In progress</h2>
            <div className="divide-y divide-line">
              {booking && (
                <LiveRow onClick={() => nav('/ride/book')} art={<ArtTricycle size={30} />} live
                  title={booking.status === 'pending' && booking.pickup_fee && booking.pickup_fee.agreed == null ? `Driver asks ${peso(booking.pickup_fee.asked)} pickup fee. Tap to answer` : BOOKING_LABEL[booking.status] ?? 'Your ride'} sub={`To ${booking.destination.address ?? 'your destination'}${booking.driver ? ` · ${booking.driver.plate_no}` : ''}`} />
              )}
              {upcoming.map((u) => (
                <LiveRow key={u.id} onClick={() => nav('/ride/book')} art={<ArtTricycle size={30} />}
                  title={`Booked · ${new Date(u.scheduled_at!).toLocaleString('en-PH', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`}
                  sub={`To ${u.destination.address ?? 'your destination'} · driver assigned 10 min before`} />
              ))}
              {orders.map((o) => (
                <LiveRow key={o.id} onClick={() => nav(`/ride/food/orders/${o.id}`)} live
                  art={o.type === 'padala' ? <ArtParcel size={30} /> : o.type === 'pabakal' ? <ArtShopping size={30} /> : <ArtFood size={30} />}
                  title={orderHeadline(o).title} sub={`${o.merchant.name} · ${peso(o.total)}`} />
              ))}
            </div>
          </section>
        )}

        <AdCarousel placement="home" className="mt-2 bg-white px-5 py-4" />

        {!KAON_SOON && !stores.data && !stores.error && (
          <section className="skel-stage mt-2 py-4">
            <div className="mb-3 flex items-baseline justify-between px-4"><h2 className="t-headline">Order from nearby</h2></div>
            <StoreCardsSkeleton />
          </section>
        )}
        {near.length > 0 && (
          <section className="mt-2 bg-white py-4">
            <div className="mb-3 flex items-baseline justify-between px-4">
              <h2 className="t-headline">{deliverable.length ? 'Order from nearby' : 'Stores on Kaon'}</h2>
              <button className="text-sm font-semibold text-brand-700" onClick={() => nav('/ride/food')}>See all</button>
            </div>
            <div className="flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {near.map((m) => (
                <button key={m.id} onClick={() => nav(`/ride/food/m/${m.id}`)} className="flex w-[150px] shrink-0 flex-col items-start justify-start text-left">
                  <StoreCover m={m} className="aspect-square w-full rounded-xl" />
                  <p className="mt-2 line-clamp-2 text-[14px] font-semibold leading-snug">{m.name}</p>
                  <p className="mt-0.5 flex items-center gap-1 truncate t-caption text-ink-3">
                    {m.rating_count > 0 && <><IconStar size={12} filled className="text-amber-500" />{m.rating_avg.toFixed(1)} · </>}
                    {m.deliverable === false ? <span className="font-medium text-amber-700">Too far</span> : <>{m.eta_min ? `${m.eta_min} min` : m.category}{m.distance_m != null && ` · ${km(m.distance_m)}`}</>}
                  </p>
                  {m.deal && <p className="mt-1 inline-flex max-w-full items-center gap-1 truncate rounded bg-orange-50 px-1.5 py-0.5 t-caption font-semibold text-orange-800"><IconTag size={11} />{m.deal}</p>}
                </button>
              ))}
            </div>
          </section>
        )}

        <p className="mx-4 mt-4 flex items-start gap-2 t-caption leading-snug text-ink-3">
          <IconShield size={16} className="shrink-0" />
          <span>Every driver and rider is checked and approved by LazeePH. SOS on every ride alerts the LazeePH safety monitor on duty.</span>
        </p>
      </main>
      <BottomNav badge={orders.length + (booking ? 1 : 0)} />

      <Modal open={more} onClose={() => setMore(false)} title="More services">
        <ul className="divide-y divide-line overflow-hidden rounded-[20px] bg-white shadow-card">
          <li>
            <button className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper" onClick={() => { setMore(false); nav('/ride/account?deals=1') }}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50 [&>svg]:h-8 [&>svg]:w-8"><ArtDeals /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">Deals</span><span className="block truncate text-sm text-ink-3">Vouchers and promos you can use</span></span>
              <IconChevronRight size={18} className="text-ink-4" />
            </button>
          </li>
          <li>
            <button className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper" onClick={() => { setMore(false); setHotlines(true) }}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50 [&>svg]:h-8 [&>svg]:w-8"><ArtHotline /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">Emergency hotlines</span><span className="block truncate text-sm text-ink-3">{city.emergency_contacts.map((c: { label: string }) => c.label).join(' · ') || 'Emergency numbers'}</span></span>
              <IconChevronRight size={18} className="text-ink-4" />
            </button>
          </li>
          <li>
            <button className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper" onClick={() => { setMore(false); setSupport(true) }}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50 [&>svg]:h-8 [&>svg]:w-8"><ArtSupport /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">Support LazeePH</span><span className="block truncate text-sm text-ink-3">Help keep the app running</span></span>
              <IconChevronRight size={18} className="text-ink-4" />
            </button>
          </li>
        </ul>
      </Modal>
      <Modal open={hotlines} onClose={() => setHotlines(false)} title="Emergency hotlines">
        <div className="-mx-5 divide-y divide-line border-y border-line">
          {city.emergency_contacts.map((c: { label: string; number: string }) => (
            <a key={c.number} href={`tel:${c.number}`} className="row-btn"><span className="icon-tile bg-red-50 text-sos"><IconPhone size={18} /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{c.label}</span><span className="block text-sm text-ink-3 tnum">{c.number}</span></span>
              <span className="grid h-10 shrink-0 place-items-center rounded-full bg-sos px-4 text-sm font-semibold text-white">Call</span></a>
          ))}
        </div>
      </Modal>
      <Modal open={support} onClose={() => setSupport(false)} title="Support LazeePH">
        <SupportSheet accounts={platform.support ?? []} />
      </Modal>
      {follow && <FollowTrip bookingId={follow} onClose={() => setFollow(null)} />}
    </div>
  )
}

/** Voluntary donations straight to LazeePH's own account (outside the app). No accounts set yet: "coming soon". */
function SupportSheet({ accounts }: { accounts: { kind: string; name: string | null; number: string }[] }) {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async (n: string) => {
    try { await navigator.clipboard.writeText(n); setCopied(n); setTimeout(() => setCopied(null), 2000) } catch { /* the number is on screen to type */ }
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-[20px] bg-brand-50 p-4">
        <span className="grid h-14 w-14 shrink-0 place-items-center [&>svg]:h-14 [&>svg]:w-14"><ArtSupport /></span>
        <p className="text-sm text-ink-2">LazeePH is free to download, and tricycle booking is free. If the app helps you, a small gift helps pay for the servers, maps and upkeep.</p>
      </div>
      {accounts.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-[20px] bg-white shadow-card">
          {accounts.map((a) => (
            <li key={a.kind + a.number} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1"><span className="block font-semibold">{a.kind}</span>
                <span className="block text-sm text-ink-3 tnum">{a.number}{a.name && ` · ${a.name}`}</span></span>
              <button className="grid h-10 shrink-0 place-items-center rounded-full bg-brand px-4 text-sm font-semibold text-white" onClick={() => copy(a.number)}>
                {copied === a.number ? 'Copied' : <span className="flex items-center gap-1.5"><IconCopy size={16} />Copy</span>}</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-[20px] bg-white p-4 text-center shadow-card"><span className="block font-semibold">Coming soon</span>
          <span className="block text-sm text-ink-3">Where to send your support will show here.</span></p>
      )}
      <p className="text-xs text-ink-3">Giving is voluntary and does not change your rides, orders or prices. LazeePH never asks for money by text, call or chat, and riders never collect it.</p>
    </div>
  )
}

/** soon: shown but not usable yet (a "Soon" tag, greyed out, cannot be tapped). */
function Service({ label, children, onClick, soon = false }: { label: string; children: ReactNode; onClick?: () => void; soon?: boolean }) {
  return (
    <button onClick={soon ? undefined : onClick} disabled={soon} aria-label={soon ? `${label}, coming soon` : undefined}
      className="group flex flex-col items-center gap-2 rounded-xl py-1 outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:cursor-default">
      <span className="relative">
        <span className={`grid h-[58px] w-[58px] place-items-center rounded-full bg-brand-50 transition-transform [&>svg]:h-[44px] [&>svg]:w-[44px] ${soon ? 'opacity-50 grayscale' : 'group-active:scale-95'}`}>{children}</span>
        {soon && <span className="absolute -right-3 -top-1.5 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wide text-cocoa ring-2 ring-white">Soon</span>}
      </span>
      <span className={`t-caption font-medium leading-none ${soon ? 'text-ink-3' : 'text-ink'}`}>{label}</span>
    </button>
  )
}

function LiveRow({ art, title, sub, onClick, live }: { art: ReactNode; title: string; sub: string; onClick: () => void; live?: boolean }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 py-3 text-left first:pt-1 last:pb-0">
      <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50">
        {art}
        {live && <span className="absolute right-0 top-0 flex h-2.5 w-2.5" aria-hidden><span className="sos-ping absolute inset-0 rounded-full bg-brand" /><span className="relative h-2.5 w-2.5 rounded-full border-2 border-white bg-brand" /></span>}
      </span>
      <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{title}</span><span className="block truncate t-caption text-ink-3">{sub}</span></span>
      <IconChevronRight size={18} className="text-ink-4" />
    </button>
  )
}

/** A store's photo, or a soft tint of its colour with art for its kind of store (food, grocery, pharmacy). */
export function StoreCover({ m, className = '', big = false }: { m: Pick<MerchantCard, 'name' | 'cover_url' | 'brand_color' | 'is_open'> & { store_type?: string }; className?: string; big?: boolean }) {
  return (
    <div className={`relative overflow-hidden bg-paper ${className}`}>
      {m.cover_url ? <img src={m.cover_url} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
        : <>
          <span className="absolute inset-0" style={{ background: m.brand_color, opacity: 0.13 }} aria-hidden />
          <span className="absolute inset-0 grid place-items-center"><StoreArt type={m.store_type} size={big ? 84 : 56} /></span>
        </>}
      {!m.is_open && <span className="absolute inset-0 grid place-items-center bg-ink/55 text-sm font-semibold text-white">Closed now</span>}
    </div>
  )
}

/** Unread Inbox items, for the tab badge. Polled slowly (and paused while the app is hidden). */
function useInboxUnread(skip: boolean) {
  return usePoll<{ unread: number }>(skip ? null : '/passenger/inbox/unread', 60000, 'passenger').data?.unread ?? 0
}

export function BottomNav({ badge = 0, inbox }: { badge?: number; inbox?: number }) {
  const unread = useInboxUnread(inbox !== undefined)
  const inboxCount = inbox ?? unread
  const dot = (n: number, tone: string) => n > 0 && <span className={`absolute -right-2.5 -top-1 min-w-[16px] rounded-full px-1 text-center text-[10px] font-bold leading-4 text-white ring-2 ring-white ${tone}`}>{n > 9 ? '9+' : n}</span>
  const item = ({ isActive }: { isActive: boolean }) => `relative flex flex-1 flex-col items-center gap-0.5 pb-1.5 pt-2 t-caption font-medium transition-colors ${isActive ? 'text-brand-700' : 'text-ink-3 hover:text-ink'}`
  const mark = ({ isActive }: { isActive: boolean }) => isActive ? <span className="absolute inset-x-[30%] top-0 h-[3px] rounded-b-full bg-brand" aria-hidden /> : null
  return (
    <nav className="hide-on-kb liquid flex shrink-0 pb-[env(safe-area-inset-bottom)]" aria-label="Main">
      <NavLink to="/ride" end className={item}>{(s) => <>{mark(s)}<IconHome size={22} />Home</>}</NavLink>
      <NavLink to="/ride/activity" className={item}>
        {(s) => <>{mark(s)}<span className="relative"><IconHistory size={22} />{dot(badge, 'bg-brand')}</span>Activity</>}
      </NavLink>
      <NavLink to="/ride/inbox" className={item}>
        {(s) => <>{mark(s)}<span className="relative"><IconChat size={22} />{dot(inboxCount, 'bg-accent')}</span>Inbox</>}
      </NavLink>
      <NavLink to="/ride/account" end className={item}>{(s) => <>{mark(s)}<IconUser size={22} />Account</>}</NavLink>
    </nav>
  )
}
