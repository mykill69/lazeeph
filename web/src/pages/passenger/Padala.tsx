import { useEffect, useRef, useState } from 'react'
import { InProgressGate } from './InProgress'
import { useNavigate } from 'react-router-dom'
import { Banner, Spinner } from '../../components/ui'
import { IconBike, IconBowl, IconBox, IconFile, IconPill, IconPin, IconTag } from '../../components/icons'
import { ArtParcel } from '../../components/illustrations'
import PromoField, { type AppliedPromo } from '../../components/PromoField'
import { api, newKey } from '../../lib/api'
import { usePoll } from '../../lib/hooks'
import { km, peso } from '../../lib/format'
import type { DeliverTo, FoodOrder } from '../../lib/food'
import type { Me } from './Account'
import { Chip, OpenToRiders, StorePicker, type Near, type Place } from './Pabakal'
import { locationSignals } from '../../lib/native'
import { FareBar, IconChips, RouteRow, ServiceHero, SizePicker, useScrolled } from '../../components/screen'

type Quote = { delivery_fee: number; size_fee: number; distance_m: number; approximate: boolean; max_value: number; sizes: Record<string, number>; max_kg?: Record<string, number> }

const SIZES: [string, string, string][] = [['small', 'Small', 'papers, keys, phone'], ['medium', 'Medium', 'shoebox, groceries'], ['large', 'Large', 'box or small sack']]
/** Heaviest parcel per size until the quote brings the city's own limits (the super admin sets them). */
const DEFAULT_KG: Record<string, number> = { small: 3, medium: 6, large: 10 }
type ItemType = 'docs' | 'food' | 'clothes' | 'medicine' | 'other'
const TYPES: { value: ItemType; icon: React.ReactNode; text: string }[] = [
  { value: 'docs', icon: <IconFile size={16} />, text: 'Documents' }, { value: 'food', icon: <IconBowl size={16} />, text: 'Food' },
  { value: 'clothes', icon: <IconTag size={16} />, text: 'Clothes' }, { value: 'medicine', icon: <IconPill size={16} />, text: 'Medicine' },
  { value: 'other', icon: <IconBox size={16} />, text: 'Other' },
]
const PROHIBITED = 'Nothing over 10 kg. No LPG or gas tanks, fuel, cash, gadgets worth more than the limit, firearms, drugs, alcohol for minors, live animals or anything illegal.'

/**
 * Padala: a rider picks up a parcel and brings it to someone. The first nearby rider to accept
 * takes it. The receiver tells the rider a 4-digit code (sent to the sender) so the hand-over is proven.
 */
function PadalaForm({ deliverTo, me }: { deliverTo: DeliverTo | null; onChangeAddress: () => void; me: Me }) {
  const nav = useNavigate()
  const [from, setFrom] = useState<Place | null>(null)
  const [to, setTo] = useState<Place | null>(null)
  const [picker, setPicker] = useState<null | 'from' | 'to'>(null)
  const [what, setWhat] = useState('')
  const [type, setType] = useState<ItemType | null>(null)
  const [size, setSize] = useState('small')
  const [value, setValue] = useState('')
  const [kg, setKg] = useState('')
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
  const { ref: scroller, scrolled } = useScrolled(150)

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
  useEffect(() => { key.current = null }, [from, to, what, size, kg, value, payer, rName, rPhone, note, promo])

  const declared = value ? Number(value) : 0
  const maxKg = (k: string) => quote?.max_kg?.[k] ?? DEFAULT_KG[k]
  const heaviest = Math.max(...SIZES.map(([k]) => maxKg(k)))
  const weight = kg ? Number(kg) : 0
  const fee = quote ? Math.max(0, quote.delivery_fee - (promo?.discount ?? 0)) : null
  const missing = !pickup ? 'Set the pickup point' : !to ? 'Where does it go?' : what.trim().length < 3 ? 'Describe the parcel'
    : !(weight > 0) ? 'How heavy is it?' : weight > heaviest ? `Padala is up to ${heaviest} kg. Book a Sakay tricycle instead`
    : weight > maxKg(size) ? 'Too heavy for this size. Pick a bigger one'
    : rName.trim().length < 2 ? "Add the receiver's name" : rPhone.replace(/\D/g, '').length < 10 ? "Add the receiver's number"
    : quote && declared > quote.max_value ? `Value limit is ${peso(quote.max_value)}` : !agree ? 'Confirm the parcel is allowed' : !me.name ? 'Add your name in Account' : null

  const send = async () => {
    if (missing || !quote || !pickup || !to) return
    setBusy(true); setErr(null)
    key.current ??= newKey()
    try {
      const r = await api<{ order: FoodOrder }>('/passenger/food/padala', { scope: 'passenger', headers: { 'Idempotency-Key': key.current }, body: {
        pickup_name: pickup.name, pickup_address: pickup.address ?? undefined, pickup_lat: pickup.lat, pickup_lng: pickup.lng,
        description: what.trim(), parcel_size: size, weight_kg: weight, declared_value: declared || undefined, fee_payer: payer,
        receiver_name: rName.trim(), receiver_phone: rPhone.trim(), lat: to.lat, lng: to.lng, address: to.address ?? to.name,
        deliver_note: note.trim() || undefined, promo_code: promo?.code, no_prohibited_items: agree,
        ...(await locationSignals(true)) } }) // fake-GPS or rooted phones cannot send
      nav(`/ride/food/orders/${r.order.id}`, { replace: true })
    } catch (e: any) {
      setErr(e.message)
      if (e.status && e.status < 500) key.current = null
    } finally { setBusy(false) }
  }

  const first = me.name?.split(' ')[0]
  const pickType = (t: ItemType) => {
    const label = TYPES.find((x) => x.value === t)!.text
    setType(t)
    if (!what.trim() || TYPES.some((x) => x.text === what.trim())) setWhat(label)
  }
  const sizeName = SIZES.find(([k]) => k === size)?.[1] ?? ''

  return (
    <div className="screen-in flex h-full flex-col bg-paper">
      <main ref={scroller as React.RefObject<HTMLElement>} className="min-h-0 flex-1 overflow-y-auto pb-64">
        <ServiceHero title="Padala" onBack={() => nav('/ride')} scrolled={scrolled} line={<>Ready to send something{first ? `, ${first}` : ''}?</>} art={<ArtParcel size={120} />} />
        <div className="relative -mt-12 space-y-3 px-4">
        {/* Route: pickup → receiver */}
        <section className="overflow-hidden rounded-[24px] bg-white shadow-card">
          <RouteRow line="down" icon={<span className="h-3 w-3 rounded-full bg-brand ring-4 ring-brand/20" />} label="Pick up from" onClick={() => setPicker('from')}
            title={pickup ? (pickup.name === 'My location' ? pickup.address ?? 'My location' : pickup.name) : 'Set the pickup point'} placeholder={!pickup} />
          <RouteRow line="up" divider icon={<IconPin size={18} />} label="Deliver to" onClick={() => setPicker('to')}
            title={to ? to.name : 'Where to send?'} sub={to?.address && to.address !== to.name ? to.address : undefined} placeholder={!to} />
        </section>

        {/* Parcel */}
        <section className="rounded-[24px] bg-white p-4 shadow-card">
          <p className="t-headline">Package info</p>
          <p className="mt-3 label">Item type</p>
          <IconChips label="Item type" value={type} onChange={pickType} options={TYPES} />
          <label htmlFor="pd-what" className="mt-4 block label">Describe it</label>
          <input id="pd-what" className="field" maxLength={300} placeholder="e.g. documents in a brown envelope" value={what} onChange={(e) => setWhat(e.target.value)} />
          <div className="mt-4 flex items-baseline justify-between"><p className="label !mb-0">Size</p><p className="t-caption text-ink-3">Up to {maxKg(size)} kg: {SIZES.find(([k]) => k === size)?.[2]}</p></div>
          <div className="mt-3">
            <SizePicker label="Parcel size" value={size} onChange={setSize} options={SIZES.map(([k, label]) => {
              const extra = quote?.sizes?.[k]
              return { value: k, letter: label[0], caption: extra != null ? (extra ? `+${peso(extra)}` : label) : label }
            })} />
          </div>
          <label htmlFor="pd-kg" className="mt-4 block label">About how heavy? <span className="font-normal text-ink-3">(kg)</span></label>
          <input id="pd-kg" className="field tnum" inputMode="decimal" placeholder={`Up to ${maxKg(size)} kg`} value={kg}
            onChange={(e) => setKg(e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 5))} />
          <label htmlFor="pd-value" className="mt-4 block label">Value <span className="font-normal text-ink-3">(optional)</span></label>
          <input id="pd-value" className="field tnum" inputMode="numeric" placeholder={quote ? `Up to ${peso(quote.max_value)}` : 'Approximate value'} value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <p className="mt-2 t-caption text-ink-3">Padala is for everyday items. Bring valuables yourself.</p>
        </section>

        {/* Receiver */}
        <section className="rounded-[24px] bg-white p-4 shadow-card">
          <p className="t-headline">Receiver</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="sr-only" htmlFor="pd-rname">Receiver name</label>
            <input id="pd-rname" className="field" maxLength={80} placeholder="Full name" value={rName} onChange={(e) => setRName(e.target.value)} autoComplete="off" />
            <label className="sr-only" htmlFor="pd-rphone">Receiver mobile number</label>
            <input id="pd-rphone" className="field tnum" inputMode="tel" maxLength={16} placeholder="Mobile, e.g. 0917 123 4567" value={rPhone} onChange={(e) => setRPhone(e.target.value.replace(/[^\d+ ]/g, ''))} autoComplete="off" />
            <input aria-label="Note to rider" className="field sm:col-span-2" maxLength={200} placeholder="Landmark or note for the rider (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <p className="mt-2 t-caption text-ink-3">The rider sees this number only while the parcel is on its way.</p>
          <p className="mt-4 label">Who pays the rider?</p>
          <div className="grid grid-cols-2 gap-2">
            <Chip on={payer === 'sender'} onClick={() => setPayer('sender')}>I pay at pickup</Chip>
            <Chip on={payer === 'receiver'} onClick={() => setPayer('receiver')}>Receiver pays</Chip>
          </div>
        </section>

        <OpenToRiders near={near} />

        <section className="space-y-3 rounded-[24px] bg-white p-4 shadow-card">
          <PromoField ctx={quote ? { type: 'padala', subtotal: 0, delivery_fee: quote.delivery_fee } : null} value={promo} onChange={setPromo} />
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-[rgb(var(--brand))]" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span className="text-sm text-ink-2">The parcel holds nothing prohibited. <span className="text-ink-3">{PROHIBITED} The rider may refuse a parcel that looks unsafe.</span></span>
          </label>
        </section>

        {(qErr || err) && <Banner tone="error">{err ?? qErr}</Banner>}
        </div>
      </main>

      <FareBar strip={<>Cash · {payer === 'sender' ? 'you pay at pickup' : 'the receiver pays'}{quote?.distance_m ? <span className="ml-auto tnum">{km(quote.distance_m)}</span> : null}</>}
        icon={<IconBike size={22} />} title={`Padala · ${sizeName}`} sub="The nearest free rider takes it"
        price={quote ? peso(fee) : <span className="t-body text-ink-4">—</span>} was={quote && promo ? peso(quote.delivery_fee) : undefined}>
        <button className="btn-brand w-full" disabled={!!missing || !quote || busy} onClick={send}>
          {busy ? <Spinner /> : missing ?? (!quote ? 'Checking…' : 'Send to riders')}
        </button>
      </FareBar>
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
