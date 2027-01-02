import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import MapView, { type MarkerSpec, type RouteSpec } from '../../components/Map'
import type { Map as MLMap } from 'maplibre-gl'
import { AdCarousel } from '../../components/Ads'
import { Banner, Modal, PrivateImage, Spinner, StarInput, Toast } from '../../components/ui'
import { DetailSkeleton, StorePageSkeleton, StoreRowsSkeleton } from '../../components/Skeleton'
import { IconBack, IconCart, IconChat, IconCheck, IconChevronRight, IconChevronUp, IconCrosshair, IconMinus, IconParcel, IconPhone, IconPill, IconPin, IconPlus, IconSearch, IconStar, IconStore, IconTag, IconX, vehicleOf } from '../../components/icons'
import { api, newKey } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { useGeolocation, useNow, usePoll } from '../../lib/hooks'
import { reverseGeocode, snapToRoute, useRoute } from '../../lib/geo'
import { km, mins, peso, time } from '../../lib/format'
import { FOOD_OPEN, STORE_TYPES, loadPinnedAddress, orderHeadline, savePinnedAddress, useCart, type DeliverTo, type FoodOrder, type MenuItem, type MerchantCard, type Promo, type StallPhoto } from '../../lib/food'
import PromoField, { type AppliedPromo } from '../../components/PromoField'
import Padala from './Padala'
import { StoreCover } from './Home'
import { StoreArt } from '../../components/illustrations'
import type { Me } from './Account'
import Pabakal from './Pabakal'
import Chat from '../../components/Chat'
import { ResultList, usePlaceSearch } from '../../components/PlaceSearch'
import ShoppingList from '../../components/ShoppingList'
import { useUnreadMessages } from '../../lib/inbox'
import { locationSignals } from '../../lib/native'
import { FormBar, useScrolled } from '../../components/screen'

/** Kaon: browse stores, build a cart, check out (cash on delivery), follow the order. */
export default function FoodApp({ me }: { me: Me }) {
  const geo = useGeolocation()
  const [pinned, setPinned] = useState<DeliverTo | null>(loadPinnedAddress)
  const [gpsAddr, setGpsAddr] = useState<string | null>(null)
  const gk = geo.fix ? `${geo.fix.lat.toFixed(4)},${geo.fix.lng.toFixed(4)}` : ''
  useEffect(() => { if (geo.fix && !pinned) reverseGeocode(geo.fix).then(setGpsAddr) }, [gk, !!pinned]) // eslint-disable-line react-hooks/exhaustive-deps
  const deliverTo: DeliverTo | null = pinned ?? (geo.fix ? { lat: geo.fix.lat, lng: geo.fix.lng, address: gpsAddr, pinned: false } : null)
  const [picking, setPicking] = useState(false)
  const setAddress = (a: DeliverTo | null) => { savePinnedAddress(a); setPinned(a); setPicking(false) }
  const shared = { deliverTo, onChangeAddress: () => setPicking(true), locating: !deliverTo && geo.status === 'pending' }

  return (
    <>
      <Routes>
        <Route index element={<FoodHome {...shared} />} />
        <Route path="m/:id" element={<Store {...shared} />} />
        <Route path="checkout" element={<Checkout {...shared} me={me} />} />
        <Route path="pabakal" element={<Pabakal {...shared} me={me} />} />
        <Route path="padala" element={<Padala {...shared} me={me} />} />
        <Route path="orders/:id" element={<Track />} />
        <Route path="*" element={<Navigate to="/ride/food" replace />} />
      </Routes>
      {picking && <AddressPicker current={deliverTo} gps={geo.fix ? { lat: geo.fix.lat, lng: geo.fix.lng } : null} onClose={() => setPicking(false)} onPick={setAddress} />}
    </>
  )
}

type Shared = { deliverTo: DeliverTo | null; onChangeAddress: () => void; locating: boolean }
const backBtn = 'liquid grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink transition-transform active:scale-95'

// ---------------------------------------------------------------- Store list

function FoodHome({ deliverTo, onChangeAddress, locating }: Shared) {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const type = params.get('type') && STORE_TYPES[params.get('type')!] ? params.get('type')! : 'food'
  const setType = (t: string) => { setCat(null); setCats([]); setParams(t === 'food' ? {} : { type: t }, { replace: true }) }
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t) }, [q])
  const pos = deliverTo ? `lat=${deliverTo.lat.toFixed(4)}&lng=${deliverTo.lng.toFixed(4)}` : ''
  const path = `/passenger/food/merchants?${pos}&type=${type}${term ? `&q=${encodeURIComponent(term)}` : ''}${cat ? `&category=${encodeURIComponent(cat)}` : ''}`
  const list = usePoll<{ merchants: MerchantCard[]; categories: string[]; enabled: boolean; max_km: number; types_available?: string[] }>(path, 60000, 'passenger')
  // Tabs only for the kinds of store the city actually has (Food is always there).
  const [types, setTypes] = useState<string[]>(['food'])
  useEffect(() => { if (list.data?.types_available) setTypes(Object.keys(STORE_TYPES).filter((t) => t === 'food' || list.data!.types_available!.includes(t))) }, [list.data?.types_available?.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const noun = type === 'pharmacy' ? 'medicine or pharmacy' : type === 'grocery' ? 'product or grocery' : 'dish or store'
  const [cats, setCats] = useState<string[]>([])
  useEffect(() => { if (list.data && !term && !cat) setCats(list.data.categories) }, [list.data]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!params.get('type') || STORE_TYPES[params.get('type')!]) return; setParams({}, { replace: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const all = list.data?.merchants ?? []
  const stores = all.filter((m) => m.deliverable !== false)
  const far = all.filter((m) => m.deliverable === false)

  return (
    <div className="screen-in flex h-full flex-col bg-paper">
      <header className="bg-paper px-4 pb-4 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-2">
          <button className={backBtn} onClick={() => nav('/ride')} aria-label="Back to home"><IconBack size={22} /></button>
          <button onClick={onChangeAddress} className="min-w-0 flex-1 rounded-xl px-2 py-1 text-left hover:bg-paper">
            <span className="block text-xs font-medium text-ink-3">Deliver to</span>
            <span className="flex items-center gap-1 font-semibold"><IconPin size={16} className="shrink-0 text-brand" /><span className="truncate">{deliverTo ? deliverTo.address ?? 'Your current location' : locating ? 'Finding your location…' : 'Set your address'}</span><IconChevronRight size={16} className="shrink-0 rotate-90 text-ink-3" /></span>
          </button>
        </div>
        <label className="mt-4 flex h-11 items-center gap-2 rounded-full bg-ink/[0.06] px-4 focus-within:ring-4 focus-within:ring-brand/15">
          <IconSearch size={20} className="text-ink-3" />
          <input className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-4" placeholder={`Search a ${noun}`} value={q} onChange={(e) => setQ(e.target.value)} autoFocus={params.has('search')} enterKeyHint="search" aria-label="Search food" />
          {q && <button onClick={() => setQ('')} aria-label="Clear search" className="text-ink-3"><IconX size={18} /></button>}
        </label>
        {types.length > 1 && (
          <div className="-mx-4 mt-2 flex border-b border-line px-2" role="tablist" aria-label="Kind of store">
            {types.map((t) => (
              <button key={t} role="tab" aria-selected={type === t} onClick={() => setType(t)}
                className={`relative flex flex-1 items-center justify-center gap-1.5 py-2.5 text-sm font-semibold transition-colors ${type === t ? 'text-brand-700' : 'text-ink-3 hover:text-ink'}`}>
                <StoreArt type={t} size={24} />{STORE_TYPES[t]}
                {type === t && <span className="absolute inset-x-4 bottom-0 h-[3px] rounded-t bg-brand" aria-hidden />}
              </button>
            ))}
          </div>
        )}
        {cats.length > 1 && (
          <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Categories">
            <button role="tab" aria-selected={!cat} className={`chip ${!cat ? 'border-ink bg-ink text-white hover:border-ink' : ''}`} onClick={() => setCat(null)}>All</button>
            {cats.map((c) => <button key={c} role="tab" aria-selected={cat === c} className={`chip ${cat === c ? 'border-ink bg-ink text-white hover:border-ink' : ''}`} onClick={() => setCat(cat === c ? null : c)}>{c}</button>)}
          </div>
        )}
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto pb-28">
        {!term && !cat && type === 'food' && <AdCarousel placement="food" className="mt-2 bg-white px-5 py-4" />}
        <div className="mt-2 bg-white px-5 pt-4">
        {type === 'pharmacy' && <p className="mb-4 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-ink">Medicines marked <b className="font-semibold">Rx</b> need a photo of your doctor's prescription. Only the pharmacy sees it, and it is deleted after 30 days.</p>}
        {list.data && !list.data.enabled ? <p className="py-16 text-center text-ink-3">Food delivery is not available in your city yet.</p>
          : !list.data ? <StoreRowsSkeleton />
          : !all.length ? <p className="py-16 text-center text-ink-3">{term ? `Nothing matches “${term}”.` : type === 'food' ? 'No stores on Kaon yet.' : `No ${STORE_TYPES[type].toLowerCase()} stores yet.`}</p>
          : (
            <>
              {!stores.length && (
                <div className="mb-6 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
                  <p className="font-semibold">No store delivers to {deliverTo?.address ?? 'your address'} yet</p>
                  <p className="mt-1">Kaon riders deliver up to {list.data.max_km} km from a store. The stores below are farther than that from you. To order, set a delivery address closer to them.</p>
                  <button className="mt-2 font-semibold underline underline-offset-4" onClick={onChangeAddress}>Change delivery address</button>
                </div>
              )}
              {[[stores, term ? `Results for “${term}”` : cat ?? (type === 'food' ? 'Stores near you' : `${STORE_TYPES[type]} near you`)], [far, `Outside your delivery area`]].map(([group, title]) => !(group as MerchantCard[]).length ? null : (
              <section key={title as string} className="mb-6">
              <h2 className="section-title mb-3">{title as string}</h2>
              <ul className="divide-y divide-line">
                {(group as MerchantCard[]).map((m) => (
                  <li key={m.id}>
                    <button onClick={() => nav(`/ride/food/m/${m.id}`)} className={`flex w-full items-start gap-4 py-4 text-left active:bg-paper ${m.is_open && m.deliverable !== false ? '' : 'opacity-75'}`}>
                      <StoreCover m={m} className="h-[92px] w-[92px] shrink-0 rounded-xl" />
                      <span className="block min-w-0 flex-1">
                        <span className="block truncate text-[16px] font-semibold">{m.name}</span>
                        <span className="block truncate text-sm text-ink-3">{m.category}{m.tagline ? ` · ${m.tagline}` : ''}</span>
                        <span className="mt-1 flex items-center gap-2 t-caption text-ink-2 tnum">
                          {m.rating_count > 0 && <span className="flex items-center gap-0.5 font-semibold text-ink"><IconStar size={13} filled className="text-amber-500" />{m.rating_avg.toFixed(1)}</span>}
                          <span className="truncate">
                        {m.deliverable === false ? <span className="font-semibold text-amber-700">Too far to deliver{m.distance_m != null && ` · ${km(m.distance_m)} away`}</span>
                          : m.is_open ? <>{m.eta_min ? `${m.eta_min} min` : `${m.prep_minutes} min prep`}{m.distance_m != null && ` · ${km(m.distance_m)}`}{m.delivery_fee != null && ` · ${peso(m.delivery_fee)} delivery`}</> : <span className="font-semibold text-ink-3">Closed now</span>}
                          </span>
                        </span>
                        {m.deal && <span className="mt-2 inline-flex items-center gap-1 rounded-md bg-orange-50 px-2 py-0.5 text-xs font-bold text-orange-800"><IconTag size={12} />{m.deal}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              </section>
              ))}
            </>
          )}
        </div>
      </main>
      <CartBar />
    </div>
  )
}

function CartBar() {
  const cart = useCart()
  const nav = useNavigate()
  if (!cart.count) return null
  return (
    <div className="hide-on-kb pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <button onClick={() => nav('/ride/food/checkout')} className="pointer-events-auto mx-auto flex h-14 w-full max-w-lg items-center gap-3 rounded-2xl bg-brand px-4 text-white shadow-float transition-transform active:scale-[0.99]">
        <span className="relative"><IconCart size={22} /><span className="absolute -right-2 -top-2 min-w-[18px] rounded-full bg-white px-1 text-center t-caption font-bold leading-[18px] text-brand-700">{cart.count}</span></span>
        <span className="min-w-0 flex-1 truncate text-left font-semibold">View cart · {cart.merchant?.name}</span>
        <span className="font-bold tnum">{peso(cart.subtotal)}</span>
      </button>
    </div>
  )
}

// ---------------------------------------------------------------- Store menu

function Store({ deliverTo }: Shared) {
  const { id } = useParams()
  const nav = useNavigate()
  const cart = useCart()
  const pos = deliverTo ? `?lat=${deliverTo.lat.toFixed(4)}&lng=${deliverTo.lng.toFixed(4)}` : ''
  const data = usePoll<{ merchant: MerchantCard & { photos?: StallPhoto[] }; categories: { id: number; name: string }[]; items: MenuItem[]; max_km: number; promos?: Promo[] }>(`/passenger/food/merchants/${id}${pos}`, 60000, 'passenger')
  const [open, setOpen] = useState<MenuItem | null>(null)
  const [conflict, setConflict] = useState<{ item: MenuItem; qty: number; note?: string } | null>(null)
  const [active, setActive] = useState<string>('')
  const scroller = useRef<HTMLDivElement>(null)

  const sections = useMemo(() => {
    if (!data.data) return []
    const { items, categories } = data.data
    const out: { key: string; name: string; items: MenuItem[] }[] = []
    const popular = items.filter((i) => i.is_popular && i.available)
    if (popular.length) out.push({ key: 'popular', name: 'Popular', items: popular })
    categories.forEach((c) => { const it = items.filter((i) => i.category_id === c.id); if (it.length) out.push({ key: `c${c.id}`, name: c.name, items: it }) })
    const other = items.filter((i) => !i.category_id || !categories.some((c) => c.id === i.category_id))
    if (other.length) out.push({ key: 'other', name: 'Other', items: other })
    return out
  }, [data.data])

  if (data.error && !data.data) return <div className="grid h-full place-items-center p-6 text-center"><div><p className="text-ink-3">{data.error.message}</p><button className="btn-quiet mt-4" onClick={() => nav('/ride/food')}>Back to stores</button></div></div>
  if (!data.data) return <StorePageSkeleton />
  const m = data.data.merchant
  const canOrder = m.is_open && m.deliverable !== false

  const add = (item: MenuItem, qty = 1, note?: string) => {
    if (cart.add(m, item, qty, note) === 'other-store') setConflict({ item, qty, note })
  }
  const jump = (key: string) => {
    const el = document.getElementById(`sec-${key}`)
    if (el && scroller.current) scroller.current.scrollTo({ top: el.offsetTop - 64, behavior: 'smooth' })
  }
  const onScroll = () => {
    const top = (scroller.current?.scrollTop ?? 0) + 80
    let cur = sections[0]?.key ?? ''
    sections.forEach((s) => { const el = document.getElementById(`sec-${s.key}`); if (el && el.offsetTop <= top) cur = s.key })
    if (cur !== active) setActive(cur)
  }

  return (
    <div className="screen-in relative flex h-full flex-col bg-white">
      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto pb-28">
        <div className="relative">
          <StoreCover m={m} className="h-[200px]" big />
          <button className={`${backBtn} absolute left-4 top-[max(0.9rem,env(safe-area-inset-top))]`} onClick={() => nav('/ride/food')} aria-label="Back to stores"><IconBack size={22} /></button>
        </div>
        <section className="relative -mt-6 rounded-t-3xl bg-white px-5 pt-6">
          <p className="text-sm font-medium text-ink-3">{m.category}</p>
          <h1 className="t-title">{m.name}</h1>
          {m.tagline && <p className="mt-1 text-ink-2">{m.tagline}</p>}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2 tnum">
            {m.rating_count > 0 && <span className="flex items-center gap-1 font-semibold"><IconStar size={14} filled className="text-amber-500" />{m.rating_avg.toFixed(1)} <span className="font-normal text-ink-3">({m.rating_count})</span></span>}
            {m.eta_min && <span>{m.eta_min} min</span>}
            {m.distance_m != null && <span>{km(m.distance_m)}</span>}
            {m.delivery_fee != null && <span>{peso(m.delivery_fee)} delivery</span>}
            {m.min_order > 0 && <span>Min. {peso(m.min_order)}</span>}
          </div>
          {!m.is_open ? <div className="mt-3"><Banner tone="warn">This store is closed right now. You can look at the menu, but ordering opens when they do.</Banner></div>
            : m.deliverable === false && <div className="mt-3"><Banner tone="warn">This store is {m.distance_m != null ? km(m.distance_m) : 'too far'} from your delivery address. Riders deliver up to {data.data.max_km} km, so set an address closer to it to order.</Banner></div>}
          {!!data.data.promos?.length && (
            <ul className="mt-4 space-y-2" aria-label="Deals">
              {data.data.promos.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-orange-900">
                  <IconTag size={18} className="shrink-0" />
                  <span className="min-w-0 flex-1"><span className="block font-semibold">{p.title}</span><span className="block text-xs">{p.summary}{p.new_customers_only ? ' · first order here' : ''}{p.kind === 'referral' ? ` · use a friend's code; they get ${peso(p.reward_value)}` : ''}</span></span>
                  {p.code && p.kind === 'code' && <span className="shrink-0 rounded-lg border border-dashed border-orange-400 px-2 py-1 font-mono text-sm font-bold">{p.code}</span>}
                </li>
              ))}
            </ul>
          )}
          {!!m.photos?.length && (
            <div className="-mx-5 mt-4 flex snap-x gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Photos of the store">
              {m.photos.map((p) => (
                <figure key={p.id} className="w-40 shrink-0 snap-start">
                  <img src={p.url} alt={p.caption ?? `${m.name} stall`} className="aspect-[4/3] w-full rounded-xl object-cover" loading="lazy" decoding="async" />
                  {p.caption && <figcaption className="mt-1 truncate text-xs text-ink-3">{p.caption}</figcaption>}
                </figure>
              ))}
            </div>
          )}
        </section>

        {sections.length > 1 && (
          <nav className="liquid sticky top-0 z-10 mt-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Menu sections">
            {sections.map((s) => (
              <button key={s.key} onClick={() => jump(s.key)} className={`relative shrink-0 px-3 py-3 text-sm font-semibold transition-colors ${active === s.key ? 'text-ink' : 'text-ink-3 hover:text-ink'}`}>
                {s.name}{active === s.key && <span className="absolute inset-x-3 bottom-0 h-[3px] rounded-full bg-brand" aria-hidden />}
              </button>
            ))}
          </nav>
        )}

        {sections.map((s) => (
          <section key={s.key} id={`sec-${s.key}`} className="px-5 pt-6">
            <h2 className="section-title mb-1">{s.name}</h2>
            <ul className="divide-y divide-line">
              {s.items.map((i) => {
                const qty = cart.merchant?.id === m.id ? cart.qtyOf(i.id) : 0
                return (
                  <li key={i.id} className={`flex gap-3 py-4 ${i.available ? '' : 'opacity-50'}`}>
                    <button className="min-w-0 flex-1 text-left" onClick={() => i.available && canOrder && setOpen(i)} disabled={!i.available || !canOrder}>
                      <p className="font-semibold">{i.name}{i.requires_rx && <span className="ml-1.5 rounded bg-brand-50 px-1.5 py-0.5 align-middle t-caption font-bold text-brand-800" title="Prescription needed">Rx</span>}</p>
                      {i.description && <p className="mt-0.5 line-clamp-2 text-sm text-ink-3">{i.description}</p>}
                      <p className="mt-2 font-semibold tnum">{peso(i.price)}{i.unit && <span className="font-normal text-ink-3"> / {i.unit}</span>}{!i.available ? <span className="ml-2 text-sm font-medium text-ink-3">Sold out</span> : i.left != null && <span className="ml-2 rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-800">Only {i.left} left</span>}</p>
                    </button>
                    <div className="relative shrink-0">
                      {i.photo_url ? <img src={i.photo_url} alt="" width={88} height={88} className="h-[88px] w-[88px] rounded-xl object-cover" loading="lazy" decoding="async" /> : <div className="h-[88px] w-[4px]" />}
                      {i.available && canOrder && (qty > 0
                        ? <Stepper qty={qty} onChange={(n) => cart.setQty(i.id, n)} className="absolute -bottom-2 right-0" />
                        : <button onClick={() => add(i)} aria-label={`Add ${i.name}`} className="tap-44 absolute -bottom-2 right-0 grid h-9 w-9 place-items-center rounded-full bg-white text-brand-700 shadow-float ring-1 ring-line transition-transform active:scale-90"><IconPlus size={20} /></button>)}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      <CartBar />

      {open && <ItemSheet item={open} onClose={() => setOpen(null)} onAdd={(qty, note) => { add(open, qty, note); setOpen(null) }} />}
      <Modal open={!!conflict} onClose={() => setConflict(null)} title="Start a new cart?">
        <p className="text-ink-2">Your cart has items from {cart.merchant?.name}. One order comes from one store, so adding this will clear it.</p>
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button className="btn-quiet" onClick={() => setConflict(null)}>Keep cart</button>
          <button className="btn-brand" onClick={() => { if (conflict) cart.replaceWith(m, conflict.item, conflict.qty, conflict.note); setConflict(null) }}>New cart</button>
        </div>
      </Modal>
    </div>
  )
}

function Stepper({ qty, onChange, className = '' }: { qty: number; onChange: (n: number) => void; className?: string }) {
  return (
    <div className={`flex h-9 items-center rounded-full bg-white shadow-float ring-1 ring-line ${className}`}>
      <button onClick={() => onChange(qty - 1)} className="tap-44 relative grid h-9 w-9 place-items-center text-brand-700" aria-label="One less"><IconMinus size={18} /></button>
      <span className="min-w-[20px] text-center text-sm font-bold tnum" aria-live="polite">{qty}</span>
      <button onClick={() => onChange(qty + 1)} disabled={qty >= 20} className="tap-44 relative grid h-9 w-9 place-items-center text-brand-700 disabled:opacity-40" aria-label="One more"><IconPlus size={18} /></button>
    </div>
  )
}

function ItemSheet({ item, onClose, onAdd }: { item: MenuItem; onClose: () => void; onAdd: (qty: number, note?: string) => void }) {
  const [qty, setQty] = useState(1)
  const [note, setNote] = useState('')
  return (
    <Modal open onClose={onClose} title={item.name}>
      {item.photo_url && <img src={item.photo_url} alt="" decoding="async" className="-mt-1 mb-4 aspect-[16/10] w-full rounded-2xl object-cover" />}
      {item.description && <p className="text-ink-2">{item.description}</p>}
      <p className="mt-2 text-lg font-bold tnum">{peso(item.price)}</p>
      <label htmlFor="item-note" className="label mt-6">Note to the store <span className="font-normal text-ink-3">(optional)</span></label>
      <input id="item-note" className="field" maxLength={120} placeholder="e.g. no onions, extra sauce" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="mt-6 flex items-center gap-3">
        <div className="flex h-[52px] items-center rounded-2xl border border-line-2">
          <button onClick={() => setQty((q) => Math.max(1, q - 1))} className="grid h-[52px] w-12 place-items-center" aria-label="One less"><IconMinus size={18} /></button>
          <span className="w-6 text-center font-bold tnum">{qty}</span>
          <button onClick={() => setQty((q) => Math.min(20, q + 1))} className="grid h-[52px] w-12 place-items-center" aria-label="One more"><IconPlus size={18} /></button>
        </div>
        <button className="btn-brand flex-1" onClick={() => onAdd(qty, note.trim() || undefined)}>Add · {peso(item.price * qty)}</button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- Checkout

type Quote = { subtotal: number; delivery_fee: number; total: number; distance_m: number; approximate: boolean; items_count: number; needs_prescription?: boolean; rx_items?: string[] }

function Checkout({ deliverTo, onChangeAddress, me }: Shared & { me: Me }) {
  const { city } = useConfig()
  const nav = useNavigate()
  const cart = useCart()
  const { ref: scroller, scrolled } = useScrolled()
  const [quote, setQuote] = useState<Quote | null>(null)
  const [qErr, setQErr] = useState<string | null>(null)
  const [riderNote, setRiderNote] = useState('')
  const [storeNote, setStoreNote] = useState('')
  const [promo, setPromo] = useState<AppliedPromo | null>(null)
  const [rx, setRx] = useState<{ id: number; preview: string } | null>(null)
  const [rxBusy, setRxBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const key = useRef<string | null>(null)
  const items = cart.lines.map((l) => ({ id: l.id, qty: l.qty, note: l.note }))
  const sig = JSON.stringify([cart.merchant?.id, items, deliverTo?.lat.toFixed(5), deliverTo?.lng.toFixed(5)])

  useEffect(() => {
    key.current = null // the order changed: a new attempt gets a new key
    if (!cart.merchant || !deliverTo || !items.length) { setQuote(null); return }
    let alive = true
    setQErr(null)
    const t = setTimeout(() => {
      api<Quote>('/passenger/food/quote', { scope: 'passenger', body: { merchant_id: cart.merchant!.id, lat: deliverTo.lat, lng: deliverTo.lng, items } })
        .then((q) => alive && setQuote(q)).catch((e) => { if (alive) { setQuote(null); setQErr(e.message) } })
    }, 250)
    return () => { alive = false; clearTimeout(t) }
  }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps

  const place = async () => {
    if (!cart.merchant || !deliverTo) return
    setBusy(true); setErr(null)
    key.current ??= newKey()
    try {
      const r = await api<{ order: FoodOrder }>('/passenger/food/orders', { scope: 'passenger', headers: { 'Idempotency-Key': key.current }, body: {
        merchant_id: cart.merchant.id, lat: deliverTo.lat, lng: deliverTo.lng, address: deliverTo.address, items,
        deliver_note: riderNote.trim() || undefined, customer_note: storeNote.trim() || undefined, promo_code: promo?.code, prescription_id: rx?.id,
        ...(await locationSignals(true)) } }) // fake-GPS or rooted phones cannot order
      cart.clear()
      if (rx) URL.revokeObjectURL(rx.preview)
      nav(`/ride/food/orders/${r.order.id}`, { replace: true })
    } catch (e: any) {
      setErr(e.message)
      if (e.status && e.status < 500) key.current = null
    } finally { setBusy(false) }
  }

  // A prescription photo goes up on its own first (private, deleted after 30 days); the order then points at it.
  const uploadRx = async (file: File | undefined) => {
    if (!file) return
    setRxBusy(true); setErr(null)
    try {
      const fd = new FormData(); fd.append('photo', file)
      const r = await api<{ prescription_id: number }>('/passenger/food/prescriptions', { scope: 'passenger', body: fd })
      if (rx) URL.revokeObjectURL(rx.preview)
      setRx({ id: r.prescription_id, preview: URL.createObjectURL(file) })
    } catch (e: any) { setErr(e.message) } finally { setRxBusy(false) }
  }
  useEffect(() => { key.current = null }, [promo, rx])
  const total = quote ? Math.max(0, quote.total - (promo?.discount ?? 0)) : null

  if (!cart.count) {
    return (
      <div className="screen-in flex h-full flex-col items-center justify-center bg-white px-8 text-center">
        <span className="icon-tile h-16 w-16 rounded-2xl bg-paper text-ink-3"><IconCart size={30} /></span>
        <h1 className="t-headline mt-4">Your cart is empty</h1>
        <p className="mt-1 text-ink-3">Add something from a store to check out.</p>
        <button className="btn-brand mt-6 w-full max-w-xs" onClick={() => nav('/ride/food')}>Browse stores</button>
      </div>
    )
  }
  const markers: MarkerSpec[] = deliverTo ? [{ id: 'home', kind: 'pickup-pin', lat: deliverTo.lat, lng: deliverTo.lng }] : []

  return (
    <div className="screen-in flex h-full flex-col bg-paper">
      <main ref={scroller as React.RefObject<HTMLElement>} className="min-h-0 flex-1 overflow-y-auto pb-44">
        <FormBar title="Checkout" sub={cart.merchant?.name} onBack={() => nav(-1)} compact={scrolled} />
        <div className="mt-2 space-y-3 px-4">
        <section className="overflow-hidden rounded-[20px] bg-white shadow-card">
          {deliverTo && (
            <div className="pointer-events-none h-[120px]">
              <MapView styleUrl={city.map.style_url} center={[deliverTo.lng, deliverTo.lat]} zoom={16} markers={markers} controls={false} />
            </div>
          )}
          <button onClick={onChangeAddress} className="row-btn">
            <span className="icon-tile bg-brand-50 text-brand-700"><IconPin size={20} /></span>
            <span className="min-w-0 flex-1"><span className="block text-xs text-ink-3">Deliver to</span><span className="block truncate font-semibold">{deliverTo ? deliverTo.address ?? 'Your current location' : 'Set your delivery address'}</span></span>
            <span className="text-sm font-semibold text-brand-700">Change</span>
          </button>
          <div className="border-t border-line px-4 py-3">
            <label htmlFor="rider-note" className="sr-only">Note to rider</label>
            <input id="rider-note" className="field min-h-[46px]" maxLength={200} placeholder="Note to rider: landmark, gate colour…" value={riderNote} onChange={(e) => setRiderNote(e.target.value)} />
          </div>
        </section>

        <section className="rounded-[20px] bg-white p-4 shadow-card">
          <div className="mb-1 flex items-baseline justify-between"><h2 className="section-title">Your order</h2><button className="text-sm font-semibold text-brand-700" onClick={() => nav(`/ride/food/m/${cart.merchant?.id}`)}>Add items</button></div>
          <ul className="divide-y divide-line">
            {cart.lines.map((l) => (
              <li key={l.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1"><p className="font-medium">{l.name}</p>{l.note && <p className="truncate text-sm text-ink-3">“{l.note}”</p>}<p className="text-sm text-ink-3 tnum">{peso(l.price)} each</p></div>
                <Stepper qty={l.qty} onChange={(n) => cart.setQty(l.id, n)} className="shadow-none" />
                <span className="w-14 text-right font-semibold tnum">{peso(l.price * l.qty)}</span>
              </li>
            ))}
          </ul>
          <label htmlFor="store-note" className="label mt-2">Note to the store <span className="font-normal text-ink-3">(optional)</span></label>
          <input id="store-note" className="field min-h-[46px]" maxLength={200} placeholder="e.g. please include utensils" value={storeNote} onChange={(e) => setStoreNote(e.target.value)} />
        </section>

        {quote?.needs_prescription && (
          <section className="rounded-[20px] bg-white p-4 shadow-card">
            <h2 className="section-title flex items-center gap-2"><IconPill size={18} className="text-brand-700" />Prescription</h2>
            <p className="mt-1 text-sm text-ink-3">{quote.rx_items?.join(', ')} {quote.rx_items && quote.rx_items.length > 1 ? 'need' : 'needs'} your doctor's prescription. Only the pharmacy sees the photo; it is deleted after 30 days.</p>
            {rx && <img src={rx.preview} alt="Your prescription" loading="lazy" decoding="async" className="mt-3 h-36 w-full rounded-xl object-cover" />}
            <label className={`btn-quiet mt-3 w-full cursor-pointer ${rxBusy ? 'pointer-events-none opacity-60' : ''}`}>
              {rxBusy ? <Spinner /> : rx ? 'Change photo' : 'Add a photo of the prescription'}
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { uploadRx(e.target.files?.[0]); e.target.value = '' }} />
            </label>
          </section>
        )}

        <section className="rounded-[20px] bg-white p-4 shadow-card">
          <PromoField ctx={quote && cart.merchant ? { type: 'store', merchant_id: cart.merchant.id, subtotal: quote.subtotal, delivery_fee: quote.delivery_fee } : null} value={promo} onChange={setPromo} />
        </section>

        <section className="rounded-[20px] bg-white p-4 shadow-card">
          <h2 className="section-title mb-2">Payment</h2>
          <div className="flex items-center gap-3 rounded-xl border-2 border-brand bg-brand-50 px-4 py-3">
            <span className="text-2xl" aria-hidden>₱</span>
            <span className="min-w-0 flex-1"><span className="block font-semibold">Cash on delivery</span><span className="block text-sm text-ink-3">Pay the rider when your food arrives.</span></span>
            <IconCheck size={20} className="text-brand-700" />
          </div>
          <dl className="mt-4 space-y-1.5 t-body tnum">
            <div className="flex justify-between"><dt className="text-ink-3">Subtotal</dt><dd>{peso(quote?.subtotal ?? cart.subtotal)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-3">Delivery fee{quote && <span className="text-ink-4"> · {km(quote.distance_m)}</span>}</dt><dd>{quote ? peso(quote.delivery_fee) : '—'}</dd></div>
            {promo && <div className="flex justify-between text-orange-700"><dt>{promo.label}</dt><dd>−{peso(promo.discount)}</dd></div>}
            <div className="flex justify-between border-t border-line pt-2 text-lg font-bold"><dt>Total</dt><dd>{total != null ? peso(total) : '—'}</dd></div>
          </dl>
        </section>
        {(qErr || err) && <Banner tone="error">{err ?? qErr}</Banner>}
        {!me.name && <Banner tone="warn">Add your name in Account before ordering.</Banner>}
        </div>
      </main>

      <div className="hide-on-kb liquid fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        <button className="btn-brand mx-auto flex w-full max-w-lg" disabled={!quote || busy || !deliverTo || (!!quote?.needs_prescription && !rx)} onClick={place}>
          {busy ? <Spinner /> : quote?.needs_prescription && !rx ? 'Add the prescription photo first' : quote ? <>Place order · {peso(total)}</> : deliverTo ? 'Checking your order…' : 'Set your address first'}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Address

function AddressPicker({ current, gps, onClose, onPick }: { current: DeliverTo | null; gps: { lat: number; lng: number } | null; onClose: () => void; onPick: (a: DeliverTo | null) => void }) {
  const { city } = useConfig()
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(current ? { lat: current.lat, lng: current.lng } : gps)
  const [addr, setAddr] = useState<string | null>(current?.address ?? null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const found = usePlaceSearch(q)
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null) // where the map should move to
  const named = useRef<string | null>(null) // a searched place keeps its own name instead of the street
  useEffect(() => {
    if (!pin) return
    if (named.current) { setAddr(named.current); named.current = null; return }
    setBusy(true); reverseGeocode(pin).then(setAddr).finally(() => setBusy(false))
  }, [pin?.lat, pin?.lng]) // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (r: { name: string; address: string; lat: number; lng: number }) => {
    named.current = r.name
    setPin({ lat: r.lat, lng: r.lng }); setFocus({ lat: r.lat, lng: r.lng }); setQ('')
  }
  const markers: MarkerSpec[] = [
    ...(gps ? [{ id: 'me', kind: 'me' as const, lat: gps.lat, lng: gps.lng }] : []),
    ...(pin ? [{ id: 'pin', kind: 'pickup-pin' as const, lat: pin.lat, lng: pin.lng }] : []),
  ]
  return (
    <Modal open onClose={onClose} title="Delivery address">
      <div className="relative">
        <IconSearch size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
        <label htmlFor="addr-q" className="sr-only">Search a place</label>
        <input id="addr-q" className="field pl-11" placeholder={`Search a place in ${city.name}`} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {found.loading && <div className="py-2 text-center"><Spinner className="h-4 w-4 text-ink-3" /></div>}
      {!!found.res.length && <div className="mt-2"><ResultList compact res={found.res} onPick={choose} /></div>}
      {found.msg && <p className="mt-2 text-sm text-ink-3">{found.msg}</p>}
      <p className="mb-2 mt-3 text-sm text-ink-3">Or move the map and tap the exact spot.</p>
      <div className="h-[260px] overflow-hidden rounded-2xl border border-line">
        <MapView styleUrl={city.map.style_url} center={pin ? [pin.lng, pin.lat] : city.map.center} zoom={16} markers={markers} fit={focus ? [[focus.lng, focus.lat]] : undefined} onMapClick={(lng, lat) => setPin({ lat, lng })} />
      </div>
      <p className="mt-3 flex min-h-[24px] items-center gap-2 font-semibold"><IconPin size={18} className="shrink-0 text-brand" />{busy ? <Spinner className="h-4 w-4" /> : <span className="truncate">{pin ? addr ?? 'Pinned location' : 'No location yet'}</span>}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="btn-quiet" disabled={!gps} onClick={() => onPick(null)}><IconCrosshair size={18} />Use GPS</button>
        <button className="btn-brand" disabled={!pin || busy} onClick={() => pin && onPick({ lat: pin.lat, lng: pin.lng, address: addr, pinned: true })}>Deliver here</button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- Order tracking

const STEPS: readonly (readonly [string, string])[] = [['placed', 'Placed'], ['accepted', 'Preparing'], ['picked_up', 'On the way'], ['delivered', 'Delivered']]
const PABAKAL_STEPS: readonly (readonly [string, string])[] = [['placed', 'Finding rider'], ['accepted', 'Buying'], ['picked_up', 'On the way'], ['delivered', 'Delivered']]
const PADALA_STEPS: readonly (readonly [string, string])[] = [['placed', 'Finding rider'], ['accepted', 'Picking up'], ['picked_up', 'On the way'], ['delivered', 'Delivered']]
const stepOf = (s: string) => ({ placed: 0, accepted: 1, ready: 1, picked_up: 2, delivered: 3 } as Record<string, number>)[s] ?? -1

type Near = { nearby: number }

function Track() {
  const { id } = useParams()
  const nav = useNavigate()
  const { city } = useConfig()
  const q = usePoll<{ order: FoodOrder }>(`/passenger/food/orders/${id}`, 3000, 'passenger')
  const [toast, setToast] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [stars, setStars] = useState(0)
  const [busy, setBusy] = useState(false)
  const [details, setDetails] = useState(false)
  const [chatOpen, setChatOpen] = useState(() => new URLSearchParams(window.location.search).has('chat'))
  const o = q.data?.order
  const canChat = !!o?.driver && FOOD_OPEN.includes(o.status)
  const unread = useUnreadMessages('passenger', canChat ? o!.id : null, chatOpen, useCallback((n: { title: string; body: string | null }) => setToast(`${n.title}: ${n.body ?? ''}`), []), 'order')
  const searching = !!o && o.type !== 'store' && o.status === 'placed'
  const near = usePoll<Near>(searching ? `/passenger/food/pabakal/riders?lat=${o!.merchant.lat}&lng=${o!.merchant.lng}` : null, 15000, 'passenger').data
  const now = useNow(1000)

  // Live tracking: the rider's position (sent every 3 s), the road they are on and how far away they are.
  // An errand rider first goes to the store / sender (accepted), then to the customer (picked up).
  const tracking = !!o?.driver && (o.status === 'picked_up' || (o.type !== 'store' && o.status === 'accepted'))
  const rider = tracking ? o!.driver!.location ?? null : null
  const goal = o ? (o.status === 'picked_up' ? o.deliver : { lat: o.merchant.lat, lng: o.merchant.lng }) : null
  const riderRoute = useRoute(rider, goal, 20000)
  const [follow, setFollow] = useState(true)
  const [bigMap, setBigMap] = useState(false)
  const trackMap = useRef<MLMap | null>(null)
  const routes: RouteSpec[] = useMemo(() => riderRoute ? [{ id: 'rider-route', coordinates: riderRoute.coordinates, color: '#4A2511', dashed: true, width: 4 }] : [], [riderRoute])

  const markers: MarkerSpec[] = useMemo(() => {
    if (!o) return []
    const m: MarkerSpec[] = [
      { id: 'store', kind: 'store', lat: o.merchant.lat, lng: o.merchant.lng, label: o.merchant.name },
      ...(o.extra_stores ?? []).map((x, i): MarkerSpec => ({ id: `store${i + 2}`, kind: 'store', lat: x.lat, lng: x.lng, label: x.name })),
      { id: 'home', kind: 'pickup-pin', lat: o.deliver.lat, lng: o.deliver.lng, label: o.type === 'padala' ? o.parcel?.receiver_name ?? 'Receiver' : 'You' },
    ]
    if (o.driver?.location) {
      const on = snapToRoute(o.driver.location, riderRoute?.coordinates) // on the road, not beside it
      m.push({ id: 'rider', kind: 'trike-selected', vehicle: vehicleOf(o.driver), lat: on.lat, lng: on.lng, heading: o.driver.location.heading, label: o.driver.name ?? 'Rider' })
    }
    return m
  }, [o, riderRoute])
  const riderKey = rider && follow ? `${rider.lat.toFixed(3)},${rider.lng.toFixed(3)}` : ''
  const fit = useMemo<[number, number][] | undefined>(() => {
    if (!o) return undefined
    // Following: keep the rider and where they are heading in view. Otherwise show the whole errand.
    if (rider && goal && follow) return [[rider.lng, rider.lat], [goal.lng, goal.lat]]
    return [[o.merchant.lng, o.merchant.lat], [o.deliver.lng, o.deliver.lat], ...(rider ? [[rider.lng, rider.lat] as [number, number]] : [])]
  }, [o?.id, o?.status, !!rider, riderKey, follow, bigMap]) // eslint-disable-line react-hooks/exhaustive-deps
  const recenter = () => { setFollow(true); if (rider) trackMap.current?.easeTo({ center: [rider.lng, rider.lat], duration: 500 }) }

  const call = async (path: string, body: object | undefined, ok?: string) => {
    setBusy(true)
    try { await api(`/passenger/food/orders/${id}/${path}`, { scope: 'passenger', method: 'POST', body }); if (ok) setToast(ok); q.reload() }
    catch (e: any) { setToast(e.message); q.reload() } finally { setBusy(false); setConfirm(false) }
  }
  // Optimistic: the new budget shows at once; the server's answer (or the next poll) confirms or undoes it.
  const raiseBudget = async (budget: number) => {
    const prev = q.data
    if (prev) q.setData({ order: { ...prev.order, budget } })
    setBusy(true)
    try { await api(`/passenger/food/orders/${id}/budget`, { scope: 'passenger', body: { budget } }); setToast(`Budget raised to ${peso(budget)}. Your rider is told.`) }
    catch (e: any) { if (prev) q.setData(prev); setToast(e.message) } finally { setBusy(false); q.reload() }
  }
  const onDone = useCallback(() => setToast(null), [])

  if (!o) return q.error ? <div className="grid h-full place-items-center"><div className="text-center"><p className="text-ink-3">{q.error.message}</p><button className="btn-quiet mt-4" onClick={() => nav('/ride')}>Home</button></div></div> : <DetailSkeleton />
  const head = orderHeadline(o)
  const pab = o.type !== 'store' // an errand: Pabakal or Padala (rider only, no store)
  const pad = o.type === 'padala'
  const steps = pad ? PADALA_STEPS : pab ? PABAKAL_STEPS : STEPS
  const step = stepOf(o.status)
  const live = FOOD_OPEN.includes(o.status)
  const failed = ['rejected', 'cancelled', 'expired'].includes(o.status)
  const canCancel = o.status === 'placed' || (pab && o.status === 'accepted')
  const eta = o.accepted_at && o.prep_minutes && live ? new Date(new Date(o.accepted_at).getTime() + (o.prep_minutes + Math.ceil((o.distance_m ?? 1500) / 300) + 5) * 60000) : null
  const waited = Math.max(0, Math.floor((now - new Date(o.placed_at).getTime()) / 1000))
  const nearCount = near?.nearby
  const atMost = o.type === 'pabakal' && o.items_total == null
  const code = o.parcel?.handover_code

  return (
    <div className="screen-in relative flex h-full flex-col bg-paper">
      <div className={`relative shrink-0 transition-[height] duration-300 ${bigMap ? 'h-[66%]' : 'h-[34%] min-h-[200px]'}`}>
        <MapView styleUrl={city.map.style_url} center={[o.deliver.lng, o.deliver.lat]} zoom={13} markers={markers} routes={routes} fit={fit} fitPadding={{ top: 96, bottom: 84, left: 64, right: 64 }} controls={false}
          mapRef={(m) => { trackMap.current = m; m?.on('dragstart', () => setFollow(false)) }} />
        {tracking && (
          <>
            <div className="liquid absolute bottom-8 left-4 right-4 flex items-center gap-2 rounded-2xl px-4 py-2" role="status" aria-live="polite">
              <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden><span className="sos-ping absolute inset-0 rounded-full bg-sos/60" /><span className="relative h-2.5 w-2.5 rounded-full bg-sos" /></span>
              <span className="t-caption font-bold tracking-wider text-sos">LIVE</span>
              <span className="min-w-0 flex-1 truncate text-sm">
                {rider
                  ? <><b className="font-semibold tnum">{riderRoute ? mins(riderRoute.duration_s) : '…'}</b><span className="text-ink-3"> · {riderRoute ? km(riderRoute.distance_m) : ''} · {o.status === 'picked_up' ? (pad ? 'to the receiver' : 'on the way to you') : pad ? 'going to pick up' : `going to ${o.merchant.name}`}</span></>
                  : <span className="text-ink-3">Waiting for the rider's location…</span>}
              </span>
            </div>
            <div className="absolute right-4 top-[max(0.9rem,env(safe-area-inset-top))] flex flex-col gap-2">
              <button className={backBtn} onClick={() => setBigMap((b) => !b)} aria-label={bigMap ? 'Smaller map' : 'Bigger map'}><IconChevronUp size={20} className={bigMap ? '' : 'rotate-180'} /></button>
              {rider && !follow && <button className={backBtn} onClick={recenter} aria-label="Follow the rider"><IconCrosshair size={20} /></button>}
            </div>
          </>
        )}
        <button className={`${backBtn} absolute left-4 top-[max(0.9rem,env(safe-area-inset-top))]`} onClick={() => nav('/ride')} aria-label="Home"><IconBack size={22} /></button>
      </div>

      <main className="relative -mt-6 min-h-0 flex-1 space-y-3 overflow-y-auto rounded-t-3xl bg-paper px-4 pb-8 pt-4">
        {/* Status */}
        <section className="rounded-[20px] bg-white p-6 shadow-card">
          {searching ? (
            <div className="flex items-start gap-4">
              <span className="relative mt-1 flex h-12 w-12 shrink-0 items-center justify-center" aria-hidden>
                <span className="sos-ping absolute inset-0 rounded-full bg-brand-500/30" />
                <span className="sos-ping absolute inset-0 rounded-full bg-brand-500/20 [animation-delay:.7s]" />
                <span className="relative grid h-9 w-9 place-items-center rounded-full bg-brand-700 text-white"><IconSearch size={18} /></span>
              </span>
              <div className="min-w-0 flex-1">
                <h1 className="t-headline">{head.title}</h1>
                <p className="mt-0.5 text-sm text-ink-3 tnum">Searching · {Math.floor(waited / 60)}:{String(waited % 60).padStart(2, '0')}</p>
                <p className="mt-2 t-body text-ink-2">
                  {nearCount === undefined ? 'Notifying riders…'
                    : nearCount > 0 ? <><b className="font-semibold">{nearCount} rider{nearCount > 1 ? 's' : ''}</b> online near {o.merchant.name} {nearCount > 1 ? 'have' : 'has'} your request.</>
                    : 'No rider is online near the store right now. We keep your request open and alert riders as they come online.'}
                </p>
              </div>
            </div>
          ) : (
            <>
              <h1 className={`text-[21px] font-bold leading-tight ${failed ? 'text-sos' : ''}`}>{head.title}</h1>
              <p className="mt-1 text-ink-2">{head.sub}</p>
              {eta && <p className="mt-2 text-sm font-semibold text-brand-700 tnum">Arrives around {time(eta.toISOString())}</p>}
            </>
          )}
          {!failed && (
            <ol className="mt-6 flex items-center" aria-label="Progress">
              {steps.map(([k, label], i) => (
                <li key={k} className="flex flex-1 items-center last:flex-none" title={label}>
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full t-caption font-bold ${i < step ? 'bg-brand text-white' : i === step ? 'bg-brand text-white ring-4 ring-brand/20' : 'bg-line text-ink-4'}`}>{i < step ? <IconCheck size={13} /> : i + 1}</span>
                  {i < steps.length - 1 && <span className={`mx-1 h-0.5 flex-1 rounded-full ${i < step ? 'bg-brand' : 'bg-line'}`} />}
                  <span className="sr-only">{label}</span>
                </li>
              ))}
            </ol>
          )}
          {!failed && <p className="mt-2 text-xs font-semibold text-ink-3">{steps[Math.max(0, step)]?.[1]}</p>}
          {failed && <button className="btn-brand mt-4 w-full" onClick={() => nav(pad ? '/ride/food/padala' : pab ? '/ride/food/pabakal' : `/ride/food/m/${o.merchant.id}`)}>{pad ? 'Send again' : pab ? 'Try Pabakal again' : 'Order again'}</button>}
        </section>

        {pad && code && live && (
          <section className="rounded-[20px] bg-brand-50 p-4 text-ink">
            <p className="text-sm font-semibold">Hand-over code</p>
            <p className="mt-1 font-mono text-[34px] font-bold leading-none tracking-[0.3em] tnum" aria-label={`Code ${code.split('').join(' ')}`}>{code}</p>
            <p className="mt-2 text-sm">Send this to {o.parcel?.receiver_name}. They tell it to the rider to receive the parcel. Don't give it to the rider yourself.</p>
            {o.status === 'picked_up' && (
              <button className="mt-3 w-full rounded-xl border border-line-2 bg-white px-4 py-2.5 text-sm font-semibold text-brand-800 disabled:opacity-50" disabled={busy}
                onClick={() => call('received', undefined, 'Marked as received')}>The receiver has it (no code)</button>
            )}
          </section>
        )}

        {o.status === 'delivered' && !o.my_rating && (
          <section className="rounded-[20px] bg-white p-4 text-center shadow-card">
            <h2 className="section-title">How was {pab ? o.driver?.name ?? 'your rider' : o.merchant.name}?</h2>
            <div className="mt-3 flex justify-center"><StarInput value={stars} onChange={setStars} /></div>
            <button className="btn-brand mt-4 w-full" disabled={!stars || busy} onClick={() => call('rating', { stars }, 'Thanks for rating!')}>Submit rating</button>
          </section>
        )}

        {o.driver && live && (
          <section className="rounded-[20px] bg-white p-4 shadow-card">
            <div className="flex items-center gap-3">
              {o.driver.photo_url ? <img src={o.driver.photo_url} alt="" width={48} height={48} loading="lazy" decoding="async" className="h-12 w-12 rounded-full object-cover" /> : <span className="grid h-12 w-12 place-items-center rounded-full font-bold text-white" style={{ background: 'rgb(var(--brand))' }}>{o.driver.name?.[0]}</span>}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{o.driver.name}{!!o.driver.rating_count && <span className="ml-2 inline-flex items-center gap-1 text-sm font-medium text-ink-3"><IconStar filled size={14} className="-mt-px inline-block align-middle text-accent-700" />{o.driver.rating_avg?.toFixed(1)}</span>}</p>
                <p className="truncate text-sm text-ink-3">{o.driver.kind === 'driver' ? 'Tricycle rider' : 'Rider'}{o.driver.plate_no && ` · ${o.driver.plate_no}`}</p>
              </div>
              {o.driver.phone && <a href={`tel:${o.driver.phone}`} className="grid h-11 w-11 place-items-center rounded-full bg-paper text-ink-2" aria-label="Call rider"><IconPhone size={20} /></a>}
            </div>
            <button onClick={() => setChatOpen(true)} className={`relative mt-3 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 font-semibold ${o.type === 'pabakal' && o.status === 'accepted' ? 'bg-brand-700 text-white' : 'bg-brand-50 text-brand-700'}`}>
              <IconChat size={19} />{o.type === 'pabakal' && o.status === 'accepted' ? 'Chat to confirm your items' : 'Message rider'}
              {unread > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-sos px-1 t-caption font-bold text-white">{unread}</span>}
            </button>
          </section>
        )}

        {/* Order */}
        <section className="overflow-hidden rounded-[20px] bg-white shadow-card">
          <div className="space-y-3 p-4">
            <div className="flex items-start gap-3">
              <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white ${pad ? 'bg-brand-700' : 'bg-brand-700'}`}>{pad ? <IconParcel size={16} /> : <IconStore size={16} />}</span>
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{o.merchant.name}</p>{o.merchant.address && <p className="truncate text-xs text-ink-3">{o.merchant.address}</p>}</div>
              {o.merchant.phone && live && <a href={`tel:${o.merchant.phone}`} className="text-sm font-semibold text-brand-700">Call</a>}
            </div>
            {(o.extra_stores ?? []).map((x, i) => (
              <div key={i} className="flex items-start gap-3">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-700 text-white"><IconStore size={16} /></span>
                <div className="min-w-0 flex-1"><p className="truncate font-semibold">{x.name}</p><p className="truncate text-xs text-ink-3">Store {i + 2}{x.address ? ` · ${x.address}` : ''}</p></div>
              </div>
            ))}
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand text-white"><IconPin size={16} /></span>
              <div className="min-w-0 flex-1">
                {pad && <p className="truncate font-semibold">{o.parcel?.receiver_name}{o.parcel?.receiver_phone && <span className="font-normal text-ink-3"> · {o.parcel.receiver_phone}</span>}</p>}
                <p className={`truncate ${pad ? 'text-sm text-ink-2' : 'font-semibold'}`}>{o.deliver.address ?? 'Your location'}</p>{o.deliver.note && <p className="truncate text-xs text-ink-3">{o.deliver.note}</p>}
              </div>
            </div>
          </div>
          <div className="border-t border-line p-4">
            {pad ? <p className="t-body">{o.parcel?.description} <span className="text-ink-3">· {o.parcel?.size}{o.parcel?.declared_value ? ` · worth ${peso(o.parcel.declared_value)}` : ''}</span></p>
              : pab
              ? <ShoppingList order={o} path={`/passenger/food/orders/${o.id}`} scope="passenger" label="What to buy" onChanged={(n) => q.setData({ order: n })} />
              : <ul className="space-y-1.5 t-body">{o.items.map((i, k) => <li key={k} className="flex gap-3"><span className="w-6 font-semibold tnum">{i.qty}×</span><span className="min-w-0 flex-1">{i.name}{i.note && <span className="block text-sm text-ink-3">“{i.note}”</span>}</span><span className="tnum">{peso(i.line_total)}</span></li>)}</ul>}
            {o.has_receipt && <div className="mt-3"><PrivateImage path={`/passenger/food/orders/${o.id}/receipt`} scope="passenger" alt="Receipt" className="h-36 w-full rounded-xl" /></div>}
          </div>
          <button onClick={() => setDetails((d) => !d)} aria-expanded={details} className="flex w-full items-center justify-between border-t border-line px-4 py-4 text-left">
            <span><span className="block text-xs text-ink-3">{atMost ? (o.budget != null ? 'You pay at most · cash' : 'Fee · cash, plus the receipt amount') : pad ? `Rider fee · cash, ${o.parcel?.fee_payer === 'receiver' ? 'the receiver pays' : 'you pay at pickup'}` : 'Total · cash'}</span><span className="text-lg font-bold tnum">{atMost ? peso((o.budget ?? 0) + o.delivery_fee - (o.budget != null ? 0 : o.discount)) : peso(o.total)}</span></span>
            <span className="text-sm font-semibold text-ink-3">{details ? 'Hide' : 'Details'}</span>
          </button>
          {details && (
            <dl className="space-y-1 bg-paper px-4 py-3 text-sm tnum">
              {pab ? <div className="flex justify-between"><dt className="text-ink-3">Items {atMost ? (o.budget != null ? `(up to ${peso(o.budget)}, receipt amount)` : '(receipt amount, after the rider buys)') : '(receipt)'}</dt><dd>{atMost ? '—' : peso(o.items_total)}</dd></div>
                : <div className="flex justify-between"><dt className="text-ink-3">Subtotal</dt><dd>{peso(o.subtotal)}</dd></div>}
              <div className="flex justify-between"><dt className="text-ink-3">{pad ? 'Rider fee' : pab ? 'Delivery and buying fee' : 'Delivery fee'}{o.distance_m ? ` · ${km(o.distance_m)}` : ''}</dt><dd>{peso(o.delivery_fee - (o.extra_store_fee || 0))}</dd></div>
              {o.extra_store_fee > 0 && <div className="flex justify-between"><dt className="text-ink-3">{o.extra_stores.filter((x) => x.status !== 'pending').length} more store{o.extra_stores.filter((x) => x.status !== 'pending').length > 1 ? 's' : ''}</dt><dd>{peso(o.extra_store_fee)}</dd></div>}
              {o.discount > 0 && <div className="flex justify-between text-orange-700"><dt>{o.promo?.title ?? 'Promo'}{o.promo?.funded_by === 'store' ? ' (from the store)' : o.promo?.funded_by === 'lazee' ? ' (from LazeePH)' : ''}</dt><dd>−{peso(o.discount)}</dd></div>}
              <div className="flex justify-between"><dt className="text-ink-3">Order</dt><dd className="font-mono text-xs">{o.reference}</dd></div>
            </dl>
          )}
        </section>

        {o.type === 'pabakal' && o.budget != null && o.items_total == null && ['placed', 'accepted'].includes(o.status) && (
          <div className="space-y-2 rounded-2xl border border-line p-4">
            <p className="t-body">Prices higher than you thought? Raise your budget so the rider can buy everything. They can't charge more than your budget.</p>
            <div className="grid grid-cols-3 gap-2">
              {[50, 100, 200].map((n) => <button key={n} disabled={busy} className="btn-quiet tnum" onClick={() => raiseBudget(o.budget! + n)}>+{peso(n)}</button>)}
            </div>
          </div>
        )}
        {canCancel && <button className="w-full py-2 text-sm font-semibold text-ink-3 hover:text-sos" onClick={() => setConfirm(true)}>Cancel order</button>}
      </main>

      <Modal open={confirm} onClose={() => setConfirm(false)} title="Cancel this order?">
        <p className="text-ink-2">{pad ? (o.driver ? `${o.driver.name} hasn't picked up the parcel yet, so you can still cancel. Let them know in chat.` : 'No rider has taken it yet, so you can cancel for free.') : pab ? (o.driver ? `${o.driver.name} hasn't bought anything yet, so you can still cancel for free. Let them know in chat.` : 'No rider has taken it yet, so you can cancel for free.') : `${o.merchant.name} hasn't started on it yet, so you can still cancel for free.`}</p>
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button className="btn-quiet" onClick={() => setConfirm(false)}>Keep order</button>
          <button className="btn-sos" disabled={busy} onClick={() => call('cancel', { reason: 'Cancelled by customer' })}>{busy ? <Spinner /> : 'Cancel order'}</button>
        </div>
      </Modal>
      {canChat && <Chat path={`/passenger/food/orders/${o.id}/messages`} scope="passenger" open={chatOpen} onClose={() => setChatOpen(false)}
        title={o.driver?.name ?? 'Your rider'} subtitle="Rider · closes when the order ends"
        quick={pad ? ['The parcel is ready', 'Please call when outside', 'Where are you now?'] : pab && o.status === 'accepted' ? ['Any substitute is OK', 'Please call me if out of stock', 'Please get the receipt'] : ['I am at home', 'Please call when outside', 'Where are you now?']} />}
      <Toast message={toast} onDone={onDone} />
    </div>
  )
}
