import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import MapView, { type MarkerSpec } from '../../components/Map'
import { Modal } from '../../components/ui'
import { privateImage } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { ago, peso } from '../../lib/format'
import type { FoodOrder, MerchantCard } from '../../lib/food'
import { ErrorNote, Loading, PageHead, Pill, Stat, act, apost, change, swap, useLoad, usePatch, toast } from './aui'
import DataTable, { type Col } from './DataTable'

const money = (n: number) => `₱${Math.round(n).toLocaleString()}`

// ---------------------------------------------------------------- Overview

type Overview = {
  food: { open: number; waiting_rider: number; riders_online: number; riders_pending: number; today: number; delivered_30d: number; gmv_30d: number; merchants: number; merchants_open: number }
  ads: { live: number; impressions_30d: number; clicks_30d: number; revenue_paid: number; revenue_unpaid: number }
}

export function BusinessOverview() {
  const nav = useNavigate()
  const { data, error } = useLoad<Overview>('/admin/commerce/overview')
  if (error) return <ErrorNote error={error} />
  if (!data) return <Loading />
  const { food, ads } = data
  const ctr = ads.impressions_30d ? ((ads.clicks_30d / ads.impressions_30d) * 100).toFixed(1) + '%' : '—'
  return (
    <>
      <PageHead title="Business overview" subtitle="Kaon food delivery and advertising" />
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-eyebrow text-console-mute">Kaon</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Orders in progress" value={food.open} live={food.open > 0} onClick={() => nav('/admin/food-orders')} />
        <Stat label="Waiting for a rider" value={food.waiting_rider} tone={food.waiting_rider > 0 ? 'red' : undefined} onClick={() => nav('/admin/food-orders')} />
        <Stat label="Orders today" value={food.today} />
        <Stat label="Riders online" value={food.riders_online} live={food.riders_online > 0} onClick={() => nav('/admin/riders')} />
        <Stat label="Rider applications" value={food.riders_pending} tone={food.riders_pending > 0 ? 'red' : undefined} sub="waiting for ID check" onClick={() => nav('/admin/riders')} />
        <Stat label="Stores open now" value={`${food.merchants_open}/${food.merchants}`} onClick={() => nav('/admin/merchants')} />
        <Stat label="Delivered, last 30 days" value={food.delivered_30d} />
        <Stat label="Food sales, last 30 days" value={money(food.gmv_30d)} sub="incl. delivery fees, paid in cash to riders" />
      </div>
      <h2 className="mb-2 mt-7 text-xs font-semibold uppercase tracking-eyebrow text-console-mute">Advertising</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ad revenue collected" value={money(ads.revenue_paid)} onClick={() => nav('/admin/ads')} />
        <Stat label="Booked, not yet paid" value={money(ads.revenue_unpaid)} onClick={() => nav('/admin/ads')} />
        <Stat label="Impressions, 30 days" value={ads.impressions_30d.toLocaleString()} sub={`${ads.clicks_30d.toLocaleString()} taps · ${ctr} tap rate`} />
        <Stat label="Ads running" value={ads.live} onClick={() => nav('/admin/ads')} />
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Stores

type AdminMerchant = MerchantCard & { status: string; phone: string | null; orders_count: number; open_orders: number; owner: { name: string; phone: string } | null }

const merchantCols = (setStatus: (m: AdminMerchant, status: string) => void): Col<AdminMerchant>[] => [
  { key: 'store', label: 'Store', sort: (m) => m.name, text: (m) => `${m.name} ${m.store_type ?? ''} ${m.category} ${m.address}`,
    render: (m) => <div className="flex items-center gap-3"><span className="h-8 w-8 shrink-0 rounded-lg" style={{ background: m.brand_color }} /><div><p className="font-semibold text-white">{m.name}</p><p className="text-xs text-console-mute">{m.store_type && m.store_type !== 'food' ? <span className="font-semibold text-console-text">{m.store_type === 'pharmacy' ? 'Pharmacy' : 'Grocery'} · </span> : null}{m.category} · {m.address}</p></div></div> },
  { key: 'owner', label: 'Owner (Store app login)', sort: (m) => m.owner?.name, text: (m) => m.owner ? `${m.owner.name} ${m.owner.phone}` : '',
    render: (m) => m.owner ? <><p>{m.owner.name}</p><p className="font-mono text-xs text-console-mute">{m.owner.phone}</p></> : '—' },
  { key: 'status', label: 'Status', sort: (m) => (m.status === 'active' ? (m.is_open ? 'Open' : 'Closed') : 'Suspended'),
    render: (m) => m.status === 'active' ? <Pill tone={m.is_open ? 'green' : 'slate'}>{m.is_open ? 'Open' : 'Closed'}</Pill> : <Pill tone="amber">Suspended</Pill> },
  { key: 'orders', label: 'Orders', sort: (m) => m.orders_count, className: 'tabular-nums',
    render: (m) => <>{m.orders_count}{m.open_orders > 0 && <span className="ml-2 text-xs text-console-mute">{m.open_orders} open</span>}</> },
  { key: 'rating', label: 'Rating', sort: (m) => (m.rating_count ? m.rating_avg : null), className: 'tabular-nums',
    render: (m) => m.rating_count ? `${m.rating_avg.toFixed(1)} (${m.rating_count})` : '—' },
  { key: 'act', label: '', align: 'right',
    render: (m) => m.status === 'active'
      ? <button className="c-btn-ghost" onClick={() => setStatus(m, 'suspended')}>Suspend</button>
      : <button className="c-btn-ghost" onClick={() => setStatus(m, 'active')}>Reactivate</button> },
]

export function Merchants() {
  const { data, error, reload, setData } = useLoad<{ merchants: AdminMerchant[] }>('/admin/merchants')
  const [adding, setAdding] = useState(false)
  const setStatus = async (m: AdminMerchant, status: string) => {
    if (status === 'suspended' && !confirm(`Suspend ${m.name}? It disappears from Kaon and the owner can't take orders.`)) return
    void act(() => apost(`/admin/merchants/${m.id}`, { status }, 'PATCH'), { done: status === 'suspended' ? `${m.name} suspended` : `${m.name} is active again`,
      apply: () => change(setData, (d) => ({ ...d, merchants: swap(d.merchants, m.id, { status } as Partial<AdminMerchant>) })), after: reload })
  }
  return (
    <>
      <PageHead title="Stores" subtitle="Restaurants and shops selling on Kaon" actions={<button className="c-btn-primary" onClick={() => setAdding(true)}>Add store</button>} />
      <ErrorNote error={error} />
      <DataTable<AdminMerchant> title="Stores" rows={data?.merchants ?? null} rowKey={(m) => m.id} columns={merchantCols(setStatus)}
        searchPlaceholder="Search store, owner, phone" defaultSort={{ k: 'store', dir: 'asc' }} />
      {adding && <AddStore onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload() }} />}
    </>
  )
}

const CATEGORIES = ['Filipino', 'Grill', 'Bakery', 'Coffee', 'Noodles', 'Desserts', 'Fast food', 'Seafood', 'Snacks', 'Drinks', 'Groceries', 'Sari-sari store', 'Supermarket', 'Market produce', 'Pharmacy', 'Drugstore']
const COLORS = ['#15803D', '#B45309', '#C2410C', '#A16207', '#0F766E', '#7C3AED', '#BE123C', '#1D4ED8', '#3F3F46']

function AddStore({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { city } = useConfig()
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null)
  const [color, setColor] = useState(COLORS[0])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const markers: MarkerSpec[] = pin ? [{ id: 'pin', lat: pin.lat, lng: pin.lng, kind: 'pickup-pin' }] : []
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null)
    if (!pin) { setErr('Click the map to place the store.'); return }
    setBusy(true)
    const body = { ...Object.fromEntries([...new FormData(e.currentTarget).entries()].filter(([, v]) => v !== '')), lat: pin.lat, lng: pin.lng, brand_color: color }
    try { await apost('/admin/merchants', body); toast.ok('Store added'); onSaved() } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const field = (n: string, l: string, req = false, ph = '') => (
    <div><label htmlFor={`m-${n}`} className="mb-1 block text-console-mute">{l}</label><input id={`m-${n}`} name={n} required={req} placeholder={ph} className="c-field" autoComplete="off" /></div>
  )
  return (
    <Modal open onClose={onClose} title="Add store" dark>
      <form onSubmit={save} className="space-y-3 text-sm">
        {field('name', 'Store name', true)}
        <div><label htmlFor="m-type" className="mb-1 block text-console-mute">Kind of store</label>
          <select id="m-type" name="store_type" className="c-field" defaultValue="food">
            <option value="food">Food (Kaon)</option><option value="grocery">Grocery</option><option value="pharmacy">Pharmacy (can sell Rx medicines)</option>
          </select></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label htmlFor="m-cat" className="mb-1 block text-console-mute">Category</label><input id="m-cat" name="category" list="m-cats" required className="c-field" /><datalist id="m-cats">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist></div>
          {field('prep_minutes', 'Usual prep (min)', false, '20')}
        </div>
        {field('tagline', 'Tagline', false, 'e.g. Home-cooked ulam, rice all day')}
        {field('address', 'Address', true)}
        <div>
          <p className="mb-1 text-console-mute">Location: click the map</p>
          <div className="h-[200px] overflow-hidden rounded-xl border border-console-line">
            <MapView dark controls={false} styleUrl={city.map.dark_style_url} center={pin ? [pin.lng, pin.lat] : city.map.center} zoom={15} markers={markers} onMapClick={(lng, lat) => setPin({ lat, lng })} />
          </div>
        </div>
        <div><p className="mb-1 text-console-mute">Cover colour (until they upload a photo)</p>
          <div className="flex flex-wrap gap-2">{COLORS.map((c) => <button type="button" key={c} onClick={() => setColor(c)} aria-label={c} className={`h-8 w-8 rounded-lg ring-offset-2 ring-offset-console-panel ${color === c ? 'ring-2 ring-white' : ''}`} style={{ background: c }} />)}</div></div>
        <div className="grid grid-cols-2 gap-3 border-t border-console-line pt-3">
          {field('owner_name', 'Owner name', true)}
          {field('owner_phone', 'Owner mobile (Store app login)', true, '09XX XXX XXXX')}
        </div>
        {field('phone', 'Store phone (if different)')}
        <p className="text-xs text-console-mute">The owner signs in to the Store app at /store with this mobile number. The store starts as Closed until they open it.</p>
        <ErrorNote error={err} />
        <button className="c-btn-primary w-full" disabled={busy}>Create store</button>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------- Food orders

const FOOD_TONE: Record<string, string> = { placed: 'amber', accepted: 'violet', ready: 'sky', picked_up: 'violet', delivered: 'green', rejected: 'red', cancelled: 'slate', expired: 'slate' }

const FOOD_VIEWS = { open: 'In progress', problem: 'Declined / cancelled', all: 'All' } as const

export function FoodOrders() {
  const [view, setView] = useState<keyof typeof FOOD_VIEWS>('open')
  const [n, setN] = useState(0)
  const reload = () => setN((x) => x + 1)
  const rows = usePatch<FoodOrder>((o) => o.id)
  const cancel = async (o: FoodOrder) => {
    const reason = prompt(`Cancel ${o.reference}? Reason shown to the customer and the store:`)
    if (!reason) return
    void act(() => apost(`/admin/food-orders/${o.id}/cancel`, { reason }), { done: `${o.reference} cancelled`,
      apply: () => rows.set(o, { status: 'cancelled', status_label: 'Cancelled', cancel_reason: reason } as Partial<FoodOrder>), after: reload })
  }
  // The courier vanished after pickup and the customer says they got it: close the job (the fee is still recorded).
  const deliver = async (o: FoodOrder) => {
    const reason = prompt(`Mark ${o.reference} as delivered? Only when the customer confirms they received it. Note (e.g. "customer confirmed by phone"):`)
    if (!reason) return
    void act(() => apost(`/admin/food-orders/${o.id}/deliver`, { reason }), { done: `${o.reference} marked delivered`,
      apply: () => rows.set(o, { status: 'delivered', status_label: 'Delivered' } as Partial<FoodOrder>), after: reload })
  }
  const cols: Col<FoodOrder>[] = [
    { key: 'date', label: 'Order', sort: true, render: (o) => <><p className="font-mono text-white">{o.reference}</p><p className="text-xs text-console-mute">{ago(o.placed_at)}</p></> },
    { key: 'store', label: 'Store', render: (o) => <>{o.type === 'pabakal' && <Pill tone="sky">Pabakal</Pill>}{o.type === 'padala' && <Pill tone="violet">Padala</Pill>} {o.merchant.name}{o.type !== 'store' && o.request_text && <p className="max-w-[220px] truncate text-xs text-console-mute" title={o.request_text}>{o.type === 'padala' ? `To ${o.parcel?.receiver_name}: ` : ''}{o.request_text}</p>}{o.needs_prescription && <p className="text-xs text-sky-300">Rx attached</p>}</> },
    { key: 'customer', label: 'Customer', render: (o) => <><p>{o.customer?.name}</p><p className="font-mono text-xs text-console-mute">{o.customer?.phone}</p></> },
    { key: 'rider', label: 'Rider', render: (o) => o.driver ? <><p>{o.driver.name}</p><p className="font-mono text-xs text-console-mute">{o.driver.kind === 'driver' ? 'Tricycle' : ''} {o.driver.plate_no}</p></> : <span className="text-console-mute">—</span> },
    { key: 'status', label: 'Status', sort: true, render: (o) => <><Pill tone={FOOD_TONE[o.status]}>{o.status_label}</Pill>{o.cancel_reason && <p className="mt-1 max-w-[220px] truncate text-xs text-console-mute" title={o.cancel_reason}>{o.cancel_reason}</p>}</> },
    { key: 'total', label: 'Total', sort: true, className: 'tabular-nums', render: (o) => <>{peso(o.total)}<p className="text-xs text-console-mute">{o.type === 'store' ? `${o.items_count} items · ` : ''}fee {peso(o.delivery_fee)}{o.discount > 0 ? ` · promo −${peso(o.discount)}` : ''}</p></> },
    { key: 'act', label: '', align: 'right', render: (o) => <>{o.has_receipt && <ReceiptButton id={o.id} />}{o.status === 'picked_up' && <button className="c-btn-ghost" onClick={() => deliver(o)}>Mark delivered</button>}{['placed', 'accepted', 'ready', 'picked_up'].includes(o.status) && <button className="c-btn-ghost" onClick={() => cancel(o)}>Cancel</button>}</> },
  ]
  return (
    <>
      <PageHead title="Orders" subtitle="Every Kaon, Pabakal and Padala order in the city" />
      <DataTable<FoodOrder> title="Orders" source={`/admin/food-orders?view=${view}`} reloadKey={n} patch={rows.view} rowKey={(o) => o.id} columns={cols}
        searchPlaceholder="Search order number" defaultSort={{ k: 'date', dir: 'desc' }}
        filters={(Object.keys(FOOD_VIEWS) as (keyof typeof FOOD_VIEWS)[]).map((v) => <button key={v} className={`c-tab ${view === v ? 'c-tab-on' : ''}`} onClick={() => setView(v)}>{FOOD_VIEWS[v]}</button>)} />
    </>
  )
}

// ---------------------------------------------------------------- Ads

function ReceiptButton({ id }: { id: number }) {
  const [src, setSrc] = useState<string | null>(null)
  const open = async () => { try { setSrc(await privateImage(`/admin/food-orders/${id}/receipt`, 'admin')) } catch { alert('Receipt not available.') } }
  return (
    <>
      <button className="c-btn-ghost" onClick={open}>Receipt</button>
      {src && <Modal open dark title="Receipt" onClose={() => { URL.revokeObjectURL(src); setSrc(null) }}><img src={src} alt="Receipt" loading="lazy" decoding="async" className="max-h-[70vh] w-full rounded-xl object-contain" /></Modal>}
    </>
  )
}
