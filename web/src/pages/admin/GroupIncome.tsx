import { useMemo, useState, type FormEvent } from 'react'
import { Modal } from '../../components/ui'
import { dateTime } from '../../lib/format'
import { php, shortDate } from '../../lib/billing'
import { apost, can, ErrorNote, Loading, PageHead, Pill, Stat, Table, useLoad, useStaff } from './aui'
import { BarChart, PRESETS } from './charts'

type Sum = { jobs: number; fees: number; extra_fees: number; share: number; klik_fees: number; net: number; cash_received: number }
type Period = 'day' | 'week' | 'month' | 'year'
type ReportRow = { start: string; end: string; jobs: number; fees: number; extra_fees: number; share: number; klik_fees: number; net: number; cash: number }
type Group = { share_type: 'fixed' | 'percent'; share_value: number; share_extra?: number }
type RiderRow = { id: number; name: string | null; code: string | null; jobs: number; fees: number; share: number; remitted: number; balance: number }
type Remittance = { id: number; at: string; amount: number; rider: { id: number; name: string | null; code: string | null }; receipt_no: string | null; note: string | null; by: string | null; voided: boolean; void_reason: string | null }
type Income = {
  group: { id: number; name: string } & Group
  limits: { percent: number; fixed: number; extra: number }
  range: { from: string; to: string }
  totals: Sum; today: Sum; this_week: Sum; this_month: Sum; this_year: Sum; outstanding: number
  riders: RiderRow[]; remittances: Remittance[]
}

const shareText = (g: Group) => (g.share_value <= 0 ? 'No share set' : g.share_type === 'percent' ? `${g.share_value}% of each delivery fee`
  : `₱${g.share_value} per job${g.share_extra ? ` + ₱${g.share_extra} per extra store` : ''}`)

const PERIODS: { k: Period; label: string; sum: 'today' | 'this_week' | 'this_month' | 'this_year'; now: string }[] = [
  { k: 'day', label: 'Daily', sum: 'today', now: 'Today' },
  { k: 'week', label: 'Weekly', sum: 'this_week', now: 'This week' },
  { k: 'month', label: 'Monthly', sum: 'this_month', now: 'This month' },
  { k: 'year', label: 'Yearly', sum: 'this_year', now: 'This year' },
]
const periodLabel = (by: Period, start: string) => {
  const d = new Date(start + 'T00:00:00')
  if (by === 'day') return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
  if (by === 'week') return `Wk of ${d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}`
  if (by === 'month') return d.toLocaleDateString('en-PH', { month: 'short', year: 'numeric' })
  return String(d.getFullYear())
}

/**
 * Rider group owner: the group's income, cash only. Riders keep the delivery fee in cash; the group's share of
 * each job is recorded here, riders hand that cash to the owner, and the owner records it with a receipt number.
 */
export function GroupIncome() {
  const staff = useStaff()
  const canEdit = can(staff, 'riders.approve')
  const [preset, setPreset] = useState('30d')
  const [from, to] = useMemo(() => PRESETS.find((p) => p.k === preset)!.range(), [preset])
  const { data: d, error, reload } = useLoad<Income>(`/admin/my-group/income?from=${from}&to=${to}`)
  const [editShare, setEditShare] = useState(false)
  const [cashFor, setCashFor] = useState<RiderRow | null>(null)
  const [voiding, setVoiding] = useState<Remittance | null>(null)
  const [by, setBy] = useState<Period>('day')
  const rep = useLoad<{ by: Period; rows: ReportRow[] }>(`/admin/my-group/income/report?by=${by}`)
  const per = PERIODS.find((p) => p.k === by)!

  return (
    <>
      <PageHead title="Group income" subtitle={`Your riders collect the delivery fee in cash. ${d?.group.name ?? 'Your group'}’s share of each job is recorded here; riders hand it to you, and you record the cash you receive.`} />
      <ErrorNote error={error} />
      {!d ? <Loading /> : (
        <div className="space-y-5">
          <section className="c-panel flex flex-wrap items-center gap-3 p-4">
            <div className="mr-auto">
              <p className="text-xs text-console-mute">Group share</p>
              <p className="text-lg font-semibold text-white">{shareText(d.group)}</p>
              <p className="mt-0.5 text-xs text-console-mute">{d.group.share_value > 0 ? `On a ₱40 delivery: the group gets ${php(cut(d.group, 40))}, the rider keeps ${php(40 - cut(d.group, 40))}. With 2 extra stores (₱80): the group gets ${php(cut(d.group, 80, 2))}. LazeePH’s fee per job is paid from the group’s share.` : 'Set a share so the group earns from every job its riders deliver.'}</p>
            </div>
            {canEdit && <button className="c-btn-ghost" onClick={() => setEditShare(true)}>Change share</button>}
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Income period">
              <h2 className="mr-auto font-semibold text-white">Income</h2>
              {PERIODS.map((p) => <button key={p.k} role="tab" aria-selected={by === p.k} className={`c-tab ${by === p.k ? 'c-tab-on' : ''}`} onClick={() => setBy(p.k)}>{p.label}</button>)}
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={`${per.now} · group share`} value={php(d[per.sum].share)} sub={`${d[per.sum].jobs} jobs · fees collected ${php(d[per.sum].fees)}`} />
              <Stat label={`${per.now} · after LazeePH fees`} value={php(d[per.sum].net)} sub={`LazeePH fees ${php(d[per.sum].klik_fees)}`} />
              <Stat label={`Cash received · ${per.now.toLowerCase()}`} value={php(d[per.sum].cash_received)} sub={d[per.sum].extra_fees > 0 ? `Fees incl. ${php(d[per.sum].extra_fees)} from extra stores` : undefined} />
              <Stat label="Still with riders" value={php(d.outstanding)} sub={d.outstanding > 0 ? 'Collect it from the riders below' : 'All handed over'} />
            </div>
            <ErrorNote error={rep.error} />
            {rep.data && rep.data.by === by && (
              <BarChart title={`${per.label.toLowerCase()}, newest on the right`}
                series={[...rep.data.rows].reverse().map((r) => ({ key: r.start, label: periodLabel(by, r.start), ...r }))}
                metrics={[{ k: 'share', label: 'Group share', money: true }, { k: 'net', label: 'After LazeePH fees', money: true }, { k: 'fees', label: 'Fees collected', money: true },
                  { k: 'extra_fees', label: 'From extra stores', money: true }, { k: 'jobs', label: 'Jobs' }, { k: 'cash', label: 'Cash received', money: true }]}
                extra={(r) => `${r.jobs} jobs · fees ${php(Number(r.fees))}${Number(r.extra_fees) ? ` (₱${r.extra_fees} extra stores)` : ''}`} />
            )}
            <p className="text-xs text-console-mute">Delivery fees are not all the same: they depend on distance, and each extra Pabakal store adds ₱20. Every job is recorded with the fee the rider actually collected, so these totals are always the real amounts.</p>
          </section>

          <section className="c-panel">
            <div className="flex flex-wrap items-center gap-2 border-b border-console-line p-3">
              <h2 className="mr-auto font-semibold text-white">Riders</h2>
              <select aria-label="Date range" className="c-field w-auto" value={preset} onChange={(e) => setPreset(e.target.value)}>
                {PRESETS.map((p) => <option key={p.k} value={p.k}>{p.label}</option>)}
              </select>
            </div>
            <p className="px-3 pt-3 text-sm text-console-mute">
              {shortDate(d.range.from)} – {shortDate(d.range.to)}: riders earned <b className="text-white">{php(d.totals.fees)}</b> on <b className="text-white">{d.totals.jobs}</b> jobs · group share <b className="text-white">{php(d.totals.share)}</b> · LazeePH fees <b className="text-white">{php(d.totals.klik_fees)}</b> · group keeps <b className="text-white">{php(d.totals.net)}</b>
            </p>
            <Table head={['Rider', 'Jobs', 'Earned', 'Group share', 'Handed over (all time)', 'Still owes', '']} empty={!d.riders.length}>
              {d.riders.map((r) => (
                <tr key={r.id}>
                  <td className="c-td"><p className="font-semibold text-white">{r.name ?? '—'}</p><p className="text-xs text-console-mute">{r.code}</p></td>
                  <td className="c-td tabular-nums">{r.jobs}</td>
                  <td className="c-td tabular-nums">{php(r.fees)}</td>
                  <td className="c-td tabular-nums">{php(r.share)}</td>
                  <td className="c-td tabular-nums">{php(r.remitted)}</td>
                  <td className="c-td tabular-nums">{r.balance > 0 ? <b className="text-amber-300">{php(r.balance)}</b> : <span className="text-console-mute">{php(r.balance)}</span>}</td>
                  <td className="c-td text-right">{canEdit && r.balance > 0 && <button className="c-btn-ghost" onClick={() => setCashFor(r)}>Record cash</button>}</td>
                </tr>
              ))}
            </Table>
          </section>

          <section className="c-panel">
            <h2 className="border-b border-console-line p-3 font-semibold text-white">Cash received from riders</h2>
            <Table head={['Date', 'Rider', 'Amount', 'Receipt no.', 'Received by', '']} empty={!d.remittances.length}>
              {d.remittances.map((x) => (
                <tr key={x.id} className={x.voided ? 'opacity-60' : ''}>
                  <td className="c-td whitespace-nowrap">{dateTime(x.at)}</td>
                  <td className="c-td">{x.rider.name} <span className="text-xs text-console-mute">{x.rider.code}</span></td>
                  <td className="c-td tabular-nums text-white">{x.voided ? <s>{php(x.amount)}</s> : php(x.amount)}{x.note && <span className="block text-xs text-console-mute">{x.note}</span>}</td>
                  <td className="c-td font-mono text-xs">{x.receipt_no ?? '—'}</td>
                  <td className="c-td">{x.by ?? '—'}</td>
                  <td className="c-td text-right">{x.voided ? <Pill tone="slate">Voided{x.void_reason ? `: ${x.void_reason}` : ''}</Pill> : canEdit && <button className="c-btn-ghost" onClick={() => setVoiding(x)}>Void</button>}</td>
                </tr>
              ))}
            </Table>
          </section>
        </div>
      )}
      {editShare && d && <ShareModal d={d} onClose={() => setEditShare(false)} onDone={() => { setEditShare(false); reload() }} />}
      {cashFor && <CashModal rider={cashFor} onClose={() => setCashFor(null)} onDone={() => { setCashFor(null); reload() }} />}
      {voiding && <VoidModal r={voiding} onClose={() => setVoiding(null)} onDone={() => { setVoiding(null); reload() }} />}
    </>
  )
}

const cut = (g: Group, fee: number, extraStores = 0) =>
  g.share_type === 'percent' ? Math.round(fee * g.share_value) / 100 : Math.min(g.share_value + (g.share_extra ?? 0) * extraStores, fee)

function ShareModal({ d, onClose, onDone }: { d: Income; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState(d.group.share_type)
  const [value, setValue] = useState(String(d.group.share_value || ''))
  const [extra, setExtra] = useState(String(d.group.share_extra || ''))
  const ex = type === 'fixed' ? Math.min(Number(extra) || 0, d.limits.extra) : 0
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const max = type === 'percent' ? d.limits.percent : d.limits.fixed
  const v = Number(value) || 0
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try { await apost('/admin/my-group/share', { share_type: type, share_value: v, share_extra: ex }, 'PUT'); onDone() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Group share of each job" dark>
      <form onSubmit={save} className="space-y-3">
        <div className="flex gap-1" role="tablist">
          <button type="button" role="tab" aria-selected={type === 'fixed'} className={type === 'fixed' ? 'c-tab-on' : 'c-tab'} onClick={() => setType('fixed')}>Pesos per job</button>
          <button type="button" role="tab" aria-selected={type === 'percent'} className={type === 'percent' ? 'c-tab-on' : 'c-tab'} onClick={() => setType('percent')}>Percent of the fee</button>
        </div>
        <label className="block text-xs text-console-mute" htmlFor="gs-v">{type === 'percent' ? `Percent (0 to ${max})` : `Pesos per job (0 to ${max})`}</label>
        <input id="gs-v" inputMode="decimal" className="c-field" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, '').slice(0, 6))} />
        {type === 'fixed' && <>
          <label className="block text-xs text-console-mute" htmlFor="gs-x">Plus pesos for each extra Pabakal store (0 to {d.limits.extra}, optional)</label>
          <input id="gs-x" inputMode="decimal" className="c-field" value={extra} onChange={(e) => setExtra(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} />
        </>}
        <p className="text-sm text-console-mute">On a ₱40 delivery the group gets <b className="text-white">{php(cut({ share_type: type, share_value: Math.min(v, max), share_extra: ex }, 40))}</b>; on an ₱80 one with 2 extra stores, <b className="text-white">{php(cut({ share_type: type, share_value: Math.min(v, max), share_extra: ex }, 80, 2))}</b>.{type === 'percent' && ' A percent grows with the fee by itself, extra stores included.'} It applies to jobs delivered from now on; past jobs keep their share.</p>
        <ErrorNote error={err} />
        <button className="c-btn-primary w-full" disabled={busy || v > max}>Save</button>
      </form>
    </Modal>
  )
}

function CashModal({ rider, onClose, onDone }: { rider: RiderRow; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(rider.balance))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setErr(null)
    const f = new FormData(e.currentTarget)
    try {
      await apost('/admin/my-group/remittances', { rider_id: rider.id, amount: Number(amount), receipt_no: String(f.get('receipt_no') || '') || undefined, note: String(f.get('note') || '') || undefined })
      onDone()
    } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Cash from ${rider.name ?? 'rider'}`} dark>
      <form onSubmit={save} className="space-y-3">
        <p className="text-sm text-console-mute">{rider.name} owes the group <b className="text-white">{php(rider.balance)}</b>. Record only cash you have in hand.</p>
        <label className="block text-xs text-console-mute" htmlFor="gc-a">Amount received</label>
        <input id="gc-a" inputMode="decimal" className="c-field" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, '').slice(0, 9))} />
        <label className="block text-xs text-console-mute" htmlFor="gc-r">Receipt no. (optional)</label>
        <input id="gc-r" name="receipt_no" maxLength={40} className="c-field" />
        <label className="block text-xs text-console-mute" htmlFor="gc-n">Note (optional)</label>
        <input id="gc-n" name="note" maxLength={200} className="c-field" />
        <ErrorNote error={err} />
        <button className="c-btn-primary w-full" disabled={busy || !(Number(amount) > 0) || Number(amount) > rider.balance}>Record {php(Number(amount) || 0)} received</button>
      </form>
    </Modal>
  )
}

function VoidModal({ r, onClose, onDone }: { r: Remittance; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try { await apost(`/admin/my-group/remittances/${r.id}/void`, { reason }); onDone() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Void this entry?" dark>
      <form onSubmit={save} className="space-y-3">
        <p className="text-sm text-console-mute">{php(r.amount)} from {r.rider.name} on {dateTime(r.at)}. The amount goes back on the rider’s balance. The entry stays in the list, marked voided.</p>
        <label className="block text-xs text-console-mute" htmlFor="gv-r">Reason (kept in the audit trail)</label>
        <input id="gv-r" required minLength={3} maxLength={200} className="c-field" value={reason} onChange={(e) => setReason(e.target.value)} />
        <ErrorNote error={err} />
        <button className="c-btn-danger w-full" disabled={busy || reason.trim().length < 3}>Void entry</button>
      </form>
    </Modal>
  )
}
