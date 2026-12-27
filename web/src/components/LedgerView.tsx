import { useState } from 'react'
import { downloadCsv, type Scope } from '../lib/api'
import { usePoll } from '../lib/hooks'
import { dateTime } from '../lib/format'
import { jobFees, php, shortDate, STATUS_LABEL, TYPE_LABEL, week, type Ledger } from '../lib/billing'
import { Banner } from './ui'
import { ListSkeleton } from './Skeleton'

const RANGES: [string, string, () => [string, string]][] = [
  ['7d', '7 days', () => [iso(-6), iso(0)]],
  ['30d', '30 days', () => [iso(-29), iso(0)]],
  ['90d', '90 days', () => [iso(-89), iso(0)]],
]
function iso(days: number) { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const tone: Record<string, string> = { overdue: 'bg-red-50 text-red-700', open: 'bg-amber-50 text-amber-800', paid: 'bg-emerald-50 text-emerald-700', waived: 'bg-paper text-ink-3' }

/**
 * A store's or a rider's own ledger: what they earned on each order, LazeePH's fee, what they kept, and (stores) the weekly bills.
 * who=store: "Food sold"; who=rider: "You earned".
 */
export default function LedgerView({ path, scope, who }: { path: string; scope: Scope; who: 'store' | 'rider' }) {
  const [range, setRange] = useState('30d')
  const [page, setPage] = useState(1)
  const [from, to] = RANGES.find((r) => r[0] === range)![2]()
  const qs = `from=${from}&to=${to}`
  const { data: d, error } = usePoll<Ledger>(`${path}?${qs}&page=${page}`, 60000, scope)
  const earnedWord = who === 'store' ? 'Food sold' : 'You earned'

  if (error && !d) return <Banner tone="error">{error.message}</Banner>
  if (!d) return <ListSkeleton rows={5} />
  const feeRule = who === 'store' ? `${d.rates.store_commission_pct}% of the food you sell` : `${jobFees(d.rates)}, paid by your group`
  // A group that takes a share pays LazeePH out of it, so the rider keeps the fee minus the group's share.
  const gs = who === 'rider' && d.group_share && d.group_share.share_value > 0 ? d.group_share : null

  return (
    <div className="space-y-4">
      {d.on_hold
        ? <Banner tone="error"><b>Paused for an unpaid LazeePH bill.</b> {who === 'store' ? 'Customers can’t order until it is paid.' : 'You can’t take new jobs until your group pays.'} {d.rates.pay_note}</Banner>
        : d.owing > 0 && <Banner tone="warn"><b>{php(d.owing)} to pay LazeePH.</b> {d.rates.pay_note}</Banner>}

      {d.next_rates && (
        <Banner tone="info">
          <b>New LazeePH rate from {new Date(d.next_rates.effective_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}:</b>{' '}
          {who === 'store' ? `${d.next_rates.store_commission_pct}% of the food you sell` : jobFees({ ...d.rates, ...d.next_rates })}.
          {' '}Jobs taken before then keep today's rate.
        </Banner>
      )}

      <section className="rounded-2xl bg-white p-4 shadow-card">
        <p className="text-sm font-semibold text-ink-3">This week so far</p>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          <div><p className="text-xs text-ink-3">{earnedWord}</p><p className="text-lg font-bold tnum">{php(d.this_week.earned)}</p></div>
          {gs
            ? <div><p className="text-xs text-ink-3">{gs.group} share</p><p className="text-lg font-bold tnum">{php(gs.this_week)}</p></div>
            : <div><p className="text-xs text-ink-3">LazeePH fee</p><p className="text-lg font-bold tnum">{php(d.this_week.fees)}</p></div>}
          <div><p className="text-xs text-ink-3">You keep</p><p className="text-lg font-bold tnum text-brand">{php(gs ? d.this_week.earned - gs.this_week : d.this_week.kept)}</p></div>
        </div>
        <p className="mt-3 text-xs text-ink-3">{d.this_week.jobs} {who === 'store' ? 'delivered orders' : 'jobs'}. {gs
          ? <>{gs.group} takes {gs.share_type === 'percent' ? `${gs.share_value}% of each delivery fee` : `₱${gs.share_value} per job`} and pays LazeePH’s fee from it. Customers pay you in cash; hand the group’s share to your group owner.</>
          : <>LazeePH’s fee is {feeRule}. Customers pay you in cash; {who === 'store' ? 'you pay LazeePH once a week.' : 'your group pays LazeePH once a week.'}</>}</p>
      </section>

      {gs && (
        <section className="rounded-2xl bg-white p-4 shadow-card">
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-semibold text-ink-3">To hand over to {gs.group}</p>
            <p className={`text-xl font-bold tnum ${gs.owed > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{php(gs.owed)}</p>
          </div>
          <p className="mt-1 text-xs text-ink-3">{gs.owed > 0 ? 'Give this cash to your group owner. They record it and give you a receipt number.' : 'All handed over. Thank you!'}</p>
          {!!gs.remittances.length && (
            <ul className="mt-3 divide-y divide-line border-t border-line text-sm">
              {gs.remittances.map((x) => (
                <li key={x.id} className={`flex justify-between py-2 ${x.voided ? 'text-ink-4 line-through' : ''}`}>
                  <span>{dateTime(x.at)}{x.receipt_no ? <span className="text-ink-3"> · #{x.receipt_no}</span> : null}</span>
                  <span className="font-semibold tnum">{php(x.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="rounded-2xl bg-white shadow-card">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <h2 className="mr-auto font-semibold">{who === 'store' ? 'Orders' : 'Jobs'}</h2>
          <select aria-label="Date range" className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm" value={range} onChange={(e) => { setRange(e.target.value); setPage(1) }}>
            {RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button className="rounded-lg border border-line px-2.5 py-1.5 text-sm font-semibold" onClick={() => downloadCsv(`${path}?${qs}&format=csv`, `lazeeph-${who}-${from}-to-${to}.csv`, scope)}>CSV</button>
        </div>
        <p className="px-4 pt-3 text-sm text-ink-3">{shortDate(d.range.from)} – {shortDate(d.range.to)}: {earnedWord.toLowerCase()} <b className="text-ink">{php(d.totals.earned)}</b> · fee <b className="text-ink">{php(d.totals.fees)}</b> · kept <b className="text-ink">{php(d.totals.kept)}</b></p>
        {!d.entries.data.length ? <p className="px-4 py-8 text-center text-ink-3">Nothing delivered in this period.</p> : (
          <ul className="divide-y divide-line">
            {d.entries.data.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{who === 'store' ? e.reference : e.store ?? e.reference}</p>
                  <p className="text-xs text-ink-3">{TYPE_LABEL[e.type]} · {dateTime(e.at)}{who === 'rider' ? ` · ${e.reference}` : ''}</p>
                </div>
                <div className="shrink-0 text-right tnum">
                  <p className="font-semibold">{php(e.earned)}</p>
                  <p className="text-xs text-ink-3">fee {php(e.fee)} · keep {php(e.earned - e.fee)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {d.entries.last_page > 1 && (
          <div className="flex items-center justify-between border-t border-line px-4 py-2 text-sm">
            <button className="font-semibold text-brand disabled:text-ink-4" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
            <span className="text-ink-3">Page {page} of {d.entries.last_page}</span>
            <button className="font-semibold text-brand disabled:text-ink-4" disabled={page >= d.entries.last_page} onClick={() => setPage(page + 1)}>Older</button>
          </div>
        )}
      </section>

      {d.statements.length > 0 && (
        <section className="rounded-2xl bg-white shadow-card">
          <h2 className="border-b border-line px-4 py-3 font-semibold">Weekly bills from LazeePH</h2>
          <ul className="divide-y divide-line">
            {d.statements.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0"><p className="font-medium">{week(s)}</p><p className="text-xs text-ink-3">{s.number} · {s.jobs} orders · due {shortDate(s.due_on)}</p></div>
                <div className="shrink-0 text-right"><p className="font-semibold tnum">{php(s.amount_due)}</p><span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${tone[s.status]}`}>{STATUS_LABEL[s.status]}</span></div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
