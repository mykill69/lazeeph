import { useMemo, useState, type FormEvent } from 'react'
import { Modal } from '../../components/ui'
import { downloadCsv } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { jobFees, php, STATUS_LABEL, TYPE_LABEL, week, shortDate, type Ledger, type Rates, type Statement, type LedgerEntry } from '../../lib/billing'
import { apost, ErrorNote, Loading, PageHead, Pager, Pill, Stat, Table, useLoad } from './aui'
import { PRESETS } from './charts'

const tone = (s: string) => ({ overdue: 'red', open: 'amber', paid: 'green', waived: 'slate' }[s] ?? 'slate')
const PAYER: Record<string, string> = { merchant: 'Store', rider_group: 'Rider group', rider: 'Rider (no group)' }

function StatusPill({ s }: { s: string }) { return <Pill tone={tone(s)}>{STATUS_LABEL[s] ?? s}</Pill> }

function StatementsTable({ list, onOpen, showPayer }: { list: Statement[]; onOpen?: (s: Statement) => void; showPayer?: boolean }) {
  return (
    <Table head={[...(showPayer ? ['Who pays'] : []), 'Statement', 'Week', 'Jobs', showPayer ? 'Earned by them' : 'Earned', 'LazeePH fee', 'Due', 'Status']} empty={!list.length}>
      {list.map((s) => (
        <tr key={s.id} className={onOpen ? 'cursor-pointer hover:bg-white/[0.03]' : ''} onClick={() => onOpen?.(s)}>
          {showPayer && <td className="c-td"><p className="font-semibold text-white">{s.payer_name}</p><p className="text-xs text-console-mute">{PAYER[s.payer_type]}</p></td>}
          <td className="c-td font-mono text-xs">{s.number}</td>
          <td className="c-td whitespace-nowrap">{week(s)}</td>
          <td className="c-td tabular-nums">{s.jobs}</td>
          <td className="c-td tabular-nums">{php(s.gross)}</td>
          <td className="c-td font-semibold tabular-nums text-white">{php(s.amount_due)}</td>
          <td className="c-td whitespace-nowrap">{shortDate(s.due_on)}</td>
          <td className="c-td"><StatusPill s={s.status} />{s.payment_ref && <p className="mt-1 text-xs text-console-mute">Ref {s.payment_ref}</p>}</td>
        </tr>
      ))}
    </Table>
  )
}

function EntriesTable({ list, who }: { list: LedgerEntry[]; who: 'rider' | 'store' }) {
  return (
    <Table head={who === 'rider' ? ['Date', 'Reference', 'Service', 'Rider', 'Pick-up', 'Earned', 'LazeePH fee', 'Kept', 'Bill'] : ['Date', 'Reference', 'Food sold', 'LazeePH fee', 'Kept', 'Bill']} empty={!list.length}>
      {list.map((e) => (
        <tr key={e.id}>
          <td className="c-td whitespace-nowrap">{dateTime(e.at)}</td>
          <td className="c-td font-mono text-xs">{e.reference}</td>
          {who === 'rider' && <>
            <td className="c-td">{TYPE_LABEL[e.type] ?? e.type}</td>
            <td className="c-td">{e.rider?.name ?? '—'} <span className="text-xs text-console-mute">{e.rider?.code}</span></td>
            <td className="c-td">{e.store ?? '—'}</td>
          </>}
          <td className="c-td tabular-nums">{php(e.earned)}</td>
          <td className="c-td tabular-nums text-white">{php(e.fee)}<span className="block text-xs text-console-mute">{e.kind === 'store_commission' ? `${e.rate}%` : `₱${e.rate} per job`}</span></td>
          <td className="c-td tabular-nums">{php(e.earned - e.fee)}</td>
          <td className="c-td text-xs">{e.statement ?? <span className="text-console-mute">This week</span>}</td>
        </tr>
      ))}
    </Table>
  )
}

/**
 * Rider group owner: every job their riders finished, what each rider earned, LazeePH's fee, and the group's weekly bills.
 * Customers' names and numbers are never included.
 */
export function GroupBilling() {
  const [preset, setPreset] = useState('30d')
  const [rider, setRider] = useState('')
  const [page, setPage] = useState(1)
  const [from, to] = useMemo(() => PRESETS.find((p) => p.k === preset)!.range(), [preset])
  const qs = `from=${from}&to=${to}${rider ? `&rider=${rider}` : ''}`
  const { data: d, error } = useLoad<Ledger>(`/admin/my-group/billing?${qs}&page=${page}`)

  return (
    <>
      <PageHead title="Fees and bills" subtitle={`Every job ${d?.group ?? 'your group'}’s riders finished: what the rider earned, LazeePH’s fee, and what the rider keeps. Customers’ details are never shown.`}
        actions={<button className="c-btn-ghost" onClick={() => downloadCsv(`/admin/my-group/billing?${qs}&format=csv`, `ledger-${from}-to-${to}.csv`)}>Export (CSV)</button>} />
      <ErrorNote error={error} />
      {!d ? <Loading /> : (
        <div className="space-y-5">
          <PayBanner d={d} what="Your riders can't take new jobs" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="This week · jobs" value={d.this_week.jobs} sub="Not billed yet" />
            <Stat label="This week · riders earned" value={php(d.this_week.earned)} />
            <Stat label="This week · LazeePH fees" value={php(d.this_week.fees)} sub={jobFees(d.rates)} />
            <Stat label="To pay now" value={php(d.owing)} sub={d.overdue ? 'Overdue' : d.owing ? 'See the bills below' : 'Nothing owed'} tone={d.overdue ? 'red' : undefined} />
          </div>

          <section className="c-panel">
            <div className="flex flex-wrap items-center gap-2 border-b border-console-line p-3">
              <h2 className="mr-auto font-semibold text-white">Jobs ledger</h2>
              <select aria-label="Date range" className="c-field w-auto" value={preset} onChange={(e) => { setPreset(e.target.value); setPage(1) }}>
                {PRESETS.map((p) => <option key={p.k} value={p.k}>{p.label}</option>)}
              </select>
              <select aria-label="Rider" className="c-field w-auto min-w-[180px]" value={rider} onChange={(e) => { setRider(e.target.value); setPage(1) }}>
                <option value="">All riders</option>
                {d.riders?.map((r) => <option key={r.id} value={r.id}>{r.name} {r.code ? `(${r.code})` : ''}</option>)}
              </select>
            </div>
            <p className="px-3 pt-3 text-sm text-console-mute">
              {shortDate(d.range.from)} – {shortDate(d.range.to)}: <b className="text-white">{d.totals.jobs}</b> jobs · riders earned <b className="text-white">{php(d.totals.earned)}</b> · LazeePH fees <b className="text-white">{php(d.totals.fees)}</b> · riders kept <b className="text-white">{php(d.totals.kept)}</b>
            </p>
            <EntriesTable list={d.entries.data} who="rider" />
            <Pager page={d.entries.current_page} last={d.entries.last_page} onPage={setPage} />
          </section>

          <section className="c-panel">
            <h2 className="border-b border-console-line p-3 font-semibold text-white">Weekly bills from LazeePH</h2>
            <StatementsTable list={d.statements} />
          </section>
        </div>
      )}
    </>
  )
}

/** Shared by group owners: what is owed, how to pay, and whether the account is paused. */
function PayBanner({ d, what }: { d: Ledger; what: string }) {
  if (d.on_hold) return <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-100"><b>Paused for an unpaid bill.</b> {what} until it is paid. {d.rates.pay_note}</p>
  if (d.owing > 0) return <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100"><b>{php(d.owing)} to pay.</b> {d.rates.pay_note} An unpaid bill pauses the account {d.rates.due_days} days after the week ends.</p>
  return null
}

// ------------------------------------------------------------------ Business admin / super admin

type Summary = { owing: number; overdue: number; overdue_count: number; paid_this_month: number; unbilled: number; earned_this_month: number
  this_month: { kind: string; type: string; jobs: number; fees: number }[]; paused: { stores: number; groups: number } }

/** Every weekly bill in the city: record payments, cancel with a reason, and (super admin) set the rates. */
export function Billing() {
  const [status, setStatus] = useState('')
  const [payer, setPayer] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<Statement | null>(null)
  const sum = useLoad<Summary>('/admin/billing/summary')
  const list = useLoad<{ data: Statement[]; current_page: number; last_page: number }>(`/admin/billing/statements?page=${page}${status ? `&status=${status}` : ''}${payer ? `&payer_type=${payer}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`)
  const s = sum.data
  const reload = () => { sum.reload(); list.reload() }

  return (
    <>
      <PageHead title="LazeePH earnings" subtitle="What stores and rider groups owe LazeePH. Customers pay in cash, so stores and groups pay LazeePH each week at the office or by bank deposit. Tricycle rides are never charged." />
      <ErrorNote error={sum.error || list.error} />
      {s && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Earned this month" value={php(s.earned_this_month)} sub={s.this_month.map((r) => `${TYPE_LABEL[r.type]} ${php(r.fees)}`).join(' · ') || 'No jobs yet'} />
          <Stat label="Paid this month" value={php(s.paid_this_month)} />
          <Stat label="Waiting for payment" value={php(s.owing)} onClick={() => { setStatus('open'); setPage(1) }} />
          <Stat label="Overdue" value={s.overdue_count} sub={`${php(s.overdue)} · ${s.paused.stores} stores, ${s.paused.groups} groups paused`} tone="red" onClick={() => { setStatus('overdue'); setPage(1) }} />
          <Stat label="This week so far" value={php(s.unbilled)} sub="Billed next Monday" />
        </div>
      )}
      <RatesCard />

      <section className="c-panel mt-5">
        <div className="flex flex-wrap items-center gap-2 border-b border-console-line p-3">
          <h2 className="mr-auto font-semibold text-white">Weekly bills</h2>
          <input className="c-field w-auto" placeholder="Search name or statement no." aria-label="Search bills" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
          <select aria-label="Who pays" className="c-field w-auto" value={payer} onChange={(e) => { setPayer(e.target.value); setPage(1) }}>
            <option value="">Stores and groups</option><option value="merchant">Stores</option><option value="rider_group">Rider groups</option><option value="rider">Riders with no group</option>
          </select>
          <select aria-label="Status" className="c-field w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
            <option value="">Any status</option><option value="overdue">Overdue</option><option value="open">To pay (not yet due)</option><option value="paid">Paid</option><option value="waived">Cancelled</option>
          </select>
        </div>
        {!list.data ? <Loading /> : <><StatementsTable list={list.data.data} onOpen={setOpen} showPayer /><Pager page={list.data.current_page} last={list.data.last_page} onPage={setPage} /></>}
      </section>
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
    try { await apost(`/admin/billing/statements/${s.id}/settle`, { action: mode, payment_ref: f.get('payment_ref') || null, note: f.get('note') || null }); onDone() }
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
        {!data ? <Loading /> : <EntriesTable list={data.entries} who={s.payer_type === 'merchant' ? 'store' : 'rider'} />}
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
          <p className="mt-1 text-sm text-console-mute">Stores pay <b className="text-white">{r.store_commission_pct}%</b> of the food they sell. Rider groups pay <b className="text-white">{jobFees(r)}</b>, never more than the rider earned on that job. Due {r.due_days} days after the week ends{r.pause_when_overdue ? '; unpaid accounts are paused' : ''}.</p>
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
