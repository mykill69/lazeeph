import { Link } from 'react-router-dom'
import { ErrorNote, Loading, PageHead, Pill, Stat, useLoad } from './aui'
import Assistant, { day, money, type Info } from './Assistant'

/** Super admin: Lazee (the AI business assistant, on this computer) beside the unpaid bills to chase (from the records). */
export default function Advisor() {
  const { data, error } = useLoad<Info>('/admin/advisor')
  if (error) return <ErrorNote error={error} />
  if (!data) return <Loading />
  const b = data.bills
  const bills = [...b.bills_overdue.items, ...b.bills_due_soon.items]
  const ads = [...b.ads_owed.items, ...b.ads_starting_unpaid.items]

  return (
    <div>
      <PageHead title="Lazee, your business assistant" subtitle="Chat about the business from the dashboard numbers. The AI runs on this computer; nothing is sent outside. Unpaid bills on the right come straight from the records." />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="h-[min(760px,calc(100vh-13rem))] min-h-[520px]"><Assistant info={data} /></div>

        <aside aria-labelledby="owed-h" className="space-y-3">
          <div className="flex items-baseline justify-between"><h2 id="owed-h" className="font-semibold text-white">Bills to chase</h2><span className="text-xs text-console-mute">from the records, not AI</span></div>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Weekly bills overdue" value={b.bills_overdue.count} sub={money(b.bills_overdue.amount)} tone="red" />
            <Stat label={`Due within ${b.soon_days} days`} value={b.bills_due_soon.count} sub={money(b.bills_due_soon.amount)} />
            <Stat label="Ads unpaid" value={b.ads_owed.count} sub={money(b.ads_owed.amount)} tone="red" />
            <Stat label="Ads starting, unpaid" value={b.ads_starting_unpaid.count} sub={money(b.ads_starting_unpaid.amount)} />
          </div>
          {!bills.length && !ads.length ? <p className="c-panel p-4 text-sm text-emerald-300">Nothing unpaid. Every bill and ad is settled.</p> : <>
            {bills.length > 0 && <div className="c-panel p-4">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold text-white">Weekly bills</h3><Link to="/admin/billing" className="c-btn-soft min-h-[30px] px-3 text-xs">Open bills</Link></div>
              <ul className="divide-y divide-console-line text-sm">
                {bills.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0"><span className="block truncate text-white">{x.name}</span><span className="text-xs text-console-mute">{x.payer} · {x.number}</span></span>
                    <span className="shrink-0 text-right"><span className="block font-semibold tabular-nums text-white">{money(x.amount)}</span>
                      {x.days < 0 ? <Pill tone="red">{-x.days} {x.days === -1 ? 'day' : 'days'} late</Pill> : <Pill tone="amber">{x.days === 0 ? 'Due today' : `Due ${day(x.due_on)}`}</Pill>}</span>
                  </li>
                ))}
              </ul>
            </div>}
            {ads.length > 0 && <div className="c-panel p-4">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold text-white">Ads not paid</h3><Link to="/admin/ads" className="c-btn-soft min-h-[30px] px-3 text-xs">Open ads</Link></div>
              <ul className="divide-y divide-console-line text-sm">
                {ads.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0"><span className="block truncate text-white">{x.advertiser}</span><span className="block truncate text-xs text-console-mute">{x.headline}</span></span>
                    <span className="shrink-0 text-right"><span className="block font-semibold tabular-nums text-white">{money(x.amount)}</span>
                      <Pill tone={x.state === 'starts_soon' ? 'amber' : 'red'}>{x.state === 'running' ? 'Running unpaid' : x.state === 'ended' ? 'Ended unpaid' : `Starts ${day(x.starts_on!)}`}</Pill></span>
                  </li>
                ))}
              </ul>
            </div>}
          </>}
          <p className="text-xs text-console-mute">Billing staff and you also get this as a notification once a day.</p>
        </aside>
      </div>
    </div>
  )
}
