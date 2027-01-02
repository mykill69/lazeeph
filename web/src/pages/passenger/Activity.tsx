import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ListSkeleton } from '../../components/Skeleton'
import { IconChevronRight } from '../../components/icons'
import { ArtFood, ArtParcel, ArtShopping, ArtTricycle } from '../../components/illustrations'
import { api } from '../../lib/api'
import { BOOKING_LABEL, dateTime, peso } from '../../lib/format'
import { FOOD_OPEN, type FoodOrder } from '../../lib/food'
import { BottomNav } from './Home'
import type { Booking } from './PassengerApp'

const LIVE = ['pending', 'accepted', 'driver_arriving', 'arrived', 'in_progress']   // a ride still going: tap to open it
type Row = { kind: 'ride'; at: string; b: Booking } | { kind: 'food'; at: string; o: FoodOrder }

/** Everything the passenger has done, newest first: rides and food orders together, or one kind. */
export default function Activity() {
  const nav = useNavigate()
  const [tab, setTab] = useState<'all' | 'ride' | 'food'>('all')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    Promise.all([
      api<{ data: Booking[] }>('/passenger/bookings', { scope: 'passenger' }),
      api<{ data: FoodOrder[] }>('/passenger/food/orders', { scope: 'passenger' }),
    ]).then(([r, f]) => setRows([
      ...r.data.map((b) => ({ kind: 'ride' as const, at: b.created_at, b })),
      ...f.data.map((o) => ({ kind: 'food' as const, at: o.placed_at, o })),
    ].sort((a, b) => b.at.localeCompare(a.at)))).catch((e) => setErr(e.message))
  }, [])
  const shown = rows?.filter((r) => tab === 'all' || r.kind === tab) ?? []
  const tabBtn = (t: typeof tab, label: string) => (
    <button role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`relative flex-1 py-2.5 text-sm font-semibold transition-colors ${tab === t ? 'text-brand-700' : 'text-ink-3 hover:text-ink'}`}>{label}{tab === t && <span className="absolute inset-x-6 bottom-0 h-[3px] rounded-t bg-brand" aria-hidden />}</button>
  )
  return (
    <div className="screen-in flex h-full flex-col bg-paper">
      <header className="bg-white px-5 pt-[max(1.1rem,env(safe-area-inset-top))]">
        <h1 className="t-title">Activity</h1>
        <div className="-mx-5 mt-2 flex border-b border-line" role="tablist">{tabBtn('all', 'All')}{tabBtn('ride', 'Rides')}{tabBtn('food', 'Orders')}</div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto pb-6">
        {err ? <p className="m-4 rounded-2xl bg-white p-4 text-sm text-sos">{err}</p>
          : !rows ? <ListSkeleton />
          : !shown.length ? <p className="py-16 text-center text-ink-3">Nothing here yet. Your rides and orders will show up here.</p>
          : (
            <ul className="mt-2 divide-y divide-line bg-white">
              {shown.map((r) => r.kind === 'ride' ? (
                <li key={`r${r.b.id}`}>
                  <button disabled={!LIVE.includes(r.b.status)} onClick={() => nav('/ride/book')}
                    className="flex w-full items-center gap-4 px-5 py-4 text-left active:bg-paper disabled:active:bg-transparent">
                    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand-50"><ArtTricycle size={34} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{r.b.destination.address ?? 'Tricycle ride'}</span>
                      <span className="block truncate text-sm text-ink-3">{dateTime(r.b.created_at)} · {BOOKING_LABEL[r.b.status] ?? r.b.status}</span>
                    </span>
                    {(r.b.fare_to_pay ?? r.b.fare_estimate) != null && <span className="text-sm font-semibold tnum">{peso((r.b.fare_to_pay ?? r.b.fare_estimate)!)}</span>}
                    {LIVE.includes(r.b.status) && <IconChevronRight size={18} className="text-ink-4" />}
                  </button>
                </li>
              ) : (
                <li key={`f${r.o.id}`}>
                  <button onClick={() => nav(`/ride/food/orders/${r.o.id}`)} className="flex w-full items-center gap-4 px-5 py-4 text-left active:bg-paper">
                    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-accent-50">{r.o.type === 'pabakal' ? <ArtShopping size={34} /> : r.o.type === 'padala' ? <ArtParcel size={34} /> : <ArtFood size={34} />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{r.o.merchant.name}</span>
                      <span className={`block truncate text-sm ${FOOD_OPEN.includes(r.o.status) ? 'font-medium text-brand-700' : 'text-ink-3'}`}>{dateTime(r.o.placed_at)} · {r.o.status_label}</span>
                    </span>
                    <span className="text-sm font-semibold tnum">{peso(r.o.total)}</span>
                    <IconChevronRight size={18} className="text-ink-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
      </main>
      <BottomNav />
    </div>
  )
}
