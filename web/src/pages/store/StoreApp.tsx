import ThemeToggle from '../../components/ThemeToggle'
import QuickLoginToggle from '../../components/QuickLoginToggle'
import { useNativeBanners } from '../../lib/banners'
import { useKeepAlive } from '../../lib/keepAlive'
import { useCallback, useEffect, useRef, useState } from 'react'
import OtpLogin from '../../components/OtpLogin'
import Splash from '../../components/Splash'
import LogoLoader from '../../components/LogoLoader'
import { ListSkeleton } from '../../components/Skeleton'
import { Banner, DemoBadge, Modal, PrivateImage, PushStatus, Spinner, Toast } from '../../components/ui'
import { IconBowl, IconCheck, IconClock, IconList, IconPill, IconPlus, IconStore, IconTag } from '../../components/icons'
import PromoManager from '../../components/PromoManager'
import LedgerView from '../../components/LedgerView'
import { api, ApiError, auth } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { usePoll } from '../../lib/hooks'
import { DeleteAccount } from '../passenger/Account'
import { LegalLink } from '../../components/LegalSheet'
import { ago, peso } from '../../lib/format'
import { unlinkPush, useAppManifest, usePush } from '../../lib/push'
import type { FoodOrder, MenuItem, MerchantCard, StallPhoto } from '../../lib/food'

type StoreMe = { merchant: MerchantCard & { phone: string | null; status: string; is_open_switch: boolean; billing_hold?: boolean; photos: StallPhoto[]; max_photos: number }; today: { orders: number; delivered: number; sales: number } }

/** Store app: a merchant's kitchen queue, menu and store settings. */
export default function StoreApp() {
  const [authed, setAuthed] = useState(!!auth.get('merchant'))
  const [me, setMe] = useState<StoreMe | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useAppManifest('store')
  const load = useCallback(() => api<StoreMe>('/merchant/me', { scope: 'merchant' }).then((m) => { setMe(m); setErr(null) }).catch((e: ApiError) => setErr(e.message)), [])
  useEffect(() => { if (authed) load() }, [authed, load])
  useEffect(() => {
    const h = (e: Event) => (e as CustomEvent).detail === 'merchant' && (setAuthed(false), setMe(null))
    window.addEventListener('trisakay:logout', h)
    return () => window.removeEventListener('trisakay:logout', h)
  }, [])
  const logout = async () => { await unlinkPush('merchant'); api('/auth/logout', { method: 'POST', scope: 'merchant' }).catch(() => {}); auth.clear('merchant'); setMe(null); setAuthed(false) }

  return (
    <>
      <Splash app="store" />
      {!authed ? <OtpLogin role="merchant" title="Your store, on Kaon." subtitle="Sign in with the mobile number registered for your store." onDone={() => setAuthed(true)} />
        : !me ? <div className="grid h-full place-items-center bg-white px-8 text-center">{err ? <div><p className="text-ink-2">{err}</p><button className="btn-quiet mt-4" onClick={logout}>Sign out</button></div> : <LogoLoader label="Opening your store" />}</div>
        : <Store me={me} reload={load} onLogout={logout} />}
    </>
  )
}

function Store({ me, reload, onLogout }: { me: StoreMe; reload: () => void; onLogout: () => void }) {
  const { city, platform } = useConfig()
  // Phone banners for new orders on every tab (not only Settings), and kept coming while the store is open.
  useNativeBanners('merchant')
  const [tab, setTab] = useState<'orders' | 'menu' | 'deals' | 'money' | 'store'>('orders')
  const [toast, setToast] = useState<string | null>(null)
  const orders = usePoll<{ orders: FoodOrder[]; is_open: boolean }>('/merchant/orders', 5000, 'merchant')
  const list = orders.data?.orders ?? []
  const fresh = list.filter((o) => o.status === 'placed').length
  const m = me.merchant
  const open = m.is_open_switch && m.status === 'active'
  const busy = list.length > 0   // the server lists open orders only
  useKeepAlive(open || busy, `${city.app_name} Store is open`, 'New orders will reach you here.')

  // Chime + vibration when a new order lands.
  const known = useRef<Set<number> | null>(null)
  useEffect(() => {
    if (!orders.data) return
    const ids = new Set(list.filter((o) => o.status === 'placed').map((o) => o.id))
    if (known.current && [...ids].some((id) => !known.current!.has(id))) {
      try {
        const c = new AudioContext()
        ;[0, 0.22, 0.44].forEach((t, i) => { const o = c.createOscillator(); o.frequency.value = [880, 1175, 1568][i]; o.connect(c.destination); o.start(c.currentTime + t); o.stop(c.currentTime + t + 0.16) })
      } catch { /* ignore */ }
      navigator.vibrate?.([200, 100, 200])
    }
    known.current = ids
  }, [orders.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggleOpen = async () => {
    try { await api('/merchant/me', { method: 'PATCH', scope: 'merchant', body: { is_open: !m.is_open_switch } }); reload() } catch (e: any) { setToast(e.message) }
  }

  return (
    <div className="flex h-full flex-col bg-paper">
      <header className="border-b border-line bg-white px-4 pb-0 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <span className="icon-tile h-11 w-11 text-white" style={{ background: m.brand_color }}><IconStore size={22} /></span>
          <div className="min-w-0 flex-1"><p className="truncate text-lg font-bold leading-tight">{m.name}</p><p className="text-sm text-ink-3">{m.store_type === 'pharmacy' ? 'Pharmacy' : m.store_type === 'grocery' ? 'Grocery' : 'Kaon store'}</p></div>
          <DemoBadge env={platform.env} />
          <button role="switch" aria-checked={open} onClick={toggleOpen} disabled={m.status !== 'active'}
            className={`flex h-10 items-center gap-2 rounded-full pl-1.5 pr-4 text-sm font-semibold transition-colors ${open ? 'bg-brand text-white' : 'bg-paper text-ink-2'}`}>
            <span className={`grid h-7 w-7 place-items-center rounded-full ${open ? 'bg-white text-brand' : 'bg-white text-ink-4'}`}><span className={`h-2.5 w-2.5 rounded-full ${open ? 'bg-brand' : 'bg-ink-4'}`} /></span>
            {open ? 'Open' : 'Closed'}
          </button>
        </div>
        <nav className="mx-auto mt-3 flex max-w-3xl" role="tablist">
          {([['orders', 'Orders', fresh], ['menu', m.store_type && m.store_type !== 'food' ? 'Products' : 'Menu', 0], ['deals', 'Deals', 0], ['money', 'Earnings', 0], ['store', 'Store', 0]] as const).map(([k, label, n]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`relative flex-1 py-3 text-sm font-semibold ${tab === k ? 'text-ink' : 'text-ink-3'}`}>
              {label}{n > 0 && <span className="ml-1.5 rounded-full bg-sos px-1.5 text-xs text-white">{n}</span>}
              {tab === k && <span className="absolute inset-x-6 bottom-0 h-[3px] rounded-full bg-brand" />}
            </button>
          ))}
        </nav>
      </header>
      {m.status !== 'active' && <div className="mx-auto w-full max-w-3xl px-4 pt-3"><Banner tone="error">Your store is suspended. Contact LazeePH support.</Banner></div>}
      {m.billing_hold && m.status === 'active' && <div className="mx-auto w-full max-w-3xl px-4 pt-3"><Banner tone="error">Customers can't order: you have an overdue LazeePH bill. <button className="font-semibold underline" onClick={() => setTab('money')}>See the bill</button></Banner></div>}
      {!open && m.status === 'active' && tab === 'orders' && <div className="mx-auto w-full max-w-3xl px-4 pt-3"><Banner tone="warn">You're closed. Customers can see your menu but can't order. Switch to Open when the kitchen is ready.</Banner></div>}
      {orders.error && tab === 'orders' && <div className="mx-auto w-full max-w-3xl px-4 pt-3"><Banner tone="warn">Connection lost. Retrying… New orders may not show until it's back.</Banner></div>}
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 py-4">
          {tab === 'orders' ? <Orders list={list} loading={!orders.data} reload={orders.reload} onToast={setToast} />
            : tab === 'menu' ? <Menu onToast={setToast} pharmacy={m.store_type === 'pharmacy'} />
            : tab === 'deals' ? <PromoManager path="/merchant/promos" scope="merchant" />
            : tab === 'money' ? <LedgerView path="/merchant/billing" scope="merchant" who="store" />
            : <StoreSettings me={me} reload={reload} onLogout={onLogout} onToast={setToast} />}
        </div>
      </main>
      <Toast message={toast} onDone={useCallback(() => setToast(null), [])} />
    </div>
  )
}

// ---------------------------------------------------------------- Orders

const COLUMNS: [string, string][] = [['placed', 'New'], ['accepted', 'Preparing'], ['ready', 'Ready for pickup'], ['picked_up', 'Out for delivery']]
const DECLINE = ['Some items are out of stock', 'Too busy right now', 'Closing soon']

function Orders({ list, loading, reload, onToast }: { list: FoodOrder[]; loading: boolean; reload: () => void; onToast: (s: string) => void }) {
  const [busy, setBusy] = useState<number | null>(null)
  const [decline, setDecline] = useState<FoodOrder | null>(null)
  const act = async (o: FoodOrder, action: string, body: object = {}) => {
    setBusy(o.id)
    try { await api(`/merchant/orders/${o.id}/${action}`, { scope: 'merchant', body }); reload() } catch (e: any) { onToast(e.message); reload() } finally { setBusy(null) }
  }
  if (loading) return <ListSkeleton rows={4} />
  if (!list.length) return (
    <div className="py-16 text-center">
      <span className="icon-tile mx-auto h-16 w-16 rounded-2xl bg-white text-ink-3 shadow-card"><IconBowl size={30} /></span>
      <p className="mt-4 font-semibold">No orders right now</p>
      <p className="text-sm text-ink-3">New orders appear here with a chime. Keep this screen open.</p>
    </div>
  )
  return (
    <div className="space-y-6">
      {COLUMNS.map(([status, title]) => {
        const rows = list.filter((o) => o.status === status)
        if (!rows.length) return null
        return (
          <section key={status}>
            <h2 className="eyebrow mb-2 flex items-center gap-2">{title}<span className="rounded-full bg-ink px-1.5 text-xs text-white">{rows.length}</span></h2>
            <ul className="space-y-3">
              {rows.map((o) => (
                <li key={o.id} className={`rounded-2xl bg-white p-4 shadow-card ${status === 'placed' ? 'ring-2 ring-brand' : ''}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div><p className="text-lg font-bold tnum">{o.reference.split('-').pop()}</p><p className="text-sm text-ink-3">{o.customer?.name} · {ago(o.placed_at)}{o.customer?.phone && <> · <a className="link" href={`tel:${o.customer.phone}`}>Call</a></>}</p></div>
                    <div className="text-right"><p className="text-lg font-bold tnum">{peso(o.pay_store ?? o.subtotal)}</p><p className="text-xs text-ink-3">rider pays you on pickup</p></div>
                  </div>
                  {o.discount > 0 && o.promo?.funded_by === 'store' && <p className="mt-2 flex items-center gap-1.5 text-sm text-emerald-800"><IconTag size={15} />Your promo “{o.promo.title}”: {peso(o.discount)} off the {peso(o.subtotal)} food</p>}
                  {o.needs_prescription && <Prescription o={o} />}
                  <ul className="mt-3 space-y-1.5 border-t border-line pt-3">
                    {o.items.map((i, k) => <li key={k} className="flex gap-3"><span className="w-7 font-bold tnum">{i.qty}×</span><span className="flex-1">{i.name}{i.note && <span className="block text-sm font-medium text-amber-700">“{i.note}”</span>}</span></li>)}
                  </ul>
                  {o.customer_note && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Note: {o.customer_note}</p>}
                  {['accepted', 'ready', 'picked_up'].includes(status) && (
                    <p className="mt-3 flex items-center gap-2 text-sm text-ink-2">
                      <IconClock size={16} className="text-ink-3" />
                      {o.driver ? <>Rider: <b className="font-semibold">{o.driver.name}</b>{o.driver.plate_no && <span className="plate">{o.driver.plate_no}</span>}{o.driver.phone && status !== 'picked_up' && <a className="link" href={`tel:${o.driver.phone}`}>Call</a>}</> : 'Finding a rider…'}
                    </p>
                  )}
                  <div className="mt-4 flex gap-2">
                    {status === 'placed' && <>
                      <button className="btn-quiet flex-1" disabled={busy === o.id} onClick={() => setDecline(o)}>Decline</button>
                      <AcceptButton busy={busy === o.id} onAccept={(min) => act(o, 'accept', { prep_minutes: min })} />
                    </>}
                    {status === 'accepted' && <button className="btn-brand flex-1" disabled={busy === o.id} onClick={() => act(o, 'ready')}>{busy === o.id ? <Spinner /> : <><IconCheck size={18} />Mark ready</>}</button>}
                    {['accepted', 'ready'].includes(status) && <button className="btn-quiet" disabled={busy === o.id} onClick={() => setDecline(o)}>Cancel</button>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <Modal open={!!decline} onClose={() => setDecline(null)} title={decline?.status === 'placed' ? 'Decline order' : 'Cancel order'}>
        <p className="mb-3 text-ink-2">Tell the customer why. They see this message.</p>
        <div className="space-y-2">
          {DECLINE.map((r) => <button key={r} className="btn-ghost w-full justify-start" onClick={() => { if (decline) act(decline, decline.status === 'placed' ? 'reject' : 'cancel', { reason: r }); setDecline(null) }}>{r}</button>)}
        </div>
      </Modal>
    </div>
  )
}

/** Pharmacy: check the customer's prescription before accepting. Private: only this store, the customer and the Business office. */
function Prescription({ o }: { o: FoodOrder }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-3 rounded-xl bg-sky-50 px-3 py-2.5 text-sm text-sky-900">
      <p className="flex items-center gap-2 font-semibold"><IconPill size={16} />Prescription attached</p>
      <p className="text-xs">Check it matches the Rx items before you accept. Decline if it doesn't.</p>
      {open ? <div className="mt-2"><PrivateImage path={`/merchant/orders/${o.id}/prescription`} scope="merchant" alt="Customer's prescription" className="max-h-96 w-full rounded-lg object-contain" /></div>
        : <button className="mt-2 font-semibold underline underline-offset-4" onClick={() => setOpen(true)}>View prescription</button>}
    </div>
  )
}

function AcceptButton({ busy, onAccept }: { busy: boolean; onAccept: (min: number) => void }) {
  const [min, setMin] = useState(15)
  return (
    <div className="flex flex-[2] overflow-hidden rounded-2xl bg-brand text-white">
      <label className="sr-only" htmlFor="prep">Ready in</label>
      <select id="prep" value={min} onChange={(e) => setMin(Number(e.target.value))} className="bg-transparent pl-3 text-sm font-semibold outline-none [&>option]:text-ink">
        {[10, 15, 20, 30, 45].map((n) => <option key={n} value={n}>{n} min</option>)}
      </select>
      <button className="flex min-h-[52px] flex-1 items-center justify-center gap-2 border-l border-white/25 font-semibold hover:bg-white/10" disabled={busy} onClick={() => onAccept(min)}>{busy ? <Spinner /> : 'Accept'}</button>
    </div>
  )
}

// ---------------------------------------------------------------- Menu

type MenuData = { categories: { id: number; name: string; sort: number }[]; items: MenuItem[] }

function Menu({ onToast, pharmacy }: { onToast: (s: string) => void; pharmacy?: boolean }) {
  const [data, setData] = useState<MenuData | null>(null)
  const [edit, setEdit] = useState<MenuItem | 'new' | null>(null)
  const [section, setSection] = useState(false)
  const load = useCallback(() => api<MenuData>('/merchant/menu', { scope: 'merchant' }).then(setData).catch((e) => onToast(e.message)), [onToast])
  useEffect(() => { load() }, [load])
  const toggle = async (i: MenuItem) => {
    const on = !(i.switched_on ?? i.available)
    setData((d) => d && { ...d, items: d.items.map((x) => (x.id === i.id ? { ...x, switched_on: on, available: on && !x.sold_out } : x)) })
    try { await api(`/merchant/menu/items/${i.id}`, { method: 'PATCH', scope: 'merchant', body: { available: on } }) } catch (e: any) { onToast(e.message); load() }
  }
  if (!data) return <div className="grid place-items-center py-16"><Spinner className="h-6 w-6 text-brand" /></div>
  const groups = [...data.categories.map((c) => ({ id: c.id as number | null, name: c.name })), { id: null, name: 'Other' }]
    .map((g) => ({ ...g, items: data.items.filter((i) => (g.id === null ? !i.category_id || !data.categories.some((c) => c.id === i.category_id) : i.category_id === g.id)) }))
    .filter((g) => g.id !== null || g.items.length)

  return (
    <div className="space-y-6">
      <div className="flex gap-2">
        <button className="btn-brand flex-1" onClick={() => setEdit('new')}><IconPlus size={18} />Add item</button>
        <button className="btn-ghost" onClick={() => setSection(true)}><IconList size={18} />Add section</button>
      </div>
      {groups.map((g) => (
        <section key={g.id ?? 'other'}>
          <h2 className="eyebrow mb-2">{g.name}</h2>
          {g.items.length ? (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-white shadow-card">
              {g.items.map((i) => {
                const on = i.switched_on ?? i.available
                return (
                <li key={i.id} className="flex items-center gap-3 px-4 py-3">
                  {i.photo_url ? <img src={i.photo_url} alt="" width={48} height={48} loading="lazy" decoding="async" className="h-12 w-12 rounded-lg object-cover" /> : <span className="grid h-12 w-12 place-items-center rounded-lg bg-paper text-ink-4"><IconBowl size={20} /></span>}
                  <button className="min-w-0 flex-1 text-left" onClick={() => setEdit(i)}>
                    <p className={`truncate font-semibold ${i.available ? '' : 'text-ink-3 line-through'}`}>{i.name}{i.is_popular && <span className="ml-2 rounded bg-amber-100 px-1.5 t-caption font-bold text-amber-800 no-underline">Popular</span>}{i.requires_rx && <span className="ml-2 rounded bg-sky-100 px-1.5 t-caption font-bold text-sky-800">Rx</span>}{i.unit && <span className="ml-2 text-xs font-normal text-ink-3">per {i.unit}</span>}</p>
                    <p className="text-sm text-ink-3 tnum">{peso(i.price)}
                      {i.sold_out ? <span className="ml-2 font-semibold text-sos">Sold out{i.daily_stock ? ' · refills tomorrow' : ''}</span>
                        : i.stock != null && <span className={`ml-2 font-semibold ${i.stock <= 5 ? 'text-amber-700' : 'text-ink-2'}`}>{i.stock} left{i.daily_stock ? ` of ${i.daily_stock}` : ''}</span>}
                    </p>
                  </button>
                  <label className="flex items-center gap-2 text-sm font-medium text-ink-2">
                    <span className="hidden sm:inline">{on ? 'Selling' : 'Off'}</span>
                    <input type="checkbox" className="h-6 w-11 cursor-pointer appearance-none rounded-full bg-line-2 transition-colors before:block before:h-5 before:w-5 before:translate-x-0.5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-brand checked:before:translate-x-[22px]"
                      checked={on} onChange={() => toggle(i)} aria-label={`Selling ${i.name}`} />
                  </label>
                </li>
                )
              })}
            </ul>
          ) : <p className="rounded-2xl bg-white px-4 py-3 text-sm text-ink-3 shadow-card">No items in this section yet.</p>}
        </section>
      ))}
      {edit && <ItemEditor item={edit === 'new' ? null : edit} categories={data.categories} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} onToast={onToast} pharmacy={pharmacy} />}
      {section && <SectionEditor onClose={() => setSection(false)} onSaved={() => { setSection(false); load() }} />}
    </div>
  )
}

function ItemEditor({ item, categories, onClose, onSaved, onToast, pharmacy }: { item: MenuItem | null; categories: MenuData['categories']; onClose: () => void; onSaved: () => void; onToast: (s: string) => void; pharmacy?: boolean }) {
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  // How many the owner sells: no limit, a set number (e.g. a batch that's cooked), or the same number every day.
  const [mode, setMode] = useState<'none' | 'today' | 'daily'>(item?.daily_stock ? 'daily' : item?.stock != null ? 'today' : 'none')
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setErr(null)
    const f = new FormData(e.currentTarget)
    const amount = Number(f.get('amount')) || 0
    const was = item ? (item.daily_stock ? `daily:${item.daily_stock}` : item.stock != null ? `today:${item.stock}` : 'none') : null
    const now = mode === 'none' ? 'none' : `${mode}:${amount}`
    // Only send stock when it changed, so editing a name mid-day doesn't refill today's count.
    const stock = was === now ? {} : mode === 'none' ? { stock: null, daily_stock: null } : mode === 'daily' ? { daily_stock: Math.max(1, amount), stock: Math.max(0, amount) } : { stock: amount, daily_stock: null }
    const body = { name: f.get('name'), description: f.get('description') || null, price: Number(f.get('price')), category_id: Number(f.get('category_id')) || null, is_popular: f.get('is_popular') === 'on',
      unit: (f.get('unit') as string)?.trim() || null, ...(pharmacy ? { requires_rx: f.get('requires_rx') === 'on' } : {}), ...stock }
    try {
      const r = await api<{ item: MenuItem }>(item ? `/merchant/menu/items/${item.id}` : '/merchant/menu/items', { method: item ? 'PATCH' : 'POST', scope: 'merchant', body })
      const photo = file.current?.files?.[0]
      if (photo) { const fd = new FormData(); fd.append('photo', photo); await api(`/merchant/menu/items/${r.item.id}/photo`, { scope: 'merchant', body: fd }) }
      onSaved()
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!item || !confirm(`Remove ${item.name} from the menu?`)) return
    try { await api(`/merchant/menu/items/${item.id}`, { method: 'DELETE', scope: 'merchant' }); onSaved() } catch (e: any) { onToast(e.message) }
  }
  return (
    <Modal open onClose={onClose} title={item ? 'Edit item' : 'New item'}>
      <form onSubmit={save} className="space-y-4">
        <div><label className="label" htmlFor="i-name">Name</label><input id="i-name" name="name" className="field" required maxLength={80} defaultValue={item?.name} /></div>
        <div><label className="label" htmlFor="i-desc">Description</label><input id="i-desc" name="description" className="field" maxLength={200} defaultValue={item?.description ?? ''} placeholder="What's in it, serving size" /></div>
        <div className="grid grid-cols-3 gap-3">
          <div><label className="label" htmlFor="i-unit">Sold per</label><input id="i-unit" name="unit" className="field" maxLength={20} defaultValue={item?.unit ?? ''} placeholder="piece" list="units" />
            <datalist id="units">{['piece', 'kg', 'pack', 'box', 'bottle', 'tablet', 'strip', 'sachet', 'dozen', 'liter'].map((u) => <option key={u} value={u} />)}</datalist></div>
          <div><label className="label" htmlFor="i-price">Price (₱)</label><input id="i-price" name="price" type="number" min={1} max={20000} step="0.01" inputMode="decimal" className="field tnum" required defaultValue={item?.price} /></div>
          <div><label className="label" htmlFor="i-cat">Section</label><select id="i-cat" name="category_id" className="field" defaultValue={item?.category_id ?? ''}><option value="">Other</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        </div>
        <div><label className="label" htmlFor="i-photo">Photo {item?.photo_url && <span className="font-normal text-ink-3">(choose one to replace)</span>}</label><input id="i-photo" ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-paper file:px-3 file:py-2 file:font-semibold" /></div>
        <fieldset>
          <legend className="label">How many do you sell?</legend>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-paper p-1 text-sm font-semibold">
            {([['none', 'No limit'], ['today', 'Set amount'], ['daily', 'Same every day']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setMode(k)} aria-pressed={mode === k} className={`rounded-lg px-2 py-2 ${mode === k ? 'bg-white text-ink shadow-sm' : 'text-ink-3'}`}>{l}</button>
            ))}
          </div>
          {mode !== 'none' && (
            <div className="mt-2 flex items-center gap-3">
              <input name="amount" type="number" min={mode === 'daily' ? 1 : 0} max={9999} inputMode="numeric" required aria-label="Servings" className="field w-28 tnum"
                defaultValue={mode === 'daily' ? (item?.daily_stock ?? item?.stock ?? 20) : (item?.stock ?? 20)} />
              <p className="text-sm text-ink-3">{mode === 'daily' ? 'servings each day. It refills every morning.' : 'servings left. Orders count down; it shows “Sold out” at 0.'}</p>
            </div>
          )}
          {item?.sold_out && <p className="mt-2 text-sm font-semibold text-sos">Sold out now. Set a new amount to sell more.</p>}
        </fieldset>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_popular" defaultChecked={item?.is_popular} className="h-5 w-5 accent-[rgb(var(--brand))]" />Show under “Popular”</label>
        {pharmacy && <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="requires_rx" defaultChecked={item?.requires_rx} className="mt-0.5 h-5 w-5 accent-[rgb(var(--brand))]" /><span>Prescription needed (Rx)<span className="block text-xs text-ink-3">Customers must add a photo of their prescription to order this.</span></span></label>}
        {err && <Banner tone="error">{err}</Banner>}
        <div className="flex gap-2">
          {item && <button type="button" className="btn-quiet text-sos" onClick={remove}>Remove</button>}
          <button className="btn-brand flex-1" disabled={busy}>{busy ? <Spinner /> : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

function SectionEditor({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [err, setErr] = useState<string | null>(null)
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    try { await api('/merchant/menu/categories', { scope: 'merchant', body: { name: new FormData(e.currentTarget).get('name') } }); onSaved() } catch (e: any) { setErr(e.message) }
  }
  return (
    <Modal open onClose={onClose} title="New menu section">
      <form onSubmit={save} className="space-y-4">
        <div><label className="label" htmlFor="s-name">Section name</label><input id="s-name" name="name" className="field" required maxLength={40} placeholder="e.g. Silog meals" /></div>
        {err && <Banner tone="error">{err}</Banner>}
        <button className="btn-brand w-full">Add section</button>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------- Store settings

function StoreSettings({ me, reload, onLogout, onToast }: { me: StoreMe; reload: () => void; onLogout: () => void; onToast: (s: string) => void }) {
  const push = usePush('merchant')
  const m = me.merchant
  const [busy, setBusy] = useState(false)
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true)
    const f = new FormData(e.currentTarget)
    try {
      await api('/merchant/me', { method: 'PATCH', scope: 'merchant', body: { tagline: f.get('tagline') || null, phone: f.get('phone') || null, prep_minutes: Number(f.get('prep_minutes')), min_order: Number(f.get('min_order') || 0) } })
      const cover = (e.currentTarget.elements.namedItem('cover') as HTMLInputElement)?.files?.[0]
      if (cover) { const fd = new FormData(); fd.append('photo', cover); await api('/merchant/cover', { scope: 'merchant', body: fd }) }
      reload(); onToast('Saved')
    } catch (e: any) { onToast(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-4">
      <section className="grid grid-cols-3 gap-2">
        {[['Orders today', me.today.orders], ['Delivered', me.today.delivered], ['Sales today', peso(me.today.sales)]].map(([l, v]) => (
          <div key={l as string} className="rounded-2xl bg-white p-4 shadow-card"><p className="text-xs text-ink-3">{l}</p><p className="mt-1 text-xl font-bold tnum">{v}</p></div>
        ))}
      </section>
      <form onSubmit={save} className="space-y-4 rounded-2xl bg-white p-4 shadow-card">
        <h2 className="section-title">Store details</h2>
        {m.cover_url && <img src={m.cover_url} alt="" loading="lazy" decoding="async" className="aspect-[16/7] w-full rounded-xl object-cover" />}
        <div><label className="label" htmlFor="st-cover">Cover photo</label><input id="st-cover" name="cover" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-paper file:px-3 file:py-2 file:font-semibold" /></div>
        <div><label className="label" htmlFor="st-tag">Tagline</label><input id="st-tag" name="tagline" className="field" maxLength={120} defaultValue={m.tagline ?? ''} /></div>
        <div className="grid grid-cols-3 gap-3">
          <div><label className="label" htmlFor="st-prep">Usual prep (min)</label><input id="st-prep" name="prep_minutes" type="number" min={5} max={120} className="field tnum" defaultValue={m.prep_minutes} /></div>
          <div><label className="label" htmlFor="st-min">Min. order (₱)</label><input id="st-min" name="min_order" type="number" min={0} max={5000} className="field tnum" defaultValue={m.min_order} /></div>
          <div><label className="label" htmlFor="st-phone">Store phone</label><input id="st-phone" name="phone" className="field tnum" defaultValue={m.phone ?? ''} /></div>
        </div>
        <button className="btn-brand w-full" disabled={busy}>{busy ? <Spinner /> : 'Save changes'}</button>
      </form>
      <StallPhotos photos={m.photos ?? []} max={m.max_photos ?? 8} reload={reload} onToast={onToast} />
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-card">
        <PushStatus push={push} />
        <QuickLoginToggle role="merchant" />
        <ThemeToggle />
        <p className="text-sm text-ink-3">Rated {m.rating_avg.toFixed(1)} by {m.rating_count} customers</p>
        <button className="btn-quiet w-full" onClick={onLogout}>Sign out</button>
        <DeleteAccount scope="merchant" onDeleted={() => window.location.reload()} />
        <p className="flex flex-wrap justify-center gap-x-4 gap-y-2 py-2 text-xs text-ink-3"><LegalLink doc="terms" className="py-2 underline-offset-2 hover:underline" /><LegalLink doc="privacy" className="py-2 underline-offset-2 hover:underline" /><LegalLink doc="eula" className="py-2 underline-offset-2 hover:underline">EULA</LegalLink></p>
      </section>
    </div>
  )
}

/** Photos of the stall (front, counter, seating). Customers see them on the store page. */
function StallPhotos({ photos, max, reload, onToast }: { photos: StallPhoto[]; max: number; reload: () => void; onToast: (s: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [caption, setCaption] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const add = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    const fd = new FormData(); fd.append('photo', file); if (caption.trim()) fd.append('caption', caption.trim())
    try { await api('/merchant/photos', { scope: 'merchant', body: fd }); setCaption(''); reload(); onToast('Photo added') }
    catch (e: any) { onToast(e.message) } finally { setBusy(false); if (input.current) input.current.value = '' }
  }
  const remove = async (p: StallPhoto) => {
    if (!confirm('Remove this photo?')) return
    try { await api(`/merchant/photos/${p.id}`, { method: 'DELETE', scope: 'merchant' }); reload() } catch (e: any) { onToast(e.message) }
  }
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-card">
      <div><h2 className="section-title">Stall photos</h2><p className="text-sm text-ink-3">Show customers your stall: the front, the counter, the food being cooked. Up to {max}.</p></div>
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {photos.map((p) => (
            <li key={p.id} className="relative">
              <img src={p.url} alt={p.caption ?? 'Stall photo'} loading="lazy" decoding="async" className="aspect-[4/3] w-full rounded-xl object-cover" />
              {p.caption && <p className="mt-1 truncate text-xs text-ink-3">{p.caption}</p>}
              <button onClick={() => remove(p)} className="absolute right-1.5 top-1.5 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white" aria-label="Remove photo">Remove</button>
            </li>
          ))}
        </ul>
      )}
      {photos.length < max && (
        <div className="space-y-2">
          <input className="field" maxLength={80} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Caption (optional), e.g. Our stall at the public market" aria-label="Photo caption" />
          <label className={`btn-ghost w-full cursor-pointer ${busy ? 'pointer-events-none opacity-60' : ''}`}>
            {busy ? <Spinner /> : <><IconPlus size={18} />Add a photo</>}
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => add(e.target.files?.[0])} />
          </label>
        </div>
      )}
    </section>
  )
}
