import { useMemo, useState, type FormEvent } from 'react'
import { Modal } from '../../components/ui'
import { useConfig } from '../../lib/config'
import { ErrorNote, PageHead, Pill, Stat, apost, toast } from './aui'
import { BarChart, Delta, PRESETS, RangeBar, type By } from './charts'
import DataTable, { type Col, type Paged } from './DataTable'

type Donation = {
  id: number; received_on: string; amount: number; channel: string; channel_label: string; void: boolean
  reference?: string | null; donor_name?: string | null; note?: string | null; recorded_by?: string | null; voided_by?: string | null; void_reason?: string | null
}
type Data = {
  can_record: boolean; channels: Record<string, string>
  totals: { today: number; week: number; month: number; year: number; all_time: number }
  range: { from: string; to: string; by: 'day' | 'week' | 'month'; total: number; count: number; previous: number; average: number }
  series: { key: string; label: string; amount: number; count: number }[]
  donations: Paged<Donation>
}
const money = (n: number) => `₱${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' })
const today = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` }

/**
 * Support LazeePH donations: money given straight to LazeePH's own GCash or bank account. The app never sees it, so the
 * super admin records each one here; the super admin, LazeePH staff and partners see the totals by day, week and month.
 * Partners see amounts and dates only, never who gave.
 */
export default function Donations() {
  const { platform } = useConfig()
  const [preset, setPreset] = useState('30d')
  const [by, setBy] = useState<By>('auto')
  const [f, setF] = useState({ channel: '', status: '' })
  const [info, setInfo] = useState<Omit<Data, 'donations'> | null>(null)
  const [adding, setAdding] = useState(false)
  const [voiding, setVoiding] = useState<Donation | null>(null)
  const [reload, setReload] = useState(0)
  const [from, to] = useMemo(() => PRESETS.find((p) => p.k === preset)!.range(), [preset])
  const qs = new URLSearchParams({ from, to, ...(by !== 'auto' ? { by } : {}), ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }).toString()
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const full = !!info?.can_record
  const accounts = platform.support ?? []
  const r = info?.range

  const cols: Col<Donation>[] = [
    { key: 'date', label: 'Received', sort: true, className: 'whitespace-nowrap', render: (d) => day(d.received_on) },
    { key: 'amount', label: 'Amount', sort: true, render: (d) => <span className={`font-semibold tabular-nums ${d.void ? 'text-console-mute line-through' : 'text-emerald-300'}`}>{money(d.amount)}</span> },
    { key: 'channel', label: 'Channel', sort: true, render: (d) => d.channel_label },
    ...(full ? [
      { key: 'donor', label: 'From', render: (d: Donation) => d.donor_name ?? <span className="text-console-mute">Anonymous</span> },
      { key: 'reference', label: 'Reference', className: 'font-mono text-xs', render: (d: Donation) => d.reference ?? '—' },
      { key: 'note', label: 'Note', className: 'max-w-xs truncate text-xs', render: (d: Donation) => <span title={d.note ?? ''}>{d.note ?? '—'}</span> },
      { key: 'by', label: 'Recorded by', className: 'text-xs', render: (d: Donation) => d.recorded_by ?? '—' },
    ] : []),
    { key: 'status', label: 'Status', render: (d) => d.void
      ? <><Pill tone="red">Voided</Pill>{d.void_reason && <p className="mt-0.5 max-w-[12rem] truncate text-xs text-console-mute" title={d.void_reason}>{d.voided_by ? `${d.voided_by}: ` : ''}{d.void_reason}</p>}</>
      : <Pill tone="green">Counted</Pill> },
    ...(full ? [{ key: 'act', label: '', render: (d: Donation) => !d.void && <button className="c-btn-ghost text-xs" onClick={() => setVoiding(d)}>Void</button> }] : []),
  ]

  return (
    <div className="space-y-6">
      <PageHead title="Support LazeePH donations"
        subtitle="Voluntary gifts that help keep LazeePH running. They go straight to LazeePH's own account, outside the app, so each one is recorded here from that account."
        actions={full ? <button className="c-btn-primary" onClick={() => setAdding(true)}>Record a donation</button> : undefined} />

      {!accounts.length && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          No donation account is set yet, so passengers see "Coming soon" and nothing can come in. Add one in the server settings (SUPPORT_* in .env) when it is ready.
        </p>
      )}

      {info && (
        <section className="grid gap-3 sm:grid-cols-5">
          <Stat label="Today" value={money(info.totals.today)} />
          <Stat label="This week" value={money(info.totals.week)} sub="From Monday" />
          <Stat label="This month" value={money(info.totals.month)} />
          <Stat label="This year" value={money(info.totals.year)} />
          <Stat label="All time" value={money(info.totals.all_time)} />
        </section>
      )}

      <div>
        <RangeBar preset={preset} setPreset={setPreset} by={by} setBy={setBy} from={from} to={to} />
        {r && info && (
          <div className="space-y-3">
            <section className="grid gap-3 sm:grid-cols-3">
              <Stat label="In this range" value={money(r.total)} sub={`${r.count} donation${r.count === 1 ? '' : 's'}`} />
              <Stat label="Average gift" value={money(r.average)} />
              <Stat label="Before this range" value={<span className="flex items-baseline gap-2">{money(r.previous)} <span className="text-sm"><Delta now={r.total} before={r.previous} /></span></span>} sub="Same number of days just before" />
            </section>
            <BarChart title={`donations per ${r.by}`} series={info.series}
              metrics={[{ k: 'amount', label: 'Amount', money: true }, { k: 'count', label: 'Donations' }]} />
          </div>
        )}
      </div>

      <DataTable<Donation> title="Donations" source={`/admin/donations?${qs}`} pick={(j: Data) => j.donations} onLoaded={(j: Data) => setInfo(j)}
        reloadKey={reload} rowKey={(d) => d.id} columns={cols} defaultSort={{ k: 'date', dir: 'desc' }}
        searchPlaceholder={full ? 'Name, note or exact reference' : 'Search'} rowClassName={(d) => (d.void ? 'opacity-60' : '')}
        empty="No donations in this range."
        filters={<>
          <select className="c-field w-auto" value={f.channel} onChange={(e) => set('channel', e.target.value)} aria-label="Channel">
            <option value="">All channels</option>{Object.entries(info?.channels ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="c-field w-auto" value={f.status} onChange={(e) => set('status', e.target.value)} aria-label="Status">
            <option value="">Counted and voided</option><option value="counted">Counted</option><option value="voided">Voided</option>
          </select>
        </>} />

      {adding && info && <Record channels={info.channels} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setReload((n) => n + 1) }} />}
      {voiding && <Void d={voiding} onClose={() => setVoiding(null)} onSaved={() => { setVoiding(null); setReload((n) => n + 1) }} />}
    </div>
  )
}

/** Record one donation seen in LazeePH's account. The reference stops the same gift being counted twice. */
function Record({ channels, onClose, onSaved }: { channels: Record<string, string>; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    setBusy(true); setErr(null)
    try {
      await apost('/admin/donations', { ...f, amount: Number(f.amount), reference: f.reference || null, donor_name: f.donor_name || null, note: f.note || null })
      toast.ok(`Donation of ${money(Number(f.amount))} recorded`); onSaved()
    } catch (x: any) { setErr(x.message); toast.err(`Not saved. ${x.message}`) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Record a donation" dark>
      <form onSubmit={save} className="space-y-3 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-console-mute">Received on<input name="received_on" type="date" required max={today()} defaultValue={today()} className="c-field mt-1" /></label>
          <label className="text-console-mute">Amount (₱)<input name="amount" type="number" inputMode="decimal" step="0.01" min={1} max={1000000} required className="c-field mt-1" /></label>
          <label className="text-console-mute">Channel
            <select name="channel" required className="c-field mt-1" defaultValue="gcash">{Object.entries(channels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <label className="text-console-mute">Reference (from the receipt)<input name="reference" maxLength={80} className="c-field mt-1 font-mono" placeholder="e.g. GCash ref no." /></label>
        </div>
        <label className="block text-console-mute">From (leave empty if anonymous)<input name="donor_name" maxLength={80} className="c-field mt-1" /></label>
        <label className="block text-console-mute">Note<input name="note" maxLength={200} className="c-field mt-1" placeholder="Optional" /></label>
        <p className="text-xs text-console-mute">Record only money you can see in LazeePH's account. Partners see the amount and date, never the name or reference.</p>
        <ErrorNote error={err} />
        <div className="flex justify-end gap-2 border-t border-console-line pt-4">
          <button type="button" className="c-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="c-btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Record donation'}</button>
        </div>
      </form>
    </Modal>
  )
}

/** A wrong entry is voided with a reason, never deleted: it stays in the list but no longer counts. */
function Void({ d, onClose, onSaved }: { d: Donation; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const go = async () => {
    if (reason.trim().length < 3) { setErr('Write why it is wrong.'); return }
    setBusy(true); setErr(null)
    try { await apost(`/admin/donations/${d.id}/void`, { reason: reason.trim() }); toast.ok('Donation voided. It no longer counts.'); onSaved() }
    catch (x: any) { setErr(x.message); toast.err(x.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Void this donation" dark>
      <div className="space-y-3 text-sm">
        <p>{money(d.amount)} · {d.channel_label} · {day(d.received_on)}</p>
        <label className="block text-console-mute">Reason<input className="c-field mt-1" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Recorded twice" /></label>
        <ErrorNote error={err} />
        <div className="flex justify-end gap-2 border-t border-console-line pt-4">
          <button className="c-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="c-btn-primary" disabled={busy} onClick={go}>Void donation</button>
        </div>
      </div>
    </Modal>
  )
}
