import { useState } from 'react'
import { Modal } from '../../components/ui'
import { ErrorNote, PageHead, Pill, Stat, apost, can, toast, useStaff } from './aui'
import DataTable, { type Col, type Paged } from './DataTable'

type Tx = { id: number; reference: string; type: 'cash_in' | 'job_fee' | 'refund' | 'adjustment'; amount: number; method_label: string | null; status: 'pending' | 'completed' | 'failed' | 'cancelled'; note: string | null; at: string; owner_type: 'rider' | 'passenger'; user: string | null; provider_ref: string | null }
type Data = {
  settings: { enabled: boolean; riders_visible: boolean; passengers_visible: boolean; min_cash_in: number; max_cash_in: number; methods: string[] }
  cities: { id: number; name: string }[]
  totals: { held: number; cash_in_today: number; cash_in_month: number; pending: number; wallets: number }
  transactions: Paged<Tx>
}
const money = (n: number) => `₱${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const TYPE = { cash_in: 'Cash-in', job_fee: 'Job fee', refund: 'Refund', adjustment: 'Adjustment' }
const TONE = { pending: 'amber', completed: 'green', failed: 'red', cancelled: 'slate' } as const

const COLS: Col<Tx>[] = [
  { key: 'date', label: 'When', sort: true, className: 'text-xs', render: (t) => new Date(t.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) },
  { key: 'reference', label: 'Reference', className: 'font-mono text-xs', render: (t) => <>{t.reference}{t.provider_ref && <p className="text-console-mute">{t.provider_ref}</p>}</> },
  { key: 'who', label: 'Who', render: (t) => <>{t.user}<p className="text-xs text-console-mute">{t.owner_type === 'rider' ? 'Rider' : 'Passenger'}</p></> },
  { key: 'type', label: 'Type', sort: true, render: (t) => TYPE[t.type] },
  { key: 'method', label: 'Method', sort: true, className: 'text-xs', render: (t) => t.method_label ?? '—' },
  { key: 'amount', label: 'Amount', sort: true, render: (t) => <span className={`font-semibold tabular-nums ${t.amount >= 0 ? 'text-emerald-300' : 'text-white'}`}>{t.amount >= 0 ? '+' : '−'}{money(Math.abs(t.amount))}</span> },
  { key: 'status', label: 'Status', sort: true, render: (t) => <Pill tone={TONE[t.status]}>{t.status === 'pending' ? 'Waiting' : t.status[0].toUpperCase() + t.status.slice(1)}</Pill> },
]

/** Super admin and LazeePH staff: e-wallet cash-ins and wallet movements; confirm or reject a waiting top-up. */
export default function Wallet() {
  const staff = useStaff()
  const canConfirm = can(staff, 'wallet.confirm')
  const [open, setOpen] = useState<Tx | null>(null)
  const [reload, setReload] = useState(0)
  const cols: Col<Tx>[] = canConfirm ? [...COLS, { key: 'act', label: '', render: (t) => t.type === 'cash_in' && t.status === 'pending'
    ? <button className="c-btn-primary px-3 py-1 text-xs" onClick={() => setOpen(t)}>Check</button> : null }] : COLS
  const [f, setF] = useState({ status: '', type: '', owner_type: '', city_id: '' })
  // Settings, totals and cities come in the same answer as the transactions page; the table hands them over.
  const [info, setInfo] = useState<Omit<Data, 'transactions'> | null>(null)
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const s = info?.settings

  return (
    <div className="space-y-6">
      <PageHead title="E-wallet and cash-ins" subtitle="Riders' prepaid fee credits (and, later, passengers' wallets). Credits only pay LazeePH's job fees; they can't be withdrawn or sent." />

      {s && !s.enabled && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          Not live yet: no payment provider (GCash, Maya, over the counter) is connected, so nobody can cash in. Riders {s.riders_visible ? 'can see' : "can't see"} the Wallet screen marked "coming soon"; passengers {s.passengers_visible ? 'can see it' : "can't see it yet"}.
        </p>
      )}

      {info && s && (
        <section className="grid gap-3 sm:grid-cols-5">
          <Stat label="Held in wallets" value={money(info.totals.held)} sub={`${info.totals.wallets} wallets`} />
          <Stat label="Cash-in today" value={money(info.totals.cash_in_today)} />
          <Stat label="Cash-in this month" value={money(info.totals.cash_in_month)} />
          <Stat label="Waiting for payment" value={info.totals.pending} />
          <Stat label="Cash-in limits" value={<span className="text-base">{money(s.min_cash_in)} – {money(s.max_cash_in)}</span>} sub={s.methods.join(', ')} />
        </section>
      )}

      <DataTable<Tx> title="Transactions" source={`/admin/wallet/transactions${qs ? `?${qs}` : ''}`} pick={(j: Data) => j.transactions} onLoaded={(j: Data) => setInfo(j)}
        reloadKey={reload} rowKey={(t) => t.id} columns={cols} defaultSort={{ k: 'date', dir: 'desc' }} searchPlaceholder="Name or exact reference"
        filters={<>
          {(info?.cities.length ?? 0) > 1 && (
            <select className="c-field w-auto" value={f.city_id} onChange={(e) => set('city_id', e.target.value)} aria-label="City">
              <option value="">All cities</option>{info!.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <select className="c-field w-auto" value={f.type} onChange={(e) => set('type', e.target.value)} aria-label="Type">
            <option value="">All types</option>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="c-field w-auto" value={f.status} onChange={(e) => set('status', e.target.value)} aria-label="Status">
            <option value="">Any status</option><option value="pending">Waiting for payment</option><option value="completed">Done</option><option value="failed">Failed</option><option value="cancelled">Cancelled</option>
          </select>
          <select className="c-field w-auto" value={f.owner_type} onChange={(e) => set('owner_type', e.target.value)} aria-label="Whose wallet">
            <option value="">Riders and passengers</option><option value="rider">Riders</option><option value="passenger">Passengers</option>
          </select>
        </>} />
      {open && <CheckTopUp t={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); setReload((n) => n + 1) }} />}
    </div>
  )
}

/** Confirm only after the money is seen in LazeePH's GCash/Maya/counter records; the payment reference is required. */
function CheckTopUp({ t, onClose, onSaved }: { t: Tx; onClose: () => void; onSaved: () => void }) {
  const [ref, setRef] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const decide = async (decision: 'confirm' | 'reject') => {
    if (decision === 'confirm' && !ref.trim()) { setErr('Type the payment reference from the GCash, Maya or counter receipt first.'); return }
    if (decision === 'reject' && !note.trim()) { setErr('Write the reason first. The customer sees it.'); return }
    setBusy(true); setErr(null)
    try { await apost(`/admin/wallet/transactions/${t.id}/decide`, { decision, provider_ref: ref.trim() || undefined, note: note.trim() || undefined }); toast.ok(decision === 'confirm' ? 'Top-up confirmed. The balance is updated.' : 'Top-up rejected.'); onSaved() }
    catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Check this top-up" dark>
      <div className="space-y-4 text-sm">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <dt className="text-console-mute">Who</dt><dd>{t.user} ({t.owner_type === 'rider' ? 'rider' : 'passenger'})</dd>
          <dt className="text-console-mute">Amount</dt><dd className="font-semibold tabular-nums">{money(t.amount)}</dd>
          <dt className="text-console-mute">Method</dt><dd>{t.method_label ?? '—'}</dd>
          <dt className="text-console-mute">Our reference</dt><dd className="font-mono text-xs">{t.reference}</dd>
        </dl>
        <p className="text-xs text-console-mute">Confirm only when this exact amount is in LazeePH's {t.method_label ?? 'payment'} records. One payment reference can confirm only one top-up.</p>
        <div><label htmlFor="w-ref" className="mb-1 block text-console-mute">Payment reference (to confirm)</label>
          <input id="w-ref" className="c-field font-mono" maxLength={80} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. the GCash reference number" /></div>
        <div><label htmlFor="w-note" className="mb-1 block text-console-mute">Reason (required to reject)</label>
          <input id="w-note" className="c-field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. No payment found for this amount" /></div>
        <ErrorNote error={err} />
        <div className="flex justify-end gap-2 border-t border-console-line pt-4">
          <button className="c-btn-ghost" disabled={busy} onClick={() => decide('reject')}>Reject</button>
          <button className="c-btn-primary" disabled={busy} onClick={() => decide('confirm')}>Confirm top-up</button>
        </div>
      </div>
    </Modal>
  )
}
