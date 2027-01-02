import { useState, type FormEvent } from 'react'
import { act, apost, change, ErrorNote, Loading, PageHead, Pill, swap, useLoad, toast } from './aui'
import DataTable, { type Col } from './DataTable'
import DeliveryPricing from './DeliveryPricing'

type Fees = { store_commission_pct: number; job_fee: number; job_fee_pabakal: number; job_fee_padala: number }
type Change = {
  id: number; rates: Fees; previous: Fees; effective_at: string; note: string; status: 'scheduled' | 'in_effect' | 'replaced' | 'cancelled'
  by: string | null; created_at: string | null; cancelled_by: string | null
}
type Data = { city: { id: number; name: string }; rates: Fees & { enabled: boolean }; next: Change | null; changes: Change[]; can_edit: boolean }

const FIELDS: { key: keyof Fees; label: string; unit: string; step: number; max: number }[] = [
  { key: 'job_fee', label: 'Per Kaon delivery', unit: '₱', step: 0.25, max: 50 },
  { key: 'store_commission_pct', label: 'Store commission', unit: '%', step: 0.5, max: 30 },
]
const show = (f: (typeof FIELDS)[number], v: number) => (f.unit === '%' ? `${v}%` : `₱${Number.isInteger(v) ? v : v.toFixed(2)}`)
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const TONE = { scheduled: 'amber', in_effect: 'green', replaced: 'slate', cancelled: 'red' } as const
const LABEL = { scheduled: 'Scheduled', in_effect: 'In effect', replaced: 'Replaced', cancelled: 'Cancelled' }
/** The value for a datetime-local field, in the phone/PC's own time zone. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

/** Super admin: LazeePH's charge rates. A change starts on its date; jobs taken before it keep the old rate. */
export default function ChargeRates() {
  const { data, reload, setData } = useLoad<Data>('/admin/billing/rate-changes')
  const [form, setForm] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!data) return <Loading />
  const r = data.rates

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const at = String(f.get('effective_at') || '')
    setErr(null); setBusy(true)
    try {
      await apost('/admin/billing/rate-changes', {
        city_id: data.city.id, note: f.get('note'),
        effective_at: at ? new Date(at).toISOString() : null,
        ...Object.fromEntries(FIELDS.map((x) => [x.key, Number(f.get(x.key))])),
      })
      toast.ok('Rate change scheduled'); setForm(false); reload()
    } catch (x: any) { setErr(x.message) } finally { setBusy(false) }
  }
  const cancel = async (c: Change) => {
    if (!confirm(`Cancel the rate change set for ${when(c.effective_at)}?`)) return
    void act(() => apost(`/admin/billing/rate-changes/${c.id}/cancel`), { done: 'Rate change cancelled', after: reload,
      apply: () => change(setData, (d) => ({ ...d, changes: swap(d.changes, c.id, { status: 'cancelled' } as Partial<Change>) })) })
  }

  const cols: Col<Change>[] = [
    { key: 'starts', label: 'Starts', className: 'whitespace-nowrap', sort: (c) => c.effective_at, text: (c) => when(c.effective_at), render: (c) => when(c.effective_at) },
    ...FIELDS.map((f): Col<Change> => ({
      key: f.key, label: { job_fee_pabakal: 'Pabakal', job_fee_padala: 'Padala', job_fee: 'Kaon', store_commission_pct: 'Store' }[f.key], className: 'whitespace-nowrap', sort: (c) => c.rates[f.key],
      render: (c) => <>{show(f, c.rates[f.key])}{c.previous[f.key] !== c.rates[f.key] && <span className="ml-1 text-xs text-console-mute">was {show(f, c.previous[f.key])}</span>}</>,
    })),
    { key: 'note', label: 'Reason', className: 'max-w-xs truncate', sort: (c) => c.note, render: (c) => <span title={c.note}>{c.note}</span> },
    { key: 'by', label: 'Approved by', sort: (c) => c.by, render: (c) => c.by ?? '—' },
    { key: 'status', label: 'Status', sort: (c) => LABEL[c.status], text: (c) => `${LABEL[c.status]} ${c.cancelled_by ?? ''}`,
      render: (c) => <><Pill tone={TONE[c.status]}>{LABEL[c.status]}</Pill>{c.cancelled_by && <span className="ml-1 text-xs text-console-mute">by {c.cancelled_by}</span>}</> },
    { key: 'act', label: '', render: (c) => data.can_edit && c.status === 'scheduled' && <button className="c-btn-ghost text-xs" onClick={() => cancel(c)}>Cancel</button> },
  ]

  return (
    <div className="space-y-6">
      <PageHead title="Charge rates" subtitle={`What LazeePH charges in ${data.city.name}. Kaon and store rates start on the date you choose; Pabakal and Padala changes apply to new jobs at once. Jobs taken before a change keep the rate they started with.`}
        actions={data.can_edit && !form ? <button className="c-btn-primary" onClick={() => setForm(true)}>New rates</button> : undefined} />

      <section className="grid gap-3 sm:grid-cols-4">
        {FIELDS.map((f) => (
          <div key={f.key} className="c-panel p-4">
            <p className="text-xs text-console-mute">{f.label}</p>
            <p className="mt-1 text-2xl font-semibold text-white">{show(f, r[f.key])}</p>
            {data.next && data.next.rates[f.key] !== r[f.key] && (
              <p className="mt-1 text-xs text-amber-300">{show(f, data.next.rates[f.key])} from {when(data.next.effective_at)}</p>
            )}
          </div>
        ))}
      </section>
      <DeliveryPricing />
      {!r.enabled && <p className="text-sm text-amber-300">Charging is turned off on the Billing page, so no fees are recorded right now.</p>}

      {form && (
        <form onSubmit={save} className="c-panel space-y-4 p-4">
          <h2 className="font-semibold text-white">New rates</h2>
          <div className="grid gap-3 sm:grid-cols-4">
            {FIELDS.map((f) => (
              <label key={f.key} className="text-xs text-console-mute">{f.label} ({f.unit})
                <input name={f.key} type="number" step={f.step} min={0} max={f.max} required defaultValue={r[f.key]} className="c-field mt-1" />
              </label>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-console-mute">Starts on
              <input name="effective_at" type="datetime-local" min={localInput(new Date())} defaultValue={localInput(new Date(Date.now() + 86400000))} className="c-field mt-1" />
              <span className="mt-1 block">Leave as is for tomorrow at this time, or pick a date. Clear it to start now.</span>
            </label>
            <label className="text-xs text-console-mute">Reason (kept in the history)
              <input name="note" required minLength={3} maxLength={200} placeholder="e.g. Fuel prices went up" className="c-field mt-1" />
            </label>
          </div>
          <p className="text-xs text-console-mute">Riders and stores see the new rate and its start date on their earnings page before it starts.</p>
          <div className="flex gap-2">
            <button className="c-btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Approve rates'}</button>
            <button type="button" className="c-btn-ghost" onClick={() => setForm(false)}>Cancel</button>
          </div>
          <ErrorNote error={err} />
        </form>
      )}

      <DataTable<Change> title="History" rows={data.changes} rowKey={(c) => c.id} columns={cols} defaultSort={{ k: 'starts', dir: 'desc' }}
        searchPlaceholder="Search reason, who approved, status" empty="No changes yet. The starting rates are in use."
        rowClassName={(c) => (c.status === 'cancelled' ? 'opacity-60' : '')} />
    </div>
  )
}
