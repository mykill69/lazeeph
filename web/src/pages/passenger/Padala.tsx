import { useEffect, useRef, useState } from 'react'
import { InProgressGate } from './InProgress'
import { useNavigate } from 'react-router-dom'
import { Banner, Spinner } from '../../components/ui'
import { IconBack, IconChevronRight, IconParcel, IconPin } from '../../components/icons'
import PromoField, { type AppliedPromo } from '../../components/PromoField'
import { api, newKey } from '../../lib/api'
import { usePoll } from '../../lib/hooks'
import { km, peso } from '../../lib/format'
import type { DeliverTo, FoodOrder } from '../../lib/food'
import type { Me } from './Account'
import { Chip, OpenToRiders, StorePicker, type Near, type Place } from './Pabakal'
import { locationSignals } from '../../lib/native'

type Quote = { delivery_fee: number; size_fee: number; distance_m: number; approximate: boolean; max_value: number; sizes: Record<string, number> }

const SIZES: [string, string, string][] = [['small', 'Small', 'Fits in a bag: papers, keys, phone'], ['medium', 'Medium', 'Shoebox, a few kilos'], ['large', 'Large', 'Box or sack, up to what a motorbike can carry']]
const PROHIBITED = 'No cash, gadgets worth more than the limit, firearms, drugs, alcohol for minors, live animals or anything illegal.'

/**
 * Padala: a rider picks up a parcel and brings it to someone. Riders come from the local groups, first to accept
 * takes it. The receiver tells the rider a 4-digit code (sent to the sender) so the hand-over is proven.
 */
function PadalaForm({ deliverTo, me }: { deliverTo: DeliverTo | null; onChangeAddress: () => void; me: Me }) {
  const nav = useNavigate()
  const [from, setFrom] = useState<Place | null>(null)
  const [to, setTo] = useState<Place | null>(null)
  const [picker, setPicker] = useState<null | 'from' | 'to'>(null)
  const [what, setWhat] = useState('')
  const [size, setSize] = useState('small')
  const [value, setValue] = useState('')
  const [payer, setPayer] = useState<'sender' | 'receiver'>('sender')
  const [rName, setRName] = useState('')
  const [rPhone, setRPhone] = useState('')
  const [note, setNote] = useState('')
  const [promo, setPromo] = useState<AppliedPromo | null>(null)
  const [agree, setAgree] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [qErr, setQErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const key = useRef<string | null>(null)

  // Picked up from where the sender is, unless they choose another place.
  const pickup: Place | null = from ?? (deliverTo ? { name: 'My location', address: deliverTo.address, lat: deliverTo.lat, lng: deliverTo.lng } : null)
  const near = usePoll<Near>(pickup ? `/passenger/food/pabakal/riders?lat=${pickup.lat.toFixed(5)}&lng=${pickup.lng.toFixed(5)}` : null, 20000, 'passenger').data

  useEffect(() => {
    if (!pickup || !to) { setQuote(null); return }
    let alive = true
    setQErr(null)
    const t = setTimeout(() => {
      api<Quote>('/passenger/food/padala/quote', { scope: 'passenger', body: { pickup_lat: pickup.lat, pickup_lng: pickup.lng, lat: to.lat, lng: to.lng, parcel_size: size } })
        .then((q) => alive && setQuote(q)).catch((e) => { if (alive) { setQuote(null); setQErr(e.message) } })
    }, 300)
    return () => { alive = false; clearTimeout(t) }
  }, [pickup?.lat, pickup?.lng, to?.lat, to?.lng, size]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { key.current = null }, [from, to, what, size, value, payer, rName, rPhone, note, promo])

  const declared = value ? Number(value) : 0
  const fee = quote ? Math.max(0, quote.delivery_fee - (promo?.discount ?? 0)) : null
  const missing = !pickup ? 'Set the pickup point' : !to ? 'Where does it go?' : what.trim().length < 3 ? 'Describe the parcel'
    : rName.trim().length < 2 ? "Add the receiver's name" : rPhone.replace(/\D/g, '').length < 10 ? "Add the receiver's number"
    : quote && declared > quote.max_value ? `Value limit is ${peso(quote.max_value)}` : !agree ? 'Confirm the parcel is allowed' : !me.name ? 'Add your name in Account' : null

  const send = async () => {
    if (missing || !quote || !pickup || !to) return
    setBusy(true); setErr(null)
    key.current ??= newKey()
    try {
      const r = await api<{ order: FoodOrder }>('/passenger/food/padala', { scope: 'passenger', headers: { 'Idempotency-Key': key.current }, body: {
        pickup_name: pickup.name, pickup_address: pickup.address ?? undefined, pickup_lat: pickup.lat, pickup_lng: pickup.lng,
        description: what.trim(), parcel_size: size, declared_value: declared || undefined, fee_payer: payer,
        receiver_name: rName.trim(), receiver_phone: rPhone.trim(), lat: to.lat, lng: to.lng, address: to.address ?? to.name,
        deliver_note: note.trim() || undefined, promo_code: promo?.code, no_prohibited_items: agree,
        ...(await locationSignals(true)) } }) // fake-GPS or rooted phones cannot send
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
        <div><h1 className="text-xl font-bold leading-tight">Padala</h1><p className="text-sm text-ink-3">A rider brings your parcel</p></div>
      </header>

      <main className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 pb-40">
        {/* Route: pickup → receiver */}
        <section className="relative rounded-2xl bg-white shadow-card">
          <span className="absolute bottom-[34px] left-[33px] top-[34px] w-px border-l-2 border-dotted border-line-2" aria-hidden />
          <button onClick={() => setPicker('from')} className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left">
            <span className="relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-violet-100 text-violet-700"><IconParcel size={18} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-ink-3">Pick up from</span>
              <span className="block truncate font-semibold">{pickup ? (pickup.name === 'My location' ? pickup.address ?? 'My location' : pickup.name) : 'Set the pickup point'}</span>
            </span>
            <IconChevronRight size={18} className="text-ink-4" />
          </button>
          <div className="mx-4 ml-[60px] border-t border-line" />
          <button onClick={() => setPicker('to')} className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left">
            <span className="relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><IconPin size={18} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-ink-3">Deliver to</span>
              {to ? <><span className="block truncate font-semibold">{to.name}</span>{to.address && to.address !== to.name && <span className="block truncate text-xs text-ink-3">{to.address}</span>}</>
                : <span className="block font-semibold text-violet-700">Where does it go?</span>}
            </span>
            <IconChevronRight size={18} className="text-ink-4" />
          </button>
        </section>

        {/* Receiver */}
        <section className="rounded-2xl bg-white p-4 shadow-card">
          <p className="font-semibold">Receiver</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="sr-only" htmlFor="pd-rname">Receiver name</label>
            <input id="pd-rname" className="field" maxLength={80} placeholder="Full name" value={rName} onChange={(e) => setRName(e.target.value)} autoComplete="off" />
            <label className="sr-only" htmlFor="pd-rphone">Receiver mobile number</label>
            <input id="pd-rphone" className="field tnum" inputMode="tel" maxLength={16} placeholder="Mobile, e.g. 0917 123 4567" value={rPhone} onChange={(e) => setRPhone(e.target.value.replace(/[^\d+ ]/g, ''))} autoComplete="off" />
          </div>
          <p className="mt-2 text-xs text-ink-3">The rider sees this number only while the parcel is on its way.</p>
          <input aria-label="Note to rider" className="field mt-2" maxLength={200} placeholder="Landmark or note for the rider (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        </section>

        {/* Parcel */}
        <section className="rounded-2xl bg-white p-4 shadow-card">
          <label htmlFor="pd-what" className="font-semibold">What are you sending?</label>
          <input id="pd-what" className="field mt-2" maxLength={300} placeholder="e.g. documents in a brown envelope" value={what} onChange={(e) => setWhat(e.target.value)} />
          <p className="mt-4 font-semibold">Size</p>
          <div className="mt-2 grid gap-2" role="radiogroup" aria-label="Parcel size">
            {SIZES.map(([k, label, hint]) => {
              const extra = quote?.sizes?.[k]
              const on = size === k
              return (
                <button key={k} type="button" role="radio" aria-checked={on} onClick={() => setSize(k)}
                  className={`flex items-center gap-3 rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors ${on ? 'border-violet-700 bg-violet-50' : 'border-line hover:border-line-2'}`}>
                  <span className="min-w-0 flex-1"><span className="block font-semibold">{label}</span><span className="block text-xs text-ink-3">{hint}</span></span>
                  {extra != null && <span className="text-sm font-semibold text-ink-2 tnum">{extra ? `+${peso(extra)}` : 'No extra'}</span>}
                </button>
              )
            })}
          </div>
          <label htmlFor="pd-value" className="mt-4 block font-semibold">Value <span className="font-normal text-ink-3">(optional)</span></label>
          <input id="pd-value" className="field mt-2 tnum" inputMode="numeric" placeholder={quote ? `Up to ${peso(quote.max_value)}` : 'Approximate value'} value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <p className="mt-1.5 text-xs text-ink-3">Padala is for everyday items. Bring valuables yourself.</p>
        </section>

        {/* Who pays, who carries */}
        <section className="rounded-2xl bg-white p-4 shadow-card">
          <p className="font-semibold">Who pays the rider?</p>
          <div className="mt-2 flex gap-2">
            <Chip on={payer === 'sender'} onClick={() => setPayer('sender')}>I pay at pickup</Chip>
            <Chip on={payer === 'receiver'} onClick={() => setPayer('receiver')}>Receiver pays</Chip>
          </div>
        </section>
        <OpenToRiders near={near} />

        <section className="space-y-3 rounded-2xl bg-white p-4 shadow-card">
          <PromoField ctx={quote ? { type: 'padala', rider_group_id: null, subtotal: 0, delivery_fee: quote.delivery_fee } : null} value={promo} onChange={setPromo} />
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-[rgb(var(--brand))]" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span className="text-sm text-ink-2">The parcel holds nothing prohibited. <span className="text-ink-3">{PROHIBITED} The rider may refuse a parcel that looks unsafe.</span></span>
          </label>
        </section>

        {(qErr || err) && <Banner tone="error">{err ?? qErr}</Banner>}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto max-w-lg">
          <div className="mb-2.5 flex items-baseline justify-between text-sm">
            <span className="text-ink-3">Cash, {payer === 'sender' ? 'paid at pickup' : 'paid by the receiver'}</span>
            <span className="tnum">{quote ? <>{promo && <s className="mr-1.5 text-ink-4">{peso(quote.delivery_fee)}</s>}<b className="font-semibold">{peso(fee)}</b>{quote.distance_m ? <span className="text-ink-3"> · {km(quote.distance_m)}</span> : null}</> : <span className="text-ink-4">fee shown after you set both places</span>}</span>
          </div>
          <button className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-violet-700 px-5 font-semibold text-white transition-colors hover:bg-violet-800 disabled:bg-violet-700/40" disabled={!!missing || !quote || busy} onClick={send}>
            {busy ? <Spinner /> : missing ?? (!quote ? 'Checking…' : 'Send to riders')}
          </button>
        </div>
      </div>
      {picker === 'from' && <StorePicker near={deliverTo} onClose={() => setPicker(null)} onPick={(p) => { setFrom(p); setPicker(null) }}
        title="Where should the rider pick it up?" searchHint="Search a place" mapHint="Or tap the map where the parcel is" nameLabel="Place name" namePlaceholder="e.g. my house, the green gate" cta="Pick up here" />}
      {picker === 'to' && <StorePicker near={pickup} onClose={() => setPicker(null)} onPick={(p) => { setTo(p); setPicker(null) }}
        title="Where does the parcel go?" searchHint="Search a place" mapHint="Or tap the map where the receiver is" nameLabel="Place name" namePlaceholder="e.g. Tita Lorna's house, near the chapel" cta="Deliver here" />}
    </div>
  )
}

/** An order already under way opens first; the form only when there is none, or they choose to start another. */
export default function Padala(props: Parameters<typeof PadalaForm>[0]) {
  return <InProgressGate type="padala" title="Padala"><PadalaForm {...props} /></InProgressGate>
}
