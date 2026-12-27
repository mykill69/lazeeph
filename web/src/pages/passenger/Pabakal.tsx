import { useEffect, useRef, useState } from 'react'
import { InProgressGate } from './InProgress'
import { useNavigate } from 'react-router-dom'
import MapView, { type MarkerSpec } from '../../components/Map'
import { Banner, Modal, Spinner } from '../../components/ui'
import { IconBack, IconChevronRight, IconPin, IconPlus, IconSearch, IconStore, IconX } from '../../components/icons'
import { api, newKey } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { reverseGeocode } from '../../lib/geo'
import { usePoll } from '../../lib/hooks'
import { km, peso } from '../../lib/format'
import type { DeliverTo, FoodOrder } from '../../lib/food'
import type { Me } from './Account'
import PromoField, { type AppliedPromo } from '../../components/PromoField'
import { locationSignals } from '../../lib/native'

export type Place = { name: string; address: string | null; lat: number; lng: number }
type Quote = { delivery_fee: number; buy_fee: number; distance_m: number; approximate: boolean; max_budget: number; extra_store_fee: number; extra_fee: number; max_stores: number }
export type Near = { nearby: number; nearest_m: number | null; groups: { id: number; name: string; color: string; members: number; online_nearby: number }[] }

/**
 * Pabakal: "buy it for me". Name a store and list what you want. Every free rider nearby is notified;
 * the first to accept takes the job and chats with you. You pay the receipt amount plus the fee on delivery.
 */
function PabakalForm({ deliverTo, onChangeAddress, me }: { deliverTo: DeliverTo | null; onChangeAddress: () => void; me: Me }) {
  const nav = useNavigate()
  const [store, setStore] = useState<Place | null>(null)
  const [picker, setPicker] = useState<false | 'main' | 'extra'>(false)
  const [extras, setExtras] = useState<(Place & { items: string })[]>([]) // more stores on the same trip, each with its own list; each adds a small fee
  const stops = extras.map((x) => `${x.lat},${x.lng}`).join('|')   // the quote depends on the places, not on what is typed
  const [list, setList] = useState('')
  const [note, setNote] = useState('')
  const [noteOpen, setNoteOpen] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [qErr, setQErr] = useState<string | null>(null)
  const [promo, setPromo] = useState<AppliedPromo | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const key = useRef<string | null>(null)

  const at = store ?? deliverTo
  const near = usePoll<Near>(at ? `/passenger/food/pabakal/riders?lat=${at.lat.toFixed(5)}&lng=${at.lng.toFixed(5)}` : null, 20000, 'passenger').data

  useEffect(() => {
    if (!store || !deliverTo) { setQuote(null); return }
    let alive = true
    setQErr(null)
    api<Quote>('/passenger/food/pabakal/quote', { scope: 'passenger', body: { store_lat: store.lat, store_lng: store.lng, lat: deliverTo.lat, lng: deliverTo.lng, extra_stores: extras.map(({ items: _, ...p }) => p) } })
      .then((q) => alive && setQuote(q)).catch((e) => { if (alive) { setQuote(null); setQErr(e.message) } })
    return () => { alive = false }
  }, [store?.lat, store?.lng, deliverTo?.lat, deliverTo?.lng, stops]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { key.current = null }, [list, note, store, deliverTo, promo, extras])
  const maxStores = quote?.max_stores ?? 4
  const perStore = quote?.extra_store_fee ?? 20

  const emptyStore = extras.find((x) => x.items.trim().length < 2)
  const missing = !store ? 'Choose where to buy' : !deliverTo ? 'Set your address' : list.trim().length < 3 ? (extras.length ? `Add what to buy at ${store.name}` : 'Add what to buy')
    : emptyStore ? `Add what to buy at ${emptyStore.name}` : !me.name ? 'Add your name in Account' : null

  const place = async () => {
    if (missing || !quote) return
    setBusy(true); setErr(null)
    key.current ??= newKey()
    try {
      const r = await api<{ order: FoodOrder }>('/passenger/food/pabakal', { scope: 'passenger', headers: { 'Idempotency-Key': key.current }, body: {
        store_name: store!.name, store_address: store!.address ?? undefined, store_lat: store!.lat, store_lng: store!.lng,
        request_text: list.trim(), lat: deliverTo!.lat, lng: deliverTo!.lng, address: deliverTo!.address ?? undefined,
        deliver_note: note.trim() || undefined, promo_code: promo?.code,
        extra_stores: extras.map((x) => ({ name: x.name, address: x.address ?? undefined, lat: x.lat, lng: x.lng, items: x.items.trim() })),
        ...(await locationSignals(true)) } }) // fake-GPS or rooted phones cannot order
      nav(`/ride/food/orders/${r.order.id}`, { replace: true })
    } catch (e: any) {
      setErr(e.message)
      if (e.status && e.status < 500) key.current = null
    } finally { setBusy(false) }
  }

  return (
    <div className="screen-in flex h-full flex-col bg-paper">
      <header className="flex items-center gap-3 bg-white px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))]">
        <button className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-paper active:scale-95" onClick={() => nav('/ride')} aria-label="Back"><IconBack size={22} /></button>
        <div><h1 className="text-xl font-bold leading-tight">Pabakal</h1><p className="text-sm text-ink-3">A rider buys it for you</p></div>
      </header>

      <main className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 pb-40">
        {/* Route: store → you */}
        <section className="relative rounded-2xl bg-white shadow-card">
          <span className="absolute bottom-[34px] left-[33px] top-[34px] w-px border-l-2 border-dotted border-line-2" aria-hidden />
          <button onClick={() => setPicker('main')} className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left">
            <span className="relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sky-100 text-sky-700"><IconStore size={18} /></span>
            <span className="min-w-0 flex-1">
              {store ? <><span className="block truncate font-semibold">{store.name}</span><span className="block truncate text-xs text-ink-3">{store.address ?? 'Pinned on map'}</span></>
                : <span className="block font-semibold text-sky-700">Where should we buy?</span>}
            </span>
            <IconChevronRight size={18} className="text-ink-4" />
          </button>
          {/* More stores on the same trip */}
          {extras.map((x, i) => (
            <div key={i} className="flex min-h-[56px] items-center gap-3 border-t border-line px-4 py-2.5 ml-[44px] pl-4">
              <span className="relative z-10 -ml-[44px] grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sky-100 text-sky-700"><IconStore size={18} /></span>
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{x.name}</span><span className="block truncate text-xs text-ink-3">Store {i + 2} · +{peso(perStore)}</span></span>
              <button className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-paper hover:text-ink" onClick={() => setExtras((e) => e.filter((_, j) => j !== i))} aria-label={`Remove ${x.name}`}><IconX size={18} /></button>
            </div>
          ))}
          {store && 1 + extras.length < maxStores && (
            <button onClick={() => setPicker('extra')} className="ml-[60px] flex min-h-[44px] items-center gap-1.5 border-t border-line pr-4 text-sm font-semibold text-sky-700" style={{ width: 'calc(100% - 60px)' }}>
              <IconPlus size={16} />Buy at another store too<span className="ml-auto font-normal text-ink-3">+{peso(perStore)} each</span>
            </button>
          )}
          <div className="mx-4 ml-[60px] border-t border-line" />
          <button onClick={onChangeAddress} className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left">
            <span className="relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><IconPin size={18} /></span>
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{deliverTo ? deliverTo.address ?? 'Your location' : 'Set delivery address'}</span><span className="block text-xs text-ink-3">Deliver to</span></span>
            <IconChevronRight size={18} className="text-ink-4" />
          </button>
        </section>

        {/* What to buy */}
        {/* One list per store when buying at more than one, so the rider knows what to get where. */}
        <section className="rounded-2xl bg-white p-4 shadow-card">
          <p className="font-semibold">What to buy</p>
          {extras.length > 0 && <label htmlFor="pb-list" className="mt-3 flex items-center gap-2 text-sm font-semibold"><span className="grid h-6 w-6 place-items-center rounded-full bg-sky-100 text-[11px] font-bold text-sky-700">1</span><span className="truncate">{store?.name}</span></label>}
          {!extras.length && <label htmlFor="pb-list" className="sr-only">What to buy</label>}
          <textarea id="pb-list" rows={3} className="field mt-2 min-h-[96px] py-3 leading-relaxed" maxLength={1000} value={list} onChange={(e) => setList(e.target.value)}
            placeholder={'2 pcs chicken with rice\n1 large fries'} />
          {extras.map((x, i) => (
            <div key={i}>
              <label htmlFor={`pb-list-${i}`} className="mt-4 flex items-center gap-2 text-sm font-semibold"><span className="grid h-6 w-6 place-items-center rounded-full bg-sky-100 text-[11px] font-bold text-sky-700">{i + 2}</span><span className="truncate">{x.name}</span></label>
              <textarea id={`pb-list-${i}`} rows={3} className="field mt-2 min-h-[88px] py-3 leading-relaxed" maxLength={1000} value={x.items}
                onChange={(e) => { const v = e.target.value; setExtras((all) => all.map((y, j) => (j === i ? { ...y, items: v } : y))) }}
                placeholder={`What to buy at ${x.name}`} />
            </div>
          ))}
          <p className="mt-2 text-xs text-ink-3">The rider pays first and sends you the receipt. You pay the receipt amount plus the fee on delivery. You and the rider can still change the list until the items are bought.</p>
        </section>

        <OpenToRiders near={near} />

        <section className="rounded-2xl bg-white p-4 shadow-card">
          <PromoField ctx={quote ? { type: 'pabakal', rider_group_id: null, subtotal: 0, delivery_fee: quote.delivery_fee } : null} value={promo} onChange={setPromo} />
        </section>

        {noteOpen
          ? <input autoFocus aria-label="Note to rider" className="field bg-white" maxLength={200} placeholder="Landmark, gate colour…" value={note} onChange={(e) => setNote(e.target.value)} />
          : <button className="px-1 text-sm font-semibold text-sky-700" onClick={() => setNoteOpen(true)}>+ Add a note for the rider</button>}

        {(qErr || err) && <Banner tone="error">{err ?? qErr}</Banner>}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto max-w-lg">
          <div className="mb-2.5 flex items-baseline justify-between text-sm">
            <span className="text-ink-3">Cash on delivery{quote?.extra_fee ? <> · incl. {peso(quote.extra_fee)} for {extras.length} more store{extras.length > 1 ? 's' : ''}</> : null}</span>
            <span className="tnum">{quote ? <><span className="text-ink-3">items + </span>{promo ? <><s className="text-ink-4">{peso(quote.delivery_fee)}</s> <b className="font-semibold">{peso(Math.max(0, quote.delivery_fee - promo.discount))} fee</b></> : <b className="font-semibold">{peso(quote.delivery_fee)} fee</b>}</> : <span className="text-ink-4">fee shown after you pick a store</span>}</span>
          </div>
          <button className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-sky-700 px-5 font-semibold text-white transition-colors hover:bg-sky-800 disabled:bg-sky-700/40" disabled={!!missing || !quote || busy} onClick={place}>
            {busy ? <Spinner /> : missing ?? (!quote ? 'Checking…' : 'Send to riders')}
          </button>
        </div>
      </div>
      {picker && <StorePicker near={deliverTo} title={picker === 'extra' ? `Store ${extras.length + 2}: where else should the rider buy?` : undefined} onClose={() => setPicker(false)}
        onPick={(p) => { if (picker === 'extra') setExtras((e) => [...e, { ...p, items: '' }]); else setStore(p); setPicker(false) }} />}
    </div>
  )
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} aria-pressed={on} className={`h-10 rounded-full border-2 px-4 text-[15px] font-semibold tnum transition-colors ${on ? 'border-sky-700 bg-sky-50 text-sky-800' : 'border-line text-ink-2 hover:border-line-2'}`}>{children}</button>
}

/** No rider choice: the request is open to every free rider nearby, and the first to accept gets it. */
export function OpenToRiders({ near }: { near: Near | null | undefined }) {
  return (
    <section className="flex items-start gap-3 rounded-2xl bg-white p-4 shadow-card">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sky-100 text-sky-700"><IconPin size={18} /></span>
      <div className="min-w-0">
        <p className="font-semibold">Open to all riders nearby</p>
        <p className="mt-0.5 text-sm text-ink-3">The first rider to accept takes the job and chats with you here.</p>
        <p className="mt-1.5 text-xs font-semibold text-sky-700">{!near ? 'Checking riders…' : near.nearby ? `${near.nearby} rider${near.nearby > 1 ? 's' : ''} online nearby${near.nearest_m ? ` · nearest ${km(near.nearest_m)}` : ''}` : 'All riders will be notified'}</p>
      </div>
    </section>
  )
}

/** Search a store by name, or pin it on the map (small stalls are often not on any map). */
export function StorePicker({ near, onClose, onPick, title = 'Where should the rider buy?', searchHint = 'Search a store, e.g. public market', mapHint = 'Or tap the map where the store is',
  nameLabel = 'Store or stall name', namePlaceholder = "e.g. Manang's barbecue near the plaza", cta = 'Buy from here' }: {
  near: { lat: number; lng: number } | null; onClose: () => void; onPick: (p: Place) => void
  title?: string; searchHint?: string; mapHint?: string; nameLabel?: string; namePlaceholder?: string; cta?: string
}) {
  const { city } = useConfig()
  const [q, setQ] = useState('')
  const [res, setRes] = useState<Place[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null)
  const [pinAddr, setPinAddr] = useState<string | null>(null)
  const [pinName, setPinName] = useState('')
  useEffect(() => {
    if (q.trim().length < 3) { setRes([]); setMsg(null); return }
    const t = setTimeout(async () => {
      setLoading(true)
      try { const r = await api<any>(`/geo/search?q=${encodeURIComponent(q)}&city=${city.slug}`); setRes(r.results); setMsg(r.message ?? (r.results.length ? null : 'Not found on the map. Pin it below instead.')) }
      catch { setMsg('Search is unavailable. Pin the store on the map below.') } finally { setLoading(false) }
    }, 450)
    return () => clearTimeout(t)
  }, [q, city.slug])
  useEffect(() => { if (pin) reverseGeocode(pin).then(setPinAddr) }, [pin?.lat, pin?.lng]) // eslint-disable-line react-hooks/exhaustive-deps
  const markers: MarkerSpec[] = [
    ...(near ? [{ id: 'home', kind: 'me' as const, lat: near.lat, lng: near.lng }] : []),
    ...(pin ? [{ id: 'store', kind: 'pickup-pin' as const, lat: pin.lat, lng: pin.lng }] : []),
  ]
  return (
    <Modal open onClose={onClose} title={title}>
      <div className="relative">
        <IconSearch size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
        <label htmlFor="st-q" className="sr-only">Store name</label>
        <input id="st-q" autoFocus className="field pl-11" placeholder={searchHint} value={q} onChange={(e) => { setQ(e.target.value); setPinName(e.target.value) }} />
      </div>
      {loading && <div className="py-3 text-center"><Spinner className="h-4 w-4 text-ink-3" /></div>}
      {!!res.length && (
        <ul className="mt-2 max-h-48 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {res.map((r, i) => <li key={i}><button className="w-full px-3.5 py-2.5 text-left hover:bg-paper" onClick={() => onPick({ name: r.name, address: r.address, lat: r.lat, lng: r.lng })}><span className="block truncate font-medium">{r.name}</span><span className="block truncate text-xs text-ink-3">{r.address}</span></button></li>)}
        </ul>
      )}
      {msg && <p className="mt-2 text-sm text-ink-3">{msg}</p>}
      <p className="mb-2 mt-4 text-sm font-semibold">{mapHint}</p>
      <div className="h-[220px] overflow-hidden rounded-2xl border border-line">
        <MapView styleUrl={city.map.style_url} center={near ? [near.lng, near.lat] : city.map.center} zoom={15} markers={markers} onMapClick={(lng, lat) => setPin({ lat, lng })} />
      </div>
      {pin && (
        <div className="mt-3 space-y-2">
          <label htmlFor="st-name" className="label">{nameLabel}</label>
          <input id="st-name" className="field" maxLength={120} placeholder={namePlaceholder} value={pinName} onChange={(e) => setPinName(e.target.value)} />
          {pinAddr && <p className="text-xs text-ink-3">{pinAddr}</p>}
          <button className="btn-ink w-full" disabled={pinName.trim().length < 2} onClick={() => onPick({ name: pinName.trim(), address: pinAddr, lat: pin.lat, lng: pin.lng })}>{cta}</button>
        </div>
      )}
    </Modal>
  )
}

/** An order already under way opens first; the form only when there is none, or they choose to start another. */
export default function Pabakal(props: Parameters<typeof PabakalForm>[0]) {
  return <InProgressGate type="pabakal" title="Pabakal"><PabakalForm {...props} /></InProgressGate>
}
