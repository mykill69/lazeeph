// Pabakal / Padala: if one is already under way, opening the service shows it first, so a customer who left
// the app comes back to their order instead of starting a second one by mistake. They can still start another.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArtParcel, ArtShopping } from '../../components/illustrations'
import { IconBack, IconChevronRight } from '../../components/icons'
import { Spinner } from '../../components/ui'
import { usePoll } from '../../lib/hooks'
import { FOOD_OPEN, orderHeadline, type FoodOrder } from '../../lib/food'

const peso = (n: number) => `₱${Math.round(n).toLocaleString()}`

export function InProgressGate({ type, title, children }: { type: 'pabakal' | 'padala'; title: string; children: React.ReactNode }) {
  const nav = useNavigate()
  const q = usePoll<{ orders: FoodOrder[] }>('/passenger/food/orders/active', 15000, 'passenger')
  const [another, setAnother] = useState(false)
  const open = (q.data?.orders ?? []).filter((o) => o.type === type && FOOD_OPEN.includes(o.status))
  if (another || q.error || (q.data && !open.length)) return <>{children}</>
  const Art = type === 'padala' ? ArtParcel : ArtShopping

  return (
    <div className="screen-in flex h-full flex-col bg-paper">
      <header className="flex items-center gap-3 bg-white px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))]">
        <button className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-paper active:scale-95" onClick={() => nav('/ride')} aria-label="Back"><IconBack size={22} /></button>
        <h1 className="text-xl font-bold leading-tight">{title}</h1>
      </header>
      {!q.data ? <div className="grid flex-1 place-items-center"><Spinner className="h-6 w-6 text-ink-3" /></div> : (
        <main className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          <p className="px-1 text-sm font-semibold text-ink-2">{open.length > 1 ? `You have ${open.length} ${title} orders in progress` : `Your ${title} is still in progress`}</p>
          {open.map((o) => {
            const h = orderHeadline(o)
            return (
              <button key={o.id} onClick={() => nav(`/ride/food/orders/${o.id}`)} className="card flex w-full items-center gap-3.5 p-4 text-left active:scale-[0.99]">
                <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-brand-50"><Art size={34} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-brand-700"><span className="h-2 w-2 rounded-full bg-brand" aria-hidden />In progress</span>
                  <span className="mt-0.5 block font-semibold leading-snug">{h.title}</span>
                  <span className="block truncate text-sm text-ink-3">{o.merchant.name} · {o.reference}{o.total > 0 ? ` · ${peso(o.total)}` : ''}</span>
                </span>
                <IconChevronRight size={20} className="shrink-0 text-ink-3" />
              </button>
            )
          })}
          <p className="px-1 text-sm text-ink-3">Tap it to track your rider, chat, change the list or cancel.</p>
          <button className="btn-quiet mt-2 w-full" onClick={() => setAnother(true)}>Start another {title}</button>
        </main>
      )}
    </div>
  )
}
