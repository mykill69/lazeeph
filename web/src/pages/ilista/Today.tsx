// The iLista overview, ordered by what the person needs next: the day at a glance, what is important now, the month's money,
// a list ready to buy, what is late, what is coming up, then lists.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ListSkeleton } from '../../components/Skeleton'
import { Banner } from '../../components/ui'
import { IconCalendar, IconCart, IconCheck, IconChevronRight, IconSparkle, IconStore, IconWallet } from '../../components/icons'
import { Sloth } from '../../components/Brand'
import { ArtIlista } from '../../components/illustrations'
import { Bar, Card, EmptyState, IconTile, Row, Rows, Section } from '../../components/screen'
import { money, whenLabel, type List, type Task } from '../../lib/ilista'
import { il, useIl } from './ILista'
import { TaskRow, useToggle } from './parts'

type Home = {
  today: string; counts: { today: number; done: number; pending: number; overdue: number }
  upcoming: Task[]; overdue: Task[]; lists: List[]; recent: Task[]
  budget: { amount: number; spent: number; left: number } | null; pabakal: number
}

export default function Today() {
  const nav = useNavigate()
  const { add, stamp } = useIl()
  const [d, setD] = useState<Home | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { il<Home>('/home').then((x) => { setD(x); setErr(null) }).catch((e) => setErr(e.message)) }, [stamp])
  const swap = (t: Task) => setD((x) => x && ({ ...x, upcoming: x.upcoming.map((u) => (u.id === t.id ? t : u)), overdue: x.overdue.map((u) => (u.id === t.id ? t : u)) }))
  const toggle = useToggle(swap)

  if (err && !d) return <div className="px-4 pt-4"><Banner tone="error">{err}</Banner></div>
  if (!d) return <div className="px-4 pt-4"><ListSkeleton rows={5} /></div>
  const nothing = !d.upcoming.length && !d.overdue.length && !d.lists.length && !d.recent.length
  const planned = d.counts.done + d.counts.pending
  const toBuy = d.lists.reduce((n, l) => n + Math.max(0, l.total - l.done), 0)
  const events = d.upcoming.filter((t) => t.kind === 'event').length
  const bills = [...d.overdue, ...d.upcoming].filter((t) => t.kind === 'bill' && !t.done).length
  // The one thing to look at first: something late, else the next high-priority task.
  const urgent = [...d.overdue, ...d.upcoming.filter((t) => t.priority >= 2 && !t.done)]
  const important = urgent[0] ?? null
  const moreImportant = Math.max(0, urgent.length - 1)

  // Lazee's one line: the most useful thing to know right now, from the data (no AI).
  const next = d.upcoming[0]
  const say = d.counts.overdue > 0 ? `${d.counts.overdue} ${d.counts.overdue === 1 ? 'thing is' : 'things are'} overdue. Start there, then the rest gets easier.`
    : d.pabakal > 0 ? `${d.pabakal === 1 ? 'A list is' : `${d.pabakal} lists are`} ready to buy. A rider can get it for you.`
    : d.counts.pending > 0 ? `${d.counts.pending} left today. One at a time, you got this.`
    : d.budget && d.budget.left < 0 ? `You are ${money(-d.budget.left)} over this month's budget. Easy on the extras.`
    : next ? `All clear today. Next up: ${next.title}${next.amount ? `, ${money(next.amount)}` : ''}.`
    : 'All clear today. Add what is on your mind and I will remind you.'

  return (
    <>
      {/* Today at a glance: the four things a day is made of, each one tap away. */}
      <section className="relative z-10 mx-4 -mt-12 overflow-hidden rounded-[24px] bg-white p-4 shadow-card">
        <span className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-brand-50" aria-hidden />
        <div className="relative flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="t-headline text-ink">Today at a glance</p>
            <ul className="mt-2 space-y-1">
              <Glance icon={<IconCheck size={16} strokeWidth={2.5} />} n={planned ? `${d.counts.done}/${planned}` : 0} text={planned ? 'tasks done' : 'tasks today'} onClick={() => nav('/ride/ilista/tasks')} />
              <Glance icon={<IconCart size={16} />} n={toBuy} text={toBuy === 1 ? 'item to buy' : 'items to buy'} onClick={() => nav('/ride/ilista/lists')} />
              <Glance icon={<IconCalendar size={16} />} n={events} text={events === 1 ? 'appointment this week' : 'appointments this week'} onClick={() => nav('/ride/ilista/calendar')} />
              <Glance icon={<IconWallet size={16} />} n={bills} text={bills === 1 ? 'bill due soon' : 'bills due soon'} onClick={() => nav('/ride/ilista/tasks?kind=bill')} />
            </ul>
          </div>
          <ArtIlista size={96} className="relative shrink-0" />
        </div>
        {planned > 0 && <Bar value={d.counts.done / planned} className="relative mt-3" />}
        {/* Lazee's one line: the most useful thing to know right now, from the data (no AI). */}
        <div className="relative mt-3 flex items-center gap-2.5 rounded-[16px] bg-brand-50 p-2 pr-3">
          <Sloth size={32} rounded="rounded-full" className="shrink-0" />
          <p className="min-w-0 t-caption leading-snug text-ink"><span className="font-semibold text-brand-700">Lazee: </span>{say}</p>
        </div>
      </section>

      {important && (
        <Section title="Important now">
          <button type="button" onClick={() => nav(`/ride/ilista/tasks/${important.id}`)} className="mx-4 flex w-[calc(100%-2rem)] items-stretch gap-3 rounded-[20px] bg-white p-3 text-left shadow-card active:scale-[.99]">
            <span className={`w-1 shrink-0 rounded-full ${important.overdue ? 'bg-brand-700' : 'bg-accent'}`} aria-hidden />
            <span className="min-w-0 flex-1 py-0.5">
              <span className="block truncate t-body font-semibold text-ink">{important.title}</span>
              <span className="block truncate t-caption text-ink-3">{important.overdue ? 'Overdue · ' : ''}{important.due_date ? whenLabel(important.due_date, important.due_time) : 'No date'}{important.category ? ` · ${important.category}` : ''}</span>
              {moreImportant > 0 && <span className="mt-1.5 inline-block rounded-full bg-brand-50 px-2.5 py-0.5 t-caption font-semibold text-brand-700">{moreImportant} more important</span>}
            </span>
            <IconChevronRight size={18} className="shrink-0 self-center text-ink-4" />
          </button>
        </Section>
      )}

      {d.budget && (
        <button type="button" onClick={() => nav('/ride/ilista/money')} className={`mx-4 mt-3 block w-[calc(100%-2rem)] rounded-[20px] p-4 text-left active:scale-[.99] ${d.budget.left < 0 ? 'bg-amber-50 ring-1 ring-inset ring-amber-200' : 'bg-white shadow-card'}`}>
          <span className="flex items-end justify-between gap-3">
            <span className="min-w-0">
              <span className="block t-caption font-semibold uppercase tracking-eyebrow text-ink-3">This month</span>
              <span className="block text-[22px] font-semibold leading-tight tnum text-ink">{money(d.budget.spent)}</span>
            </span>
            <span className={`shrink-0 t-caption tnum ${d.budget.left < 0 ? 'font-semibold text-amber-800' : 'text-ink-3'}`}>{d.budget.left < 0 ? `${money(-d.budget.left)} over` : `${money(d.budget.left)} left of ${money(d.budget.amount)}`}</span>
          </span>
          <Bar value={Math.min(1, d.budget.spent / (d.budget.amount || 1))} className="mt-3" />
        </button>
      )}

      {d.pabakal > 0 && (
        <button type="button" onClick={() => nav('/ride/food/pabakal')} className="mx-4 mt-3 flex w-[calc(100%-2rem)] items-center gap-3 rounded-[20px] bg-brand-50 px-4 py-3 text-left active:scale-[.99]">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-white text-brand-700"><IconStore size={20} /></span>
          <span className="min-w-0 flex-1">
            <span className="block t-caption font-semibold uppercase tracking-eyebrow text-brand-700">Ready to buy</span>
            <span className="block t-body font-semibold text-ink">{d.pabakal === 1 ? '1 list for Pabakal' : `${d.pabakal} lists for Pabakal`}</span>
          </span>
          <IconChevronRight size={18} className="text-brand-700" />
        </button>
      )}

      {nothing ? (
        <Card className="mt-5"><EmptyState art={<ArtIlista size={96} />} title="Plan your day" text="Add a task, a bill or a shopping list. We remind you on time." cta="Add a task" onClick={() => add('task')} /></Card>
      ) : <>
        {d.overdue.length > 0 && (
          <Section title="Overdue" action="See all" onAction={() => nav('/ride/ilista/tasks?status=overdue')}>
            <Card><Rows>{d.overdue.map((t) => <TaskRow key={t.id} t={t} onToggle={toggle} />)}</Rows></Card>
          </Section>
        )}
        <Section title="Coming up" action="Calendar" onAction={() => nav('/ride/ilista/calendar')}>
          <Card>{d.upcoming.length ? <Rows>{d.upcoming.map((t) => <TaskRow key={t.id} t={t} onToggle={toggle} />)}</Rows>
            : <p className="p-4 t-body text-ink-3">Nothing in the next 7 days.</p>}</Card>
        </Section>
        {d.lists.length > 0 && (
          <Section title="Shopping lists" action="All lists" onAction={() => nav('/ride/ilista/lists')}>
            <Card>
              <Rows>
                {d.lists.map((l) => (
                  <Row key={l.id} icon={<IconTile><IconCart size={20} /></IconTile>} onClick={() => nav(`/ride/ilista/lists/${l.id}`)}
                    title={l.name} sub={`${l.done} of ${l.total} bought`}>
                    <Bar value={l.total ? l.done / l.total : 0} className="w-16 shrink-0" />
                  </Row>
                ))}
              </Rows>
            </Card>
          </Section>
        )}
      </>}

      <Card className="mt-5">
        <Rows>
          <Row icon={<IconTile><IconSparkle size={20} /></IconTile>} onClick={() => nav('/ride/ilista/assistant')} title="Plan my day" sub="The assistant suggests an order for your tasks" />
        </Rows>
      </Card>
    </>
  )
}

/** One line of the glance card: a tinted icon, a bold number, what it counts. */
function Glance({ icon, n, text, onClick }: { icon: React.ReactNode; n: number | string; text: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex min-h-[36px] w-full items-center gap-2.5 text-left active:opacity-60">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[10px] bg-brand-50 text-brand-700">{icon}</span>
        <span className="min-w-0 truncate t-body text-ink-2"><b className="font-semibold text-ink tnum">{n}</b> {text}</span>
      </button>
    </li>
  )
}

export function Progress({ value }: { value: number }) {
  return <Bar value={value} className="w-16 shrink-0" />
}
