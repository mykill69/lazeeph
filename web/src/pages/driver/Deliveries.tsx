import { ActionButtons, tripAction } from '../../components/ActionButtons'
import { useState } from 'react'
import { Modal, Spinner } from '../../components/ui'
import { IconBowl } from '../../components/icons'
import { api } from '../../lib/api'
import { km, mins, peso } from '../../lib/format'
import type { Route } from '../../lib/geo'
import type { FoodOrder } from '../../lib/food'

export type Job = {
  id: number; reference: string; status: string
  merchant: { name: string; address: string; lat: number; lng: number }
  deliver: { lat: number; lng: number; address: string | null }
  to_store_m: number; distance_m: number | null; items_count: number; subtotal: number; delivery_fee: number; total: number; ready_in_min: number
}
export type DeliveriesData = { current: FoodOrder | null; jobs: Job[]; can_take_jobs: boolean }

/** Kaon jobs near the driver: first to take one gets it. */
export function DeliveryJobs({ jobs, onTaken, onError }: { jobs: Job[]; onTaken: () => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState<number | null>(null)
  if (!jobs.length) return null
  const take = async (j: Job) => {
    setBusy(j.id)
    try { await api(`/driver/deliveries/${j.id}/claim`, { scope: 'driver', method: 'POST' }); onTaken() } catch (e: any) { onError(e.message); onTaken() } finally { setBusy(null) }
  }
  return (
    <section className="mt-4 border-t border-night-line pt-4">
      <h3 className="mb-2 flex items-center gap-2 t-body font-semibold"><IconBowl size={18} className="text-amber-300" />Food deliveries nearby<span className="rounded-full bg-amber-400/20 px-1.5 text-xs text-amber-200">{jobs.length}</span></h3>
      <ul className="max-h-[38vh] space-y-2 overflow-y-auto">
        {jobs.map((j) => (
          <li key={j.id} className="rounded-xl border border-night-line bg-night-2 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{j.merchant.name}</p>
                <p className="truncate text-xs text-night-mute">{km(j.to_store_m)} to store · {j.distance_m ? km(j.distance_m) : '—'} to customer · {j.items_count} item{j.items_count > 1 ? 's' : ''}</p>
                <p className="mt-1 text-xs text-night-mute">{j.ready_in_min === 0 ? <span className="font-semibold text-emerald-300">Ready now</span> : `Ready in about ${j.ready_in_min} min`} · pay store {peso(j.subtotal)}</p>
              </div>
              <div className="shrink-0 text-right"><p className="text-lg font-semibold text-emerald-300 tnum">{peso(j.delivery_fee)}</p><p className="t-caption text-night-mute">you earn</p></div>
            </div>
            <button className="btn-light btn-sm mt-2 w-full min-h-[42px]" disabled={busy !== null} onClick={() => take(j)}>{busy === j.id ? <Spinner /> : 'Take delivery'}</button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The delivery the driver is carrying: go to the store, pay and pick up, deliver and collect. */
export function ActiveDelivery({ o, eta, onChanged, onError }: { o: FoodOrder; eta: Route | null; onChanged: (msg?: string) => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [confirmRelease, setConfirmRelease] = useState(false)
  const act = async (action: 'pickup' | 'deliver' | 'release') => {
    setBusy(true)
    try { await api(`/driver/deliveries/${o.id}/${action}`, { scope: 'driver', method: 'POST' }); onChanged(action === 'deliver' ? `Delivered. You earned ${peso(o.delivery_fee)}.` : action === 'release' ? 'Delivery handed back' : undefined) }
    catch (e: any) { onError(e.message); onChanged() } finally { setBusy(false) }
  }
  const toCustomer = o.status === 'picked_up'
  const target = toCustomer ? { name: o.customer?.name ?? 'Customer', addr: o.deliver.address, lat: o.deliver.lat, lng: o.deliver.lng } : { name: o.merchant.name, addr: o.merchant.address, lat: o.merchant.lat, lng: o.merchant.lng }
  return (
    <div className="space-y-3">
      <div>
        <p className="eyebrow text-amber-300">Food delivery · {o.reference.split('-').pop()}</p>
        <h2 className="t-headline mt-1">{toCustomer ? 'Deliver to ' : 'Pick up at '}{target.name}</h2>
        <p className="text-sm text-night-mute">{target.addr ?? 'See the pin on the map'}{eta && <span className="tnum"> · {mins(eta.duration_s)} · {km(eta.distance_m)}</span>}</p>
        {toCustomer && o.deliver.note && <p className="mt-1 text-sm">Note: {o.deliver.note}</p>}
      </div>
      <ol className="flex gap-1" aria-label="Delivery progress">{['To store', 'Picked up', 'Delivered'].map((s, i) => <li key={s} className={`h-1 flex-1 rounded-full ${i <= (toCustomer ? 1 : 0) ? 'bg-amber-300' : 'bg-night-3'}`}><span className="sr-only">{s}</span></li>)}</ol>
      <div className="rounded-xl bg-night-2 p-3 text-sm">
        <ul className="space-y-1">{o.items.map((i, k) => <li key={k} className="flex gap-2"><span className="w-6 font-semibold tnum">{i.qty}×</span><span className="flex-1">{i.name}</span></li>)}</ul>
        <dl className="mt-2 space-y-0.5 border-t border-night-line pt-2 tnum">
          <div className="flex justify-between"><dt className="text-night-mute">Pay the store</dt><dd className="font-semibold">{peso(o.subtotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-night-mute">Collect from customer</dt><dd className="font-semibold">{peso(o.total)}</dd></div>
          {o.discount > 0 && <div className="flex justify-between"><dt className="text-night-mute">{o.promo?.funded_by === 'lazee' ? 'LazeePH promo (paid back to you)' : 'Promo'}</dt><dd className="font-semibold">−{peso(o.discount)}</dd></div>}
          <div className="flex justify-between"><dt className="text-night-mute">Your delivery fee</dt><dd className="font-semibold text-emerald-300">{peso(o.delivery_fee)}</dd></div>
        </dl>
      </div>
      <ActionButtons tone="dark" items={[tripAction.call(toCustomer ? o.customer?.phone : o.merchant.phone, toCustomer ? 'Call customer' : 'Call store'), tripAction.navigate(target.lat, target.lng)]} />
      {toCustomer
        ? <button className="btn-light w-full text-base" disabled={busy} onClick={() => act('deliver')}>{busy ? <Spinner /> : `Delivered · collected ${peso(o.total)}`}</button>
        : o.status === 'ready'
          ? <button className="btn-light w-full text-base" disabled={busy} onClick={() => act('pickup')}>{busy ? <Spinner /> : 'Picked up the order'}</button>
          : <p className="rounded-xl border border-night-line px-3 py-3 text-center text-sm text-night-mute">The store is still preparing it. You can pick up once they mark it ready.</p>}
      {!toCustomer && <button className="w-full py-1 text-sm font-semibold text-night-mute hover:text-red-300" onClick={() => setConfirmRelease(true)}>Hand back this delivery</button>}
      <Modal open={confirmRelease} onClose={() => setConfirmRelease(false)} title="Hand back this delivery?">
        <p className="text-ink-2">Another rider will be found for the customer. Only do this if you really can't make it.</p>
        <div className="mt-6 grid grid-cols-2 gap-2"><button className="btn-quiet" onClick={() => setConfirmRelease(false)}>Keep it</button><button className="btn-sos" onClick={() => { setConfirmRelease(false); act('release') }}>Hand back</button></div>
      </Modal>
    </div>
  )
}
