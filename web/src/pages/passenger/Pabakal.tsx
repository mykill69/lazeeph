import { useEffect, useRef, useState } from 'react'
import { InProgressGate } from './InProgress'
import { useNavigate, useSearchParams } from 'react-router-dom'
import MapView, { type MarkerSpec } from '../../components/Map'
import { Banner, Modal, Spinner } from '../../components/ui'
import { IconBasket, IconChevronRight, IconList, IconPin, IconPlus, IconSearch, IconStore, IconX } from '../../components/icons'
import { ArtShopping } from '../../components/illustrations'
import { api, newKey } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { reverseGeocode } from '../../lib/geo'
import { usePoll } from '../../lib/hooks'
import { km, peso } from '../../lib/format'
import type { DeliverTo, FoodOrder } from '../../lib/food'
import type { Me } from './Account'
import PromoField, { type AppliedPromo } from '../../components/PromoField'
import { locationSignals } from '../../lib/native'
import ItemRows, { BulletLines } from '../../components/ItemRows'
import { itemLine, type List } from '../../lib/ilista'
import { FareBar, RouteRow, ServiceHero, useScrolled } from '../../components/screen'

export type Place = { name: string; address: string | null; lat: number; lng: number }
type Quote = { delivery_fee: number; distance_m: number; approximate: boolean; max_budget: number; extra_store_fee: number; extra_fee: number; max_stores: number }
export type Near = { nearby: number; nearest_m: number | null }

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
  const { ref: scroller, scrolled } = useScrolled(150)

  // iLista: a shopping list saved "for later" is offered here when its time comes (or when its reminder was tapped).
  // Nothing is filled in until the user allows it, and nothing is ordered until they tap "Send to riders".
  const [params, setParams] = useSearchParams()
  const [lists, setLists] = useState<List[]>([])
  const [offer, setOffer] = useState<List | null>(null)
  const [fromList, setFromList] = useState<List | null>(null)
  const [pickList, setPickList] = useState(false)
  useEffect(() => {
    let alive = true
    api<{ lists: List[] }>('/passenger/ilista/lists/for-pabakal', { scope: 'passenger' }).then((r) => {
      if (!alive) return
      setLists(r.lists)
      const want = Number(params.get('list')) || null
      setOffer(r.lists.find((l) => l.id === want) ?? r.lists.find((l) => l.due) ?? null)
    }).catch(() => {})
    return () => { alive = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const applyList = (l: List) => {
    setList((l.items ?? []).filter((i) => !i.done).map(itemLine).join('\n').slice(0, 1000))
    if (l.store && !store) setStore(l.store)
    setFromList(l); setOffer(null); setPickList(false)
    if (params.get('list')) setParams({}, { replace: true })
  }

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
  const perStore = quote?.extra_store_fee ?? 15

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
      if (fromList) api(`/passenger/ilista/lists/${fromList.id}/used`, { scope: 'passenger', body: { order_id: r.order.id } }).catch(() => {})
      nav(`/ride/food/orders/${r.order.id}`, { replace: true })
    } catch (e: any) {
      setErr(e.message)
      if (e.status && e.status < 500) key.current = null
    } finally { setBusy(false) }
  }

  const first = me.name?.split(' ')[0]
  const storeCount = (store ? 1 : 0) + extras.length

  return (
    <div className="screen-in flex h-full flex-col bg-paper">
      <main ref={scroller as React.RefObject<HTMLElement>} className="min-h-0 flex-1 overflow-y-auto pb-64">
        <ServiceHero title="Pabakal" onBack={() => nav('/ride')} scrolled={scrolled} line={<>What should we buy for you{first ? `, ${first}` : ''}?</>} art={<ArtShopping size={120} />} />
        <div className="relative -mt-12 space-y-3 px-4">
        {/* Route: store(s) → you */}
        <section className="overflow-hidden rounded-[24px] bg-white shadow-card">
          <RouteRow line="down" icon={<IconStore size={18} />} label={extras.length ? 'Store 1' : 'Buy from'} onClick={() => setPicker('main')}
            title={store ? store.name : 'Where should we buy?'} sub={store ? store.address ?? 'Pinned on map' : undefined} placeholder={!store} />
          {extras.map((x, i) => (
            <RouteRow key={i} line="both" divider icon={<IconStore size={18} />} label={`Store ${i + 2} · +${peso(perStore)}`} title={x.name}
              trailing={<button className="tap-44 relative grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-paper hover:text-ink" onClick={() => setExtras((e) => e.filter((_, j) => j !== i))} aria-label={`Remove ${x.name}`}><IconX size={18} /></button>} />
          ))}
          {store && 1 + extras.length < maxStores && (
            <RouteRow line="both" divider icon={<IconPlus size={18} />} title="Buy at another store too" placeholder onClick={() => setPicker('extra')}
              trailing={<span className="shrink-0 t-caption text-ink-3">+{peso(perStore)} each</span>} />
          )}
          <RouteRow line="up" divider icon={<IconPin size={18} />} label="Deliver to" onClick={onChangeAddress}
            title={deliverTo ? deliverTo.address ?? 'Your location' : 'Set delivery address'} placeholder={!deliverTo} />
        </section>

        {offer && (
          <section className="rounded-[24px] bg-brand-50 p-4 ring-1 ring-inset ring-brand/15" aria-label="Your iLista list">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-white text-brand-700"><IconList size={20} /></span>
              <div className="min-w-0">
                <p className="font-semibold">{offer.due ? 'Your list is ready to buy' : 'Use your iLista list?'}</p>
                <p className="text-sm text-ink-3">{offer.name} · {offer.items?.length ?? 0} item{offer.items?.length === 1 ? '' : 's'}{offer.store ? ` from ${offer.store.name}` : ''}</p>
              </div>
            </div>
            <BulletLines className="mt-3" text={(offer.items ?? []).slice(0, 4).map(itemLine).join('\n')} />
            {(offer.items?.length ?? 0) > 4 && <p className="mt-1 text-sm text-ink-3">and {(offer.items?.length ?? 0) - 4} more</p>}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button className="btn-ghost" onClick={() => { setOffer(null); if (params.get('list')) setParams({}, { replace: true }) }}>Not now</button>
              <button className="btn-brand" onClick={() => applyList(offer)}>Allow, use it</button>
            </div>
          </section>
        )}

        {/* What to buy */}
        {/* One list per store when buying at more than one, so the rider knows what to get where. */}
        <section className="rounded-[24px] bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <p className="t-headline">Shopping list</p>
            {!offer && lists.length > 0 && <button className="flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-brand-700" onClick={() => setPickList(true)}><IconList size={16} />From iLista</button>}
          </div>
          {fromList && <p className="mt-1 text-sm text-ink-3">Filled from your list “{fromList.name}”. Change anything before you send.</p>}
          {extras.length > 0 && <p className="mt-3 flex items-center gap-2 text-sm font-semibold"><span className="grid h-6 w-6 place-items-center rounded-full bg-brand-50 t-caption font-semibold text-brand-700">1</span><span className="truncate">{store?.name}</span></p>}
          <div className="mt-2"><ItemRows id="pb-list" label={extras.length ? `What to buy at ${store?.name}` : 'What to buy'} value={list} onChange={setList} /></div>
          {extras.map((x, i) => (
            <div key={i}>
              <p className="mt-4 flex items-center gap-2 text-sm font-semibold"><span className="grid h-6 w-6 place-items-center rounded-full bg-brand-50 t-caption font-semibold text-brand-700">{i + 2}</span><span className="truncate">{x.name}</span></p>
              <div className="mt-2"><ItemRows id={`pb-list-${i}`} label={`What to buy at ${x.name}`} placeholder={`What to buy at ${x.name}`} value={x.items}
                onChange={(v) => setExtras((all) => all.map((y, j) => (j === i ? { ...y, items: v } : y)))} /></div>
            </div>
          ))}
          <p className="mt-2 text-xs text-ink-3">The rider pays first and sends you the receipt. You pay the receipt amount plus the fee on delivery. You and the rider can still change the list until the items are bought.</p>
        </section>

        <OpenToRiders near={near} />

        <section className="rounded-[24px] bg-white p-4 shadow-card">
          <PromoField ctx={quote ? { type: 'pabakal', subtotal: 0, delivery_fee: quote.delivery_fee } : null} value={promo} onChange={setPromo} />
        </section>

        {noteOpen
          ? <input autoFocus aria-label="Note to rider" className="field bg-white" maxLength={200} placeholder="Landmark, gate colour…" value={note} onChange={(e) => setNote(e.target.value)} />
          : <button className="flex min-h-[44px] items-center gap-2 t-body font-semibold text-brand-700" onClick={() => setNoteOpen(true)}><IconPlus size={18} />Add a note for the rider</button>}

        {(qErr || err) && <Banner tone="error">{err ?? qErr}</Banner>}
        </div>
      </main>

      <FareBar strip={<>Cash on delivery · receipt + fee{quote?.distance_m ? <span className="ml-auto tnum">{km(quote.distance_m)}</span> : null}</>}
        icon={<IconBasket size={22} />} title={`Pabakal${storeCount > 1 ? ` · ${storeCount} stores` : ''}`}
        sub={quote?.extra_fee ? `Fee incl. ${peso(quote.extra_fee)} for ${extras.length} more store${extras.length > 1 ? 's' : ''}` : 'Rider fee, items paid as on the receipt'}
        price={quote ? peso(promo ? Math.max(0, quote.delivery_fee - promo.discount) : quote.delivery_fee) : <span className="t-body text-ink-4">—</span>}
        was={quote && promo ? peso(quote.delivery_fee) : undefined}>
        <button className="btn-brand w-full" disabled={!!missing || !quote || busy} onClick={place}>
          {busy ? <Spinner /> : missing ?? (!quote ? 'Checking…' : 'Send to riders')}
        </button>
      </FareBar>
      <Modal open={pickList} onClose={() => setPickList(false)} title="Use a list from iLista">
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
          {lists.map((l) => (
            <li key={l.id}>
              <button className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper" onClick={() => applyList(l)}>
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{l.name}</span>
                  <span className="block truncate text-sm text-ink-3">{l.items?.length ?? 0} to buy{l.store ? ` · ${l.store.name}` : ''}</span></span>
                <IconChevronRight size={18} className="text-ink-4" />
              </button>
            </li>
          ))}
        </ul>
      </Modal>
      {picker && <StorePicker near={deliverTo} title={picker === 'extra' ? `Store ${extras.length + 2}: where else should the rider buy?` : undefined} onClose={() => setPicker(false)}
        onPick={(p) => { if (picker === 'extra') setExtras((e) => [...e, { ...p, items: '' }]); else setStore(p); setPicker(false) }} />}
    </div>
  )
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} aria-pressed={on} className={`min-h-[44px] rounded-2xl px-4 t-body font-semibold tnum transition-colors ${on ? 'bg-brand-700 text-white' : 'bg-ink/[0.06] text-ink hover:bg-ink/10'}`}>{children}</button>
}

/** No rider choice: the request is open to every free rider nearby, and the first to accept gets it. */
export function OpenToRiders({ near }: { near: Near | null | undefined }) {
  return (
    <section className="flex items-start gap-3 rounded-[24px] bg-white p-4 shadow-card">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><IconPin size={18} /></span>
      <div className="min-w-0">
        <p className="font-semibold">Open to all riders nearby</p>
        <p className="mt-0.5 text-sm text-ink-3">The first rider to accept takes the job and chats with you here.</p>
        <p className="mt-2 t-caption font-semibold text-brand-700">{!near ? 'Checking riders…' : near.nearby ? `${near.nearby} rider${near.nearby > 1 ? 's' : ''} online nearby${near.nearest_m ? ` · nearest ${km(near.nearest_m)}` : ''}` : 'All riders will be notified'}</p>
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
          {res.map((r, i) => <li key={i}><button className="w-full px-4 py-2.5 text-left hover:bg-paper" onClick={() => onPick({ name: r.name, address: r.address, lat: r.lat, lng: r.lng })}><span className="block truncate font-medium">{r.name}</span><span className="block truncate text-xs text-ink-3">{r.address}</span></button></li>)}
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
