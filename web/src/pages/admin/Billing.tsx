import { useMemo, useState, type FormEvent } from 'react'
import { Modal } from '../../components/ui'
import { dateTime } from '../../lib/format'
import { jobFees, php, STATUS_LABEL, TYPE_LABEL, week, shortDate, type Rates, type Statement, type LedgerEntry } from '../../lib/billing'
import { apost, ErrorNote, PageHead, Pill, Stat, toast, useLoad } from './aui'
import DataTable, { type Col } from './DataTable'

const tone = (s: string) => ({ overdue: 'red', open: 'amber', paid: 'green', waived: 'slate' }[s] ?? 'slate')
const PAYER: Record<string, string> = { merchant: 'Store', rider: 'Rider', rider_group: 'Rider group (removed)' }

function StatusPill({ s }: { s: string }) { return <Pill tone={tone(s)}>{STATUS_LABEL[s] ?? s}</Pill> }

/** Weekly bill columns. Client tables sort by the value; server tables (`server`) sort by the key the endpoint accepts. */
function statementCols(showPayer: boolean, server: boolean): Col<Statement>[] {
  const cols: Col<Statement>[] = [
    ...(showPayer ? [{ key: 'payer', label: 'Who pays', sort: (s: Statement) => s.payer_name, text: (s: Statement) => `${s.payer_name} ${PAYER[s.payer_type]}`,
      render: (s: Statement) => <><p className="font-semibold text-white">{s.payer_name}</p><p className="text-xs text-console-mute">{PAYER[s.payer_type]}</p></> }] : []),
    { key: 'number', label: 'Statement', className: 'font-mono text-xs', sort: (s) => s.number, render: (s) => s.number },
    { key: 'week', label: 'Week', className: 'whitespace-nowrap', sort: (s) => s.period_end, text: (s) => week(s), render: (s) => week(s) },
    { key: 'jobs', label: 'Jobs', className: 'tabular-nums', sort: (s) => s.jobs, render: (s) => s.jobs },
    { key: 'gross', label: showPayer ? 'Earned by them' : 'Earned', className: 'tabular-nums', sort: (s) => s.gross, render: (s) => php(s.gross) },
    { key: 'fee', label: 'LazeePH fee', className: 'font-semibold tabular-nums text-white', sort: (s) => s.amount_due, render: (s) => php(s.amount_due) },
    { key: 'due', label: 'Due', className: 'whitespace-nowrap', sort: (s) => s.due_on, text: (s) => shortDate(s.due_on), render: (s) => shortDate(s.due_on) },
    { key: 'status', label: 'Status', sort: (s) => s.status, text: (s) => `${STATUS_LABEL[s.status] ?? s.status} ${s.payment_ref ?? ''}`,
      render: (s) => <><StatusPill s={s.status} />{s.payment_ref && <p className="mt-1 text-xs text-console-mute">Ref {s.payment_ref}</p>}</> },
  ]
  return server ? cols.map((c) => ({ ...c, sort: c.sort ? true : undefined })) : cols
}

/** Ledger columns. On the server only date, reference, earned and fee can be sorted. */
function entryCols(who: 'rider' | 'store', server: boolean): Col<LedgerEntry>[] {
  const cols: Col<LedgerEntry>[] = [
    { key: 'at', label: 'Date', className: 'whitespace-nowrap', sort: (e) => e.at, text: (e) => dateTime(e.at), render: (e) => dateTime(e.at) },
    { key: 'reference', label: 'Reference', className: 'font-mono text-xs', sort: (e) => e.reference, render: (e) => e.reference },
    ...(who === 'rider' ? [
      { key: 'type', label: 'Service', sort: (e: LedgerEntry) => TYPE_LABEL[e.type] ?? e.type, render: (e: LedgerEntry) => TYPE_LABEL[e.type] ?? e.type },
      { key: 'rider', label: 'Rider', sort: (e: LedgerEntry) => e.rider?.name, text: (e: LedgerEntry) => `${e.rider?.name ?? ''} ${e.rider?.code ?? ''}`,
        render: (e: LedgerEntry) => <>{e.rider?.name ?? '—'} <span className="text-xs text-console-mute">{e.rider?.code}</span></> },
      { key: 'store', label: 'Pick-up', sort: (e: LedgerEntry) => e.store, render: (e: LedgerEntry) => e.store ?? '—' },
    ] : []),
    { key: 'earned', label: who === 'rider' ? 'Earned' : 'Food sold', className: 'tabular-nums', sort: (e) => e.earned, render: (e) => php(e.earned) },
    { key: 'fee', label: 'LazeePH fee', className: 'tabular-nums text-white', sort: (e) => e.fee,
      render: (e) => <>{php(e.fee)}<span className="block text-xs text-console-mute">{e.kind === 'store_commission' ? `${e.rate}%` : e.type === 'pabakal' || e.type === 'padala' ? `${e.rate}% of fee` : `₱${e.rate} per job`}</span></> },
    { key: 'kept', label: 'Kept', className: 'tabular-nums', sort: (e) => e.earned - e.fee, render: (e) => php(e.earned - e.fee) },
    { key: 'bill', label: 'Bill', className: 'text-xs', sort: (e) => e.statement, render: (e) => e.statement ?? <span className="text-console-mute">This week</span> },
  ]
  const ok = ['at', 'reference', 'earned', 'fee']
  return server ? cols.map((c) => ({ ...c, sort: ok.includes(c.key) ? true : undefined })) : cols
}

// ------------------------------------------------------------------ Business admin / super admin

type Summary = { owing: number; overdue: number; overdue_count: number; paid_this_month: number; unbilled: number; earned_this_month: number
  this_month: { kind: string; type: string; jobs: number; fees: number }[]; paused: { stores: number; riders?: number } }

/** Every weekly bill in the city: record payments, cancel with a reason, and (super admin) set the rates. */
export function Billing() {
  const [status, setStatus] = useState('')
  const [payer, setPayer] = useState('')
  const [open, setOpen] = useState<Statement | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const sum = useLoad<Summary>('/admin/billing/summary')
  const cols = useMemo(() => statementCols(true, true), [])
  const s = sum.data
  const reload = () => { sum.reload(); setReloadKey((n) => n + 1) }

  return (
    <>
      <PageHead title="LazeePH earnings" subtitle="What stores and riders owe LazeePH. Customers pay in cash, so stores and riders pay LazeePH each week at the office or by bank deposit. Tricycle rides are never charged." />
      <ErrorNote error={sum.error} />
      {s && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Earned this month" value={php(s.earned_this_month)} sub={s.this_month.map((r) => `${TYPE_LABEL[r.type]} ${php(r.fees)}`).join(' · ') || 'No jobs yet'} />
          <Stat label="Paid this month" value={php(s.paid_this_month)} />
          <Stat label="Waiting for payment" value={php(s.owing)} onClick={() => setStatus('open')} />
          <Stat label="Overdue" value={s.overdue_count} sub={`${php(s.overdue)} · ${s.paused.stores} stores${s.paused.riders != null ? `, ${s.paused.riders} riders` : ''} paused`} tone="red" onClick={() => setStatus('overdue')} />
          <Stat label="This week so far" value={php(s.unbilled)} sub="Billed next Monday" />
        </div>
      )}
      <RatesCard />

      <div className="mt-5">
        <DataTable<Statement> title="Weekly bills" rowKey={(r) => r.id} columns={cols} onRowClick={setOpen} reloadKey={reloadKey} minWidth={900}
          source={`/admin/billing/statements?${[status && `status=${status}`, payer && `payer_type=${payer}`].filter(Boolean).join('&')}`}
          searchPlaceholder="Search name or statement no." empty="No bills match."
          filters={<>
            <select aria-label="Who pays" className="c-field w-auto" value={payer} onChange={(e) => setPayer(e.target.value)}>
              <option value="">Stores and riders</option><option value="merchant">Stores</option><option value="rider">Riders</option>
            </select>
            <select aria-label="Status" className="c-field w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Any status</option><option value="overdue">Overdue</option><option value="open">To pay (not yet due)</option><option value="paid">Paid</option><option value="waived">Cancelled</option>
            </select>
          </>} />
      </div>
      {open && <StatementModal statement={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload() }} />}
    </>
  )
}

function StatementModal({ statement, onClose, onDone }: { statement: Statement; onClose: () => void; onDone: () => void }) {
  const { data } = useLoad<{ statement: Statement; entries: LedgerEntry[] }>(`/admin/billing/statements/${statement.id}`)
  const [mode, setMode] = useState<'paid' | 'waive'>('paid')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const s = data?.statement ?? statement
  const settle = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setErr(null)
    try { await apost(`/admin/billing/statements/${s.id}/settle`, { action: mode, payment_ref: f.get('payment_ref') || null, note: f.get('note') || null }); toast.ok(`${s.number} ${mode === 'paid' ? 'marked paid' : 'cancelled'}`); onDone() }
    catch (x: any) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`${s.payer_name} · ${s.number}`} dark>
      <div className="space-y-4 text-sm text-console-text">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Week" value={<span className="text-base">{week(s)}</span>} />
          <Stat label="Jobs" value={s.jobs} />
          <Stat label="LazeePH fee" value={<span className="text-base">{php(s.amount_due)}</span>} />
          <Stat label="Due" value={<span className="text-base">{shortDate(s.due_on)}</span>} sub={STATUS_LABEL[s.status]} />
        </div>
        {s.status === 'paid' || s.status === 'waived'
          ? <p className="rounded-lg bg-white/5 px-3 py-2">{s.status === 'paid' ? 'Paid' : 'Cancelled'} {s.paid_at && dateTime(s.paid_at)}{s.settled_by && ` · recorded by ${s.settled_by}`}{s.payment_ref && ` · ref ${s.payment_ref}`}{s.note && ` · ${s.note}`}</p>
          : (
            <form onSubmit={settle} className="space-y-2 rounded-lg border border-console-line p-3">
              <div className="flex gap-1" role="tablist">
                <button type="button" role="tab" aria-selected={mode === 'paid'} className={mode === 'paid' ? 'c-tab-on' : 'c-tab'} onClick={() => setMode('paid')}>Record payment</button>
                <button type="button" role="tab" aria-selected={mode === 'waive'} className={mode === 'waive' ? 'c-tab-on' : 'c-tab'} onClick={() => setMode('waive')}>Cancel the bill</button>
              </div>
              {mode === 'paid'
                ? <><label className="block text-xs text-console-mute" htmlFor="b-ref">Official receipt or bank reference no.</label><input id="b-ref" name="payment_ref" required maxLength={60} className="c-field" /></>
                : <><label className="block text-xs text-console-mute" htmlFor="b-note">Reason (kept in the audit trail)</label><input id="b-note" name="note" required maxLength={200} className="c-field" /></>}
              <ErrorNote error={err} />
              <button className={mode === 'paid' ? 'c-btn-primary' : 'c-btn-danger'} disabled={busy}>{mode === 'paid' ? `Mark ${php(s.amount_due)} as paid` : 'Cancel this bill'}</button>
            </form>
          )}
        <DataTable<LedgerEntry> rows={data?.entries ?? null} rowKey={(e) => e.id} columns={entryCols(s.payer_type === 'merchant' ? 'store' : 'rider', false)}
          perPage={10} minWidth={640} searchPlaceholder="Search reference, rider, store" empty="No jobs on this bill." />
      </div>
    </Modal>
  )
}

function RatesCard() {
  const { data, reload } = useLoad<{ city: { id: number; name: string }; rates: Rates; can_edit: boolean }>('/admin/billing/rates')
  const [edit, setEdit] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (!data) return null
  const r = data.rates
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setErr(null)
    try {
      await apost('/admin/billing/rates', { city_id: data.city.id, enabled: f.get('enabled') === 'on',
        due_days: Number(f.get('due')), pause_when_overdue: f.get('pause') === 'on', pay_note: f.get('note') }, 'PUT')
      setEdit(false); reload()
    } catch (x: any) { setErr(x.message) }
  }
  return (
    <section className="c-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-white">Rates · {data.city.name} {!r.enabled && <Pill tone="slate">Off</Pill>}</h2>
          <p className="mt-1 text-sm text-console-mute">Stores pay <b className="text-white">{r.store_commission_pct}%</b> of the food they sell. Riders pay <b className="text-white">{jobFees(r)}</b>, never more than the rider earned on that job. Due {r.due_days} days after the week ends{r.pause_when_overdue ? '; unpaid accounts are paused' : ''}.</p>
          <p className="mt-1 text-xs text-console-mute">To change a fee and choose when it starts, use <a href="charge-rates" className="underline">Charge rates</a>. Past jobs keep the rate they started with.</p>
        </div>
        {data.can_edit && !edit && <button className="c-btn-ghost" onClick={() => setEdit(true)}>Billing settings</button>}
      </div>
      {edit && (
        <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-4">
          <label className="text-xs text-console-mute">Days to pay<input name="due" type="number" min={1} max={30} defaultValue={r.due_days} className="c-field mt-1" /></label>
          <div className="space-y-2 pt-5 text-sm text-console-text">
            <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={r.enabled} /> Charge fees</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="pause" defaultChecked={r.pause_when_overdue} /> Pause unpaid accounts</label>
          </div>
          <label className="text-xs text-console-mute sm:col-span-4">How to pay (shown on every bill)<input name="note" required maxLength={200} defaultValue={r.pay_note} className="c-field mt-1" /></label>
          <div className="flex gap-2 sm:col-span-4"><button className="c-btn-primary">Save settings</button><button type="button" className="c-btn-ghost" onClick={() => setEdit(false)}>Cancel</button></div>
          <div className="sm:col-span-4"><ErrorNote error={err} /></div>
        </form>
      )}
    </section>
  )
}
