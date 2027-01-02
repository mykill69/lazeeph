// Money: what you spent and earned this month (typed in by hand), your budget, savings goals and bills.
// Tracking only: iLista never links a bank or pays anything.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ListSkeleton } from '../../components/Skeleton'
import { Banner, Modal, Spinner } from '../../components/ui'
import { IconBack, IconChevronRight, IconPlus } from '../../components/icons'
import { money, todayKey, type Task } from '../../lib/ilista'
import { Bar, GlassButton, Picker } from '../../components/screen'
import { Empty, Filters, il, Panel, PanelAction, useIl } from './ILista'
import MoneyForm, { METHODS, MONEY_CATEGORIES, type Entry } from './MoneyForm'
import { TaskRow, useToggle } from './parts'

type Budget = { id: number; category: string | null; amount: number; spent: number; left: number; pct: number; alerts: number[] }
type Month = { month: string; entries: Entry[]; totals: { expense: number; income: number; net: number; today: number; week: number }; by_category: { category: string; total: number }[]; budgets: Budget[] }
type Goal = { id: number; title: string; target: number; saved: number; left: number; pct: number; target_date: string | null; archived: boolean; moves: { id: number; amount: number; on: string; note: string | null }[] }
const TABS = [['spending', 'Spending'], ['budget', 'Budget'], ['savings', 'Savings'], ['bills', 'Bills']] as const

export default function Money() {
  const [tab, setTab] = useState<typeof TABS[number][0]>('spending')
  return (
    <div className="pt-4">
      <div className="px-4"><Filters label="Money" value={tab} onChange={setTab} options={TABS} /></div>
      {tab === 'spending' && <Spending />}
      {tab === 'budget' && <Budgets />}
      {tab === 'savings' && <Savings />}
      {tab === 'bills' && <Bills />}
    </div>
  )
}

const monthShift = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

function useMonth(month: string) {
  const { stamp } = useIl()
  const [d, setD] = useState<Month | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = () => il<Month>(`/money?month=${month}`).then((x) => { setD(x); setErr(null) }).catch((e) => setErr(e.message))
  useEffect(() => { setD(null); load() }, [month, stamp]) // eslint-disable-line react-hooks/exhaustive-deps
  return { d, err, load }
}

function Spending() {
  const { add, toast, bump } = useIl()
  const [month, setMonth] = useState(todayKey().slice(0, 7))
  const [edit, setEdit] = useState<Entry | null>(null)
  const [del, setDel] = useState<Entry | null>(null)
  const { d, err, load } = useMonth(month)
  const thisMonth = month === todayKey().slice(0, 7)
  const max = Math.max(1, ...(d?.by_category.map((c) => c.total) ?? [1]))
  const remove = async (e: Entry) => {
    setDel(null)
    try { await il(`/money/${e.id}`, { method: 'DELETE' }); load(); bump(); toast('Deleted') } catch (x: any) { toast(x.message) }
  }
  return (
    <>
      <div className="mt-3 flex items-center gap-2 px-4">
        <GlassButton label="Previous month" onClick={() => setMonth(monthShift(month, -1))}><IconBack size={22} /></GlassButton>
        <h2 className="t-headline flex-1 text-center text-ink">{new Date(month + '-01T00:00').toLocaleDateString([], { month: 'long', year: 'numeric' })}</h2>
        {thisMonth ? <span className="w-11" aria-hidden /> : <GlassButton label="Next month" onClick={() => setMonth(monthShift(month, 1))}><IconChevronRight size={22} /></GlassButton>}
      </div>
      {err && <div className="mx-4 mt-3"><Banner tone="error">{err}</Banner></div>}
      {!d ? <div className="px-4 pt-4"><ListSkeleton rows={4} /></div> : <>
        <Panel className="!mt-3">
          <p className="t-caption text-ink-3">Spent this month</p>
          <p className="t-title tnum text-ink">{money(d.totals.expense)}</p>
          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-4">
            {thisMonth && <span className="t-caption text-ink-3">Today<span className="block t-body font-semibold tnum text-ink">{money(d.totals.today)}</span></span>}
            {thisMonth && <span className="t-caption text-ink-3">This week<span className="block t-body font-semibold tnum text-ink">{money(d.totals.week)}</span></span>}
            <span className="t-caption text-ink-3">Income<span className="block t-body font-semibold tnum text-ink">{money(d.totals.income)}</span></span>
          </div>
        </Panel>
        {d.by_category.length > 0 && (
          <Panel title="Where it went">
            <ul className="space-y-4">
              {d.by_category.map((c) => (
                <li key={c.category}>
                  <div className="flex justify-between t-body text-ink"><span>{c.category}</span><span className="font-semibold tnum">{money(c.total)}</span></div>
                  <Bar className="mt-2" value={c.total / max} />
                </li>
              ))}
            </ul>
          </Panel>
        )}
        <Panel title="Entries" action={<PanelAction onClick={() => add('expense')}><IconPlus size={18} />Add</PanelAction>}>
          {!d.entries.length ? <Empty text="Nothing written down for this month." cta="Add an expense" onClick={() => add('expense')} /> : (
            <ul className="-my-2 divide-y divide-line">
              {d.entries.map((e) => (
                <li key={e.id} className="flex min-h-[56px] items-center gap-4 py-2">
                  <button className="flex min-w-0 flex-1 items-center gap-4 text-left active:opacity-60" onClick={() => setEdit(e)}>
                    <span className="min-w-0 flex-1"><span className="block truncate t-body text-ink">{e.note || e.category}</span>
                      <span className="block t-caption text-ink-3">{new Date(e.on + 'T00:00').toLocaleDateString([], { month: 'short', day: 'numeric' })} · {e.category} · {METHODS[e.method] ?? e.method}</span></span>
                    <span className={`t-body font-semibold tnum ${e.type === 'income' ? 'text-brand-700' : 'text-ink'}`}>{e.type === 'income' ? '+' : '−'}{money(e.amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <p className="mx-4 mt-3 t-caption text-ink-3">Typed in by you. iLista does not connect to banks or e-wallets.</p>
      </>}
      {edit && <MoneyForm entry={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); bump(); toast('Saved') }} onDelete={() => { setDel(edit); setEdit(null) }} />}
      <Modal open={!!del} onClose={() => setDel(null)} title="Delete this entry?">
        <p className="t-body text-ink-3">{del && `${money(del.amount)} · ${del.category}`}</p>
        <div className="mt-4 grid grid-cols-2 gap-2"><button className="btn-ghost" onClick={() => setDel(null)}>Keep</button><button className="btn-danger" onClick={() => del && remove(del)}>Delete</button></div>
      </Modal>
    </>
  )
}

function Budgets() {
  const { toast, bump } = useIl()
  const { d, err, load } = useMonth(todayKey().slice(0, 7))
  const [form, setForm] = useState<Partial<Budget> | null>(null)
  const [busy, setBusy] = useState(false)
  const [amount, setAmount] = useState('')
  const [alerts, setAlerts] = useState<number[]>([80, 100])
  const open = (b: Partial<Budget>) => { setForm(b); setAmount(b.amount ? String(b.amount) : ''); setAlerts(b.alerts ?? [80, 100]) }
  const save = async () => {
    setBusy(true)
    try { await il('/budgets', { method: 'PUT', body: { category: form?.category ?? null, amount: Number(amount), alerts } }); setForm(null); load(); bump(); toast('Budget saved') }
    catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  const remove = async (b: Budget) => { try { await il(`/budgets/${b.id}`, { method: 'DELETE' }); setForm(null); load(); toast('Budget removed') } catch (e: any) { toast(e.message) } }
  const overall = d?.budgets.find((b) => !b.category)
  return (
    <>
      {err && <div className="mx-4 mt-3"><Banner tone="error">{err}</Banner></div>}
      {!d ? <div className="px-4 pt-4"><ListSkeleton rows={3} /></div> : <>
        <Panel title="Monthly budget">
          {overall ? <BudgetBar b={overall} onClick={() => open(overall)} /> : <Empty text="Set how much you want to spend this month. We warn you as you get close." cta="Set a budget" onClick={() => open({ category: null })} />}
        </Panel>
        <Panel title="By category" action={<PanelAction onClick={() => open({ category: 'Food' })}><IconPlus size={18} />Add</PanelAction>}>
          {d.budgets.filter((b) => b.category).length ? <div className="space-y-4">{d.budgets.filter((b) => b.category).map((b) => <BudgetBar key={b.id} b={b} onClick={() => open(b)} />)}</div>
            : <Empty text="Optional: a limit for one category, like Food or Load." />}
        </Panel>
        <p className="mx-4 mt-3 t-caption text-ink-3">Observations from what you typed in, not financial advice.</p>
      </>}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Change budget' : 'Set a budget'}>
        <div className="space-y-4">
          {form && form.category !== null && !form.id && (
            <Picker id="bg-cat" label="Category" value={form.category ?? 'Food'} onChange={(v) => setForm({ ...form, category: v })} options={MONEY_CATEGORIES.map((c) => [c, c] as const)} />
          )}
          <div><label htmlFor="bg-amt" className="label">{form?.category ? `${form.category} per month` : 'Per month, all spending'}</label>
            <input id="bg-amt" autoFocus className="field text-2xl font-semibold tnum" inputMode="decimal" placeholder="₱0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} /></div>
          <div><p className="label">Warn me at</p>
            <div className="flex flex-wrap gap-2">{[50, 80, 90, 100].map((p) => (
              <button key={p} type="button" aria-pressed={alerts.includes(p)} onClick={() => setAlerts((a) => (a.includes(p) ? a.filter((x) => x !== p) : [...a, p]))}
                className={`h-11 min-w-[64px] rounded-full px-4 t-body font-semibold tnum transition-colors ${alerts.includes(p) ? 'bg-brand-700 text-white' : 'bg-white text-ink-2 ring-1 ring-inset ring-line-2'}`}>{p}%</button>
            ))}</div></div>
          <div className="grid grid-cols-2 gap-2">
            {form?.id ? <button className="btn-ghost text-sos" onClick={() => remove(form as Budget)}>Remove</button> : <button className="btn-ghost" onClick={() => setForm(null)}>Cancel</button>}
            <button className="btn-brand" disabled={busy || !(Number(amount) > 0)} onClick={save}>{busy ? <Spinner /> : 'Save'}</button>
          </div>
        </div>
      </Modal>
    </>
  )
}

function BudgetBar({ b, onClick }: { b: Budget; onClick: () => void }) {
  const over = b.left < 0
  return (
    <button className="block w-full text-left" onClick={onClick}>
      <div className="flex items-baseline justify-between t-body text-ink"><span>{b.category ?? 'All spending'}</span><span className="tnum"><span className="font-semibold">{money(b.spent)}</span> <span className="text-ink-3">of {money(b.amount)}</span></span></div>
      <Bar className="mt-2" value={b.pct / 100} warn={over} />
      <p className={`mt-2 t-caption ${over ? 'font-semibold text-amber-700' : 'text-ink-3'}`}>{over ? `${money(-b.left)} over` : `${money(b.left)} left · ${b.pct}% used`}</p>
    </button>
  )
}

function Savings() {
  const { toast } = useIl()
  const [goals, setGoals] = useState<Goal[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [form, setForm] = useState<Partial<Goal> | null>(null)
  const [put, setPut] = useState<Goal | null>(null)
  const [amt, setAmt] = useState('')
  const [out, setOut] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = () => il<{ goals: Goal[] }>('/goals').then((r) => { setGoals(r.goals); setErr(null) }).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  const saveGoal = async () => {
    setBusy(true)
    const body = { title: form?.title?.trim(), target: Number(form?.target), target_date: form?.target_date || null }
    try { await (form?.id ? il(`/goals/${form.id}`, { method: 'PUT', body }) : il('/goals', { body })); setForm(null); load(); toast('Saved') } catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  const move = async () => {
    if (!put) return
    setBusy(true)
    try { await il(`/goals/${put.id}/moves`, { body: { amount: (out ? -1 : 1) * Number(amt) } }); setPut(null); setAmt(''); load(); toast(out ? 'Taken out' : 'Added to your savings') } catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  const archive = async (g: Goal) => { try { await il(`/goals/${g.id}`, { method: 'PUT', body: { archived: !g.archived } }); setForm(null); load() } catch (e: any) { toast(e.message) } }
  return (
    <>
      {err && <div className="mx-4 mt-3"><Banner tone="error">{err}</Banner></div>}
      <Panel title="Savings goals" action={<PanelAction onClick={() => setForm({})}><IconPlus size={18} />New goal</PanelAction>}>
        {!goals ? <ListSkeleton rows={2} /> : !goals.length ? <Empty text="Save up for something: a phone, tuition, a trip." cta="New goal" onClick={() => setForm({})} /> : (
          <ul className="space-y-4">
            {goals.map((g) => (
              <li key={g.id} className={g.archived ? 'opacity-60' : ''}>
                <button className="block w-full text-left" onClick={() => setForm(g)}>
                  <div className="flex items-baseline justify-between gap-2 t-body text-ink"><span className="truncate">{g.title}</span><span className="shrink-0 tnum"><span className="font-semibold">{money(g.saved)}</span> <span className="text-ink-3">of {money(g.target)}</span></span></div>
                  <Bar className="mt-2" value={g.pct / 100} />
                  <p className="mt-2 t-caption text-ink-3">{g.pct >= 100 ? 'Reached. Well done.' : `${money(g.left)} to go`}{g.target_date ? ` · by ${new Date(g.target_date + 'T00:00').toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}</p>
                </button>
                {!g.archived && <button className="btn-ghost btn-sm mt-2 w-full" onClick={() => { setPut(g); setOut(false); setAmt('') }}><IconPlus size={18} />Add money</button>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit goal' : 'New savings goal'}>
        <div className="space-y-4">
          <div><label htmlFor="gl-t" className="label">What for</label><input id="gl-t" className="field" maxLength={80} value={form?.title ?? ''} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. New phone" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label htmlFor="gl-a" className="label">Target</label><input id="gl-a" className="field tnum" inputMode="decimal" placeholder="₱0" value={form?.target ?? ''} onChange={(e) => setForm({ ...form, target: e.target.value.replace(/[^\d.]/g, '') as any })} /></div>
            <div><label htmlFor="gl-d" className="label">By (optional)</label><input id="gl-d" type="date" className="field" value={form?.target_date ?? ''} onChange={(e) => setForm({ ...form, target_date: e.target.value })} /></div>
          </div>
          {form?.id && (form as Goal).moves?.length > 0 && (
            <div><p className="label">Recent</p><ul className="divide-y divide-line rounded-2xl border border-line px-4">{(form as Goal).moves.slice(0, 5).map((m) => <li key={m.id} className="flex justify-between py-2 t-caption"><span className="text-ink-3">{m.on}</span><span className="font-semibold tnum">{m.amount > 0 ? '+' : '−'}{money(Math.abs(m.amount))}</span></li>)}</ul></div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {form?.id ? <button className="btn-ghost" onClick={() => archive(form as Goal)}>{(form as Goal).archived ? 'Unarchive' : 'Archive'}</button> : <button className="btn-ghost" onClick={() => setForm(null)}>Cancel</button>}
            <button className="btn-brand" disabled={busy || !form?.title?.trim() || !(Number(form?.target) > 0)} onClick={saveGoal}>{busy ? <Spinner /> : 'Save'}</button>
          </div>
          {form?.id && <button className="btn-ghost w-full" onClick={() => { setPut(form as Goal); setOut(true); setAmt(''); setForm(null) }}>Take money out</button>}
        </div>
      </Modal>
      <Modal open={!!put} onClose={() => setPut(null)} title={out ? `Take out of ${put?.title}` : `Add to ${put?.title}`}>
        <div className="space-y-4">
          <input aria-label="Amount" autoFocus className="field text-2xl font-semibold tnum" inputMode="decimal" placeholder="₱0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))} />
          <button className="btn-brand w-full" disabled={busy || !(Number(amt) > 0)} onClick={move}>{busy ? <Spinner /> : out ? 'Take out' : 'Add'}</button>
        </div>
      </Modal>
    </>
  )
}

function Bills() {
  const nav = useNavigate()
  const { add, stamp } = useIl()
  const [rows, setRows] = useState<Task[] | null>(null)
  useEffect(() => { il<{ tasks: Task[] }>('/tasks?kind=bill&status=open&sort=due').then((r) => setRows(r.tasks)).catch(() => setRows([])) }, [stamp])
  const toggle = useToggle((t) => setRows((x) => x?.map((u) => (u.id === t.id ? t : u)) ?? null))
  return (
    <>
      <Panel title="Bills to pay" action={<PanelAction onClick={() => add('bill')}><IconPlus size={18} />Add bill</PanelAction>}>
        {!rows ? <ListSkeleton rows={3} /> : !rows.length ? <Empty title="No bills to pay" text="Track electricity, water, internet, rent, load or school fees. We remind you before they are due." cta="Add a bill" onClick={() => add('bill')} />
          : <ul className="-my-2 divide-y divide-line">{rows.map((t) => <TaskRow key={t.id} t={t} onToggle={toggle} />)}</ul>}
      </Panel>
      <button type="button" onClick={() => nav('/ride/ilista/tasks?kind=bill&status=done')}
        className="mx-4 mt-3 flex min-h-[52px] w-[calc(100%-2rem)] items-center justify-between gap-3 rounded-[20px] bg-white px-4 text-left shadow-card active:scale-[.99]">
        <span className="t-body font-semibold text-ink">Paid bills</span><IconChevronRight size={18} className="text-ink-3" />
      </button>
      <p className="mx-4 mt-2 t-caption text-ink-3">Ticking a bill only marks it paid here. iLista does not pay bills.</p>
    </>
  )
}
