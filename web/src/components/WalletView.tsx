import { useState } from 'react'
import { api, type Scope } from '../lib/api'
import { usePoll } from '../lib/hooks'
import { dateTime, peso } from '../lib/format'
import { Banner, Spinner } from './ui'
import { ListSkeleton } from './Skeleton'

export type WalletTx = { id: number; reference: string; type: 'cash_in' | 'job_fee' | 'refund' | 'adjustment'; amount: number; method: string | null; method_label: string | null; status: 'pending' | 'completed' | 'failed' | 'cancelled'; note: string | null; at: string }
type Wallet = { enabled: boolean; balance: number; promo_credit?: number; methods: { key: string; label: string }[]; min_cash_in: number; max_cash_in: number; transactions: WalletTx[] }

const TYPE: Record<WalletTx['type'], string> = { cash_in: 'Cash-in', job_fee: 'LazeePH job fee', refund: 'Refund', adjustment: 'Adjustment' }
const STATUS: Record<WalletTx['status'], string> = { pending: 'Waiting for payment', completed: 'Done', failed: 'Failed', cancelled: 'Cancelled' }
const QUICK = [100, 200, 500, 1000]

/**
 * E-wallet: balance, cash-in and history. Riders: prepaid credits that pay LazeePH's job fees, never withdrawn or
 * sent to anyone. Not live yet: no payment provider is connected, so cash-in shows "not available yet".
 */
export default function WalletView({ path, scope, who }: { path: string; scope: Scope; who: 'rider' | 'passenger' }) {
  const { data: w, error } = usePoll<Wallet>(path, 60000, scope)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  if (error && !w) return <Banner tone="error">{error.message}</Banner>
  if (!w) return <ListSkeleton rows={4} />
  const n = Number(amount)
  const valid = n >= w.min_cash_in && n <= w.max_cash_in && !!method

  const cashIn = async () => {
    setBusy(true); setMsg(null)
    try { await api(`${path}/cash-in`, { scope, body: { amount: n, method } }) } catch (e: any) { setMsg(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      {!w.enabled && <Banner tone="info"><b>Coming soon.</b> Cash-in by GCash, Maya or over the counter isn't open yet. You can look around; nothing is charged.</Banner>}

      <section className="rounded-2xl bg-brand p-6 text-white">
        <p className="text-sm text-white">{who === 'rider' ? 'Fee credits' : 'Wallet balance'}</p>
        <p className="mt-1 text-3xl font-bold tnum">{peso(w.balance)}</p>
        {who === 'rider' && <p className="mt-2 text-xs text-white">Credits pay your LazeePH fee on each job. They can't be withdrawn or sent to anyone.</p>}
      </section>

      {who === 'rider' && !!w.promo_credit && (
        <section className="rounded-2xl bg-orange-50 p-4 text-orange-900">
          <p className="text-sm font-semibold">LazeePH promo credit: {peso(w.promo_credit)}</p>
          <p className="mt-0.5 text-xs">What LazeePH owes you for promo orders. It pays your next job fees first, before your own credits.</p>
        </section>
      )}

      <section className="rounded-2xl bg-white p-4 shadow-card">
        <h3 className="font-semibold">Cash in</h3>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {QUICK.filter((q) => q >= w.min_cash_in && q <= w.max_cash_in).map((q) => (
            <button key={q} type="button" onClick={() => setAmount(String(q))} className={`rounded-xl border py-2 text-sm font-semibold tnum ${Number(amount) === q ? 'border-brand bg-orange-50 text-brand-700' : 'border-line'}`}>{peso(q)}</button>
          ))}
        </div>
        <label className="label mt-3" htmlFor="cash-in-amount">Amount</label>
        <input id="cash-in-amount" className="field" type="number" inputMode="numeric" min={w.min_cash_in} max={w.max_cash_in} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`${peso(w.min_cash_in)} to ${peso(w.max_cash_in)}`} />
        <p className="label mt-3">Pay with</p>
        <div className="grid grid-cols-3 gap-2">
          {w.methods.map((m) => (
            <button key={m.key} type="button" onClick={() => setMethod(m.key)} className={`rounded-xl border px-2 py-2.5 text-sm font-semibold ${method === m.key ? 'border-brand bg-orange-50 text-brand-700' : 'border-line'}`}>{m.label}</button>
          ))}
        </div>
        <button type="button" className="btn-brand mt-4 w-full" disabled={!valid || busy} onClick={cashIn}>{busy ? <Spinner /> : w.enabled ? `Cash in ${n ? peso(n) : ''}` : 'Cash in (coming soon)'}</button>
        {msg && <p className="mt-2 text-sm text-ink-2" role="status">{msg}</p>}
      </section>

      <section className="rounded-2xl bg-white shadow-card">
        <h3 className="px-4 pt-4 font-semibold">History</h3>
        {!w.transactions.length ? <p className="px-4 py-6 text-center text-sm text-ink-3">No wallet transactions yet.</p> : (
          <ul className="divide-y divide-line">
            {w.transactions.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{TYPE[t.type]}{t.method_label ? ` · ${t.method_label}` : ''}</p>
                  <p className="text-xs text-ink-3">{dateTime(t.at)} · {t.reference} · {STATUS[t.status]}</p>
                </div>
                <p className={`shrink-0 font-semibold tnum ${t.amount >= 0 ? 'text-emerald-700' : ''}`}>{t.amount >= 0 ? '+' : '−'}{peso(Math.abs(t.amount))}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
