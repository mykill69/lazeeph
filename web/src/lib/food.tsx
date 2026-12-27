import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type MerchantCard = {
  id: number; name: string; slug: string; category: string; tagline: string | null; address: string; lat: number; lng: number
  cover_url: string | null; brand_color: string; prep_minutes: number; min_order: number; is_open: boolean
  rating_avg: number; rating_count: number; distance_m: number | null; eta_min: number | null; delivery_fee: number | null; phone?: string | null
  /** false when the store is beyond the city's delivery radius from the customer's address */
  deliverable?: boolean
  /** food | grocery | pharmacy */
  store_type?: string
  /** Best live promo, e.g. "10% off · min ₱300" */
  deal?: string | null
}
export type Promo = { id: number; kind: 'code' | 'referral' | 'voucher'; code: string | null; title: string; summary: string; discount_type: 'percent' | 'fixed'; value: number
  max_discount: number | null; reward_value: number | null; min_order: number; new_customers_only: boolean; applies_to: 'subtotal' | 'delivery_fee'; owner: string | null
  merchant_id: number | null; rider_group_id: number | null; starts_at: string | null; ends_at: string | null; live: boolean
  max_uses?: number | null; per_user?: number; uses_count?: number; active?: boolean; suspended_note?: string | null }
export const STORE_TYPES: Record<string, string> = { food: 'Food', grocery: 'Grocery', pharmacy: 'Pharmacy' }
/** available = can be ordered now (owner switch on and not sold out). Owners also get their stock figures; customers get left when it runs low. */
export type MenuItem = { id: number; category_id: number | null; name: string; description: string | null; price: number; available: boolean; is_popular: boolean; sort: number; photo_url: string | null
  switched_on?: boolean; stock?: number | null; daily_stock?: number | null; sold_out?: boolean; left?: number | null
  /** Sold per unit, e.g. "kg", "pack", "tablet" (null = per piece) */
  unit?: string | null
  /** Pharmacy: a prescription photo is needed to order this */
  requires_rx?: boolean }
export type StallPhoto = { id: number; url: string; caption: string | null }
export type ExtraStore = { key: string; name: string; address: string | null; lat: number; lng: number; items: string | null; status: 'ok' | 'pending'; added_by: 'customer' | 'rider' }

export type FoodOrder = {
  id: number; reference: string; type: 'store' | 'pabakal' | 'padala'; status: string; status_label: string
  /** Promo money off (funded by the store or the rider group, never the platform). */
  discount: number; promo: { title: string; code: string | null; funded_by: 'store' | 'rider_group' } | null
  /** Store orders: what the courier hands the store (subtotal less a store-funded discount). */
  pay_store: number | null
  /** Padala: the parcel. handover_code goes to the sender only, while the parcel is on its way. */
  parcel: { description: string | null; size: string; declared_value: number | null; fee_payer: 'sender' | 'receiver'; receiver_name: string; receiver_phone: string | null; handover_code: string | null; has_pickup_photo: boolean } | null
  needs_prescription: boolean
  merchant: { id: number | null; name: string; address: string | null; lat: number; lng: number; brand_color: string; cover_url: string | null; phone: string | null }
  /** Pabakal: what the customer asked the rider to buy, the cap they set, and what the rider actually paid. */
  request_text: string | null; budget: number | null; items_total: number | null; has_receipt: boolean; purchased_at: string | null
  /** Pabakal: the list's edit state. Customer and rider edit it one at a time (locked_by), until the items are bought. */
  list: { version: number; editable: boolean; locked_by: 'you' | 'customer' | 'rider' | null; lock_until: string | null; store_fee: number; max_stores: number; pending: number } | null
  /** Pabakal at more than one store: the stores after the first, with what to buy at each, and the fee they add.
   *  A store the rider added is "pending" (no fee) until the customer OKs it. */
  extra_stores: ExtraStore[]; extra_store_fee: number
  /** Pabakal sent to one rider group only (null = every nearby rider). */
  rider_group: { id: number; name: string; color: string } | null
  items: { name: string; qty: number; unit_price: number; line_total: number; note: string | null }[]
  items_count: number; subtotal: number; delivery_fee: number; total: number; distance_m: number | null
  deliver: { lat: number; lng: number; address: string | null; note: string | null }; customer_note: string | null
  customer: { name: string | null; phone: string | null } | null
  driver: Courier | null
  prep_minutes: number | null; placed_at: string; accepted_at: string | null; ready_at: string | null; picked_up_at: string | null; delivered_at: string | null
  cancelled_at: string | null; cancel_reason: string | null; cancelled_by: string | null; my_rating: number | null
}

export type Courier = {
  kind: 'rider' | 'driver'; name: string | null; driver_code: string | null; plate_no: string | null; photo_url: string | null; phone: string | null
  group?: string | null; group_color?: string | null; vehicle?: string | null; rating_avg?: number; rating_count?: number
  location: { lat: number; lng: number; heading: number | null } | null
}

export const FOOD_OPEN = ['placed', 'accepted', 'ready', 'picked_up']

/** Customer-facing progress: where the order is now, and the line under it. */
export function orderHeadline(o: FoodOrder): { title: string; sub: string } {
  if (o.type === 'pabakal') return pabakalHeadline(o)
  if (o.type === 'padala') return padalaHeadline(o)
  switch (o.status) {
    case 'placed': return { title: 'Waiting for the store', sub: `${o.merchant.name} will confirm your order shortly.` }
    case 'accepted': return { title: 'Preparing your order', sub: o.driver ? `${o.driver.name} will pick it up when it's ready.` : 'Finding a rider nearby.' }
    case 'ready': return { title: o.driver ? 'Rider is picking up' : 'Ready, finding a rider', sub: o.driver ? `${o.driver.name} is heading to ${o.merchant.name}.` : 'Your food is packed and waiting.' }
    case 'picked_up': return { title: 'On the way to you', sub: `${o.driver?.name ?? 'Your rider'} has your order.` }
    case 'delivered': return { title: 'Delivered', sub: 'Enjoy your meal.' }
    case 'rejected': return { title: 'The store declined', sub: o.cancel_reason ?? 'They cannot take the order right now.' }
    case 'expired': return { title: 'Not accepted', sub: 'The store did not respond in time. You were not charged.' }
    default: return { title: 'Cancelled', sub: o.cancel_reason ?? '' }
  }
}

// ---------------- Cart (one store at a time, kept across reloads) ----------------

export type CartLine = { id: number; name: string; price: number; qty: number; note?: string }
export type Cart = { merchant: { id: number; name: string } | null; lines: CartLine[] }
type CartApi = Cart & {
  count: number; subtotal: number
  add: (m: { id: number; name: string }, item: { id: number; name: string; price: number }, qty?: number, note?: string) => 'ok' | 'other-store'
  setQty: (id: number, qty: number) => void
  qtyOf: (id: number) => number
  clear: () => void
  replaceWith: (m: { id: number; name: string }, item: { id: number; name: string; price: number }, qty?: number, note?: string) => void
}

const CART_KEY = 'trisakay.cart'
const CartCtx = createContext<CartApi | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart>(() => {
    try { const c = JSON.parse(localStorage.getItem(CART_KEY) || 'null'); if (c?.lines) return c } catch { /* ignore */ }
    return { merchant: null, lines: [] }
  })
  useEffect(() => { localStorage.setItem(CART_KEY, JSON.stringify(cart)) }, [cart])

  const add = useCallback<CartApi['add']>((m, item, qty = 1, note) => {
    if (cart.merchant && cart.merchant.id !== m.id && cart.lines.length) return 'other-store'
    setCart((c) => {
      const lines = [...c.lines]
      const i = lines.findIndex((l) => l.id === item.id)
      if (i >= 0) lines[i] = { ...lines[i], qty: Math.min(20, lines[i].qty + qty), note: note ?? lines[i].note }
      else lines.push({ id: item.id, name: item.name, price: item.price, qty, note })
      return { merchant: { id: m.id, name: m.name }, lines }
    })
    return 'ok'
  }, [cart.merchant, cart.lines.length])

  const value = useMemo<CartApi>(() => ({
    ...cart,
    count: cart.lines.reduce((n, l) => n + l.qty, 0),
    subtotal: cart.lines.reduce((n, l) => n + l.qty * l.price, 0),
    add,
    setQty: (id, qty) => setCart((c) => {
      const lines = qty <= 0 ? c.lines.filter((l) => l.id !== id) : c.lines.map((l) => (l.id === id ? { ...l, qty: Math.min(20, qty) } : l))
      return { merchant: lines.length ? c.merchant : null, lines }
    }),
    qtyOf: (id) => cart.lines.find((l) => l.id === id)?.qty ?? 0,
    clear: () => setCart({ merchant: null, lines: [] }),
    replaceWith: (m, item, qty = 1, note) => setCart({ merchant: { id: m.id, name: m.name }, lines: [{ id: item.id, name: item.name, price: item.price, qty, note }] }),
  }), [cart, add])
  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>
}

export const useCart = () => useContext(CartCtx)!

// ---------------- Deliver-to address (GPS by default, or a pinned spot) ----------------

export type DeliverTo = { lat: number; lng: number; address: string | null; pinned: boolean }
const ADDR_KEY = 'trisakay.deliver_to'
export function loadPinnedAddress(): DeliverTo | null {
  try { const a = JSON.parse(localStorage.getItem(ADDR_KEY) || 'null'); return a?.pinned ? a : null } catch { return null }
}
export function savePinnedAddress(a: DeliverTo | null) {
  if (a?.pinned) localStorage.setItem(ADDR_KEY, JSON.stringify(a))
  else localStorage.removeItem(ADDR_KEY)
}

function padalaHeadline(o: FoodOrder): { title: string; sub: string } {
  const who = o.driver?.name ?? 'Your rider'
  const to = o.parcel?.receiver_name ?? 'the receiver'
  switch (o.status) {
    case 'placed': return o.rider_group
      ? { title: `Sent to ${o.rider_group.name}`, sub: 'Their riders were notified. The first to accept picks up your parcel.' }
      : { title: 'Finding a rider', sub: `Riders near ${o.merchant.name} can see your parcel. The first to accept picks it up.` }
    case 'accepted': return { title: `${who} is coming for the parcel`, sub: `Have it ready at ${o.merchant.name}.` }
    case 'picked_up': return { title: `On the way to ${to}`, sub: `${who} has the parcel. ${to} gives the rider the 4-digit code to receive it.` }
    case 'delivered': return { title: 'Delivered', sub: `${to} received the parcel.` }
    case 'expired': return { title: 'No rider took it', sub: 'Nobody was free nearby. You were not charged. Try again in a bit.' }
    default: return { title: 'Cancelled', sub: o.cancel_reason ?? '' }
  }
}

function pabakalHeadline(o: FoodOrder): { title: string; sub: string } {
  const who = o.driver?.name ?? 'Your rider'
  switch (o.status) {
    case 'placed': return o.rider_group
      ? { title: `Sent to ${o.rider_group.name}`, sub: 'Their riders were notified. The first to accept buys for you.' }
      : { title: 'Finding a rider', sub: `Riders near ${o.merchant.name} can see your request. The first to accept buys for you.` }
    case 'accepted': return { title: `${who} is buying your order`, sub: 'Chat to confirm items, substitutes and the total.' }
    case 'picked_up': return { title: 'On the way to you', sub: `${who} bought your order${o.items_total ? ` for ₱${Math.round(o.items_total)}` : ''}.` }
    case 'delivered': return { title: 'Delivered', sub: 'Thanks for using Pabakal.' }
    case 'expired': return { title: 'No rider took it', sub: 'Nobody was free nearby. You were not charged. Try again in a bit.' }
    default: return { title: 'Cancelled', sub: o.cancel_reason ?? '' }
  }
}
