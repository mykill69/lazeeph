// Calendar: month, week, day and agenda views of everything with a date (tasks, bills, appointments, lists to buy).
// Repeats are shown on every date they fall on. Tap a date to see it; add something on that date from there.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ListSkeleton } from '../../components/Skeleton'
import { Banner } from '../../components/ui'
import { IconBack, IconChevronRight, IconPlus } from '../../components/icons'
import { money, todayKey, type Kind } from '../../lib/ilista'
import { GlassButton } from '../../components/screen'
import { Empty, Filters, il, Panel, PanelAction, useIl } from './ILista'

type Entry = { key: string; type: Kind | 'list'; id: number; title: string; all_day: boolean; at: string; date: string; time: string | null; done: boolean; priority: number; amount: number | null; repeat: boolean }
const VIEWS = [['month', 'Month'], ['week', 'Week'], ['day', 'Day'], ['agenda', 'Agenda']] as const
type View = typeof VIEWS[number][0]

const key = (d: Date) => todayKey(d)
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const startOfWeek = (d: Date) => addDays(d, -((d.getDay() + 6) % 7))   // weeks start on Monday
const TYPE: Record<Entry['type'], string> = { task: 'Task', bill: 'Bill', event: 'Appointment', list: 'To buy' }

export default function Calendar() {
  const nav = useNavigate()
  const { add, stamp } = useIl()
  const [view, setView] = useState<View>('month')
  const [sel, setSel] = useState(() => new Date())
  const [items, setItems] = useState<Entry[] | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const [from, to] = useMemo(() => {
    if (view === 'month') { const a = startOfWeek(new Date(sel.getFullYear(), sel.getMonth(), 1)); return [a, addDays(a, 41)] }
    if (view === 'week') { const a = startOfWeek(sel); return [a, addDays(a, 6)] }
    if (view === 'day') return [sel, sel]
    return [new Date(), addDays(new Date(), 30)]
  }, [view, sel])
  useEffect(() => {
    let alive = true
    setItems(null)
    il<{ items: Entry[] }>(`/calendar?from=${key(from)}&to=${key(to)}`).then((r) => alive && (setItems(r.items), setErr(null))).catch((e) => alive && setErr(e.message))
    return () => { alive = false }
  }, [from, to, stamp])
  const byDate = useMemo(() => {
    const m = new Map<string, Entry[]>()
    for (const e of items ?? []) m.set(e.date, [...(m.get(e.date) ?? []), e])
    return m
  }, [items])
  const today = todayKey()
  const shift = (n: number) => setSel((d) => view === 'month' ? new Date(d.getFullYear(), d.getMonth() + n, 1) : addDays(d, n * (view === 'week' ? 7 : 1)))
  const title = view === 'month' ? sel.toLocaleDateString([], { month: 'long', year: 'numeric' })
    : view === 'week' ? `${from.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${to.toLocaleDateString([], { month: 'short', day: 'numeric' })}`
    : view === 'day' ? sel.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }) : 'Next 30 days'
  const open = (e: Entry) => nav(e.type === 'list' ? `/ride/ilista/lists/${e.id}` : `/ride/ilista/tasks/${e.id}`)
  const selKey = key(sel)

  return (
    <div className="pt-4">
      <div className="px-4"><Filters label="View" value={view} onChange={setView} options={VIEWS} /></div>
      <div className="mt-3 flex items-center gap-2 px-4">
        {view !== 'agenda' && <GlassButton label="Earlier" onClick={() => shift(-1)}><IconBack size={22} /></GlassButton>}
        <div className="min-w-0 flex-1 text-center">
          <h2 className="t-headline text-ink">{title}</h2>
          {view !== 'agenda' && selKey !== today && <button className="min-h-[32px] px-2 t-caption font-semibold text-brand-700" onClick={() => setSel(new Date())}>Back to today</button>}
        </div>
        {view !== 'agenda' && <GlassButton label="Later" onClick={() => shift(1)}><IconChevronRight size={22} /></GlassButton>}
      </div>
      {err && <div className="mx-4 mt-3"><Banner tone="error">{err}</Banner></div>}

      {view === 'month' && (
        <section className="mx-4 mt-3 rounded-[20px] bg-white p-2 ring-1 ring-inset ring-line" aria-label="Month">
          <div className="grid grid-cols-7 pb-2 text-center t-caption font-semibold text-ink-3">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}</div>
          <div className="grid grid-cols-7">
            {Array.from({ length: 42 }, (_, i) => addDays(from, i)).map((d) => {
              const k = key(d), n = byDate.get(k) ?? [], out = d.getMonth() !== sel.getMonth()
              return (
                <button key={k} onClick={() => setSel(d)} aria-label={`${d.toDateString()}, ${n.length} item${n.length === 1 ? '' : 's'}`} aria-pressed={k === selKey}
                  className={`flex min-h-[48px] flex-col items-center justify-center gap-2 rounded-[14px] ${k === selKey ? 'bg-brand-50' : ''}`}>
                  <span className={`grid h-8 w-8 place-items-center rounded-full t-body tnum ${k === today ? 'bg-brand font-semibold text-white' : out ? 'text-ink-4' : k === selKey ? 'font-semibold text-brand-800' : 'text-ink'}`}>{d.getDate()}</span>
                  <span className="flex h-1.5 gap-1">{n.slice(0, 3).map((e) => <span key={e.key} className={`h-1.5 w-1.5 rounded-full ${e.done ? 'bg-ink-4' : DOT[e.type]}`} />)}</span>
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 border-t border-line px-2 pb-1 pt-2.5 t-caption text-ink-3" aria-hidden>
            {LEGEND.map(([t, label]) => <span key={t} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${DOT[t]}`} />{label}</span>)}
          </div>
        </section>
      )}
      {view === 'week' && (
        <div className="mx-4 mt-3 grid grid-cols-7 gap-2">
          {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
            const k = key(d), n = byDate.get(k)?.length ?? 0
            return (
              <button key={k} onClick={() => setSel(d)} aria-pressed={k === selKey} className={`flex min-h-[64px] flex-col items-center justify-center rounded-[16px] ${k === selKey ? 'bg-brand-700 text-white' : 'bg-white ring-1 ring-inset ring-line'}`}>
                <span className={`t-caption ${k === selKey ? 'text-white' : 'text-ink-3'}`}>{d.toLocaleDateString([], { weekday: 'narrow' })}</span>
                <span className="t-body font-semibold tnum">{d.getDate()}</span>
                <span className={`t-caption tnum ${k === selKey ? 'text-white' : 'text-ink-3'}`}>{n || ''}</span>
              </button>
            )
          })}
        </div>
      )}

      {!items ? <div className="px-4 pt-4"><ListSkeleton rows={3} /></div>
        : view === 'agenda' ? (
          [...byDate.keys()].length ? [...byDate.entries()].map(([d, es]) => (
            <Panel key={d} title={<span className="t-body font-semibold text-ink">{new Date(d + 'T00:00').toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</span>}>
              <Entries es={es} onOpen={open} />
            </Panel>
          )) : <Panel><Empty text="Nothing in the next 30 days." cta="Add something" onClick={() => add('task')} /></Panel>
        ) : (
          <Panel title={view === 'day' ? 'This day' : <span className="t-headline">{sel.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</span>}
            action={<PanelAction onClick={() => add('task', { due_date: selKey })}><IconPlus size={18} />Add</PanelAction>}>
            {(byDate.get(selKey) ?? []).length ? <Entries es={byDate.get(selKey)!} onOpen={open} /> : <Empty text="Nothing on this day." />}
          </Panel>
        )}
    </div>
  )
}

/** One colour per kind, so a glance at the month shows bills apart from tasks and appointments. */
const DOT: Record<Entry['type'], string> = { task: 'bg-brand', bill: 'bg-accent', event: 'bg-ink-2', list: 'bg-brand-300' }
const LEGEND: [Entry['type'], string][] = [['task', 'Tasks'], ['bill', 'Bills'], ['event', 'Appointments'], ['list', 'Shopping']]

function Entries({ es, onOpen }: { es: Entry[]; onOpen: (e: Entry) => void }) {
  return (
    <ul className="-my-2 divide-y divide-line">
      {es.map((e) => (
        <li key={e.key}>
          <button className="flex min-h-[56px] w-full items-center gap-4 py-2 text-left active:opacity-60" onClick={() => onOpen(e)}>
            <span className="w-16 shrink-0 t-caption font-semibold tnum text-ink-2">{e.all_day ? 'All day' : new Date(2000, 0, 1, +e.time!.slice(0, 2), +e.time!.slice(3)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
            <span className="min-w-0 flex-1">
              <span className={`block truncate t-body ${e.done ? 'text-ink-3 line-through' : 'text-ink'}`}>{e.title}</span>
              <span className="block t-caption text-ink-3">{TYPE[e.type]}{e.repeat ? ' · repeats' : ''}{e.amount != null ? ` · ${money(e.amount)}` : ''}</span>
            </span>
            <IconChevronRight size={16} className="shrink-0 text-ink-4" />
          </button>
        </li>
      ))}
    </ul>
  )
}
