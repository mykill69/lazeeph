// My Tasks: search, filter and sort tasks, bills and appointments; tick them off in place.
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ListSkeleton } from '../../components/Skeleton'
import { Banner, Modal, Spinner } from '../../components/ui'
import { IconClock, IconList, IconSliders } from '../../components/icons'
import { ArtIlista } from '../../components/illustrations'
import { Card, Choices, GlassButton, Ring, Rows, SearchField } from '../../components/screen'
import type { Task } from '../../lib/ilista'
import { Empty, Filters, il, useIl } from './ILista'
import { TaskRow, useToggle } from './parts'

const STATUS = [['open', 'To do'], ['overdue', 'Overdue'], ['done', 'Done'], ['all', 'All']] as const
const KIND = [['', 'Everything'], ['task', 'Tasks'], ['bill', 'Bills'], ['event', 'Appointments']] as const
const SORT = [['due', 'By date'], ['priority', 'By priority'], ['new', 'Newest first']] as const
type Status = typeof STATUS[number][0]
type Counts = { open: number; waiting?: number; overdue: number; done_week: number; week_pct: number }

export default function Tasks() {
  const { add, stamp } = useIl()
  const [params, setParams] = useSearchParams()
  const status = (params.get('status') as Status) || 'open'
  const kind = params.get('kind') ?? ''
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'due' | 'priority' | 'new'>('due')
  const [category, setCategory] = useState('')
  const [rows, setRows] = useState<Task[] | null>(null)
  const [cats, setCats] = useState<string[]>([])
  const [counts, setCounts] = useState<Counts | null>(null)
  const [next, setNext] = useState<number | null>(null)
  const [more, setMore] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [filtering, setFiltering] = useState(false)
  const query = (page = 1) => `/tasks?${new URLSearchParams({ status, sort, page: String(page), ...(kind ? { kind } : {}), ...(category ? { category } : {}), ...(q.trim() ? { q: q.trim() } : {}) })}`

  useEffect(() => {
    let alive = true
    const t = setTimeout(() => il<{ tasks: Task[]; next: number | null; categories: string[]; counts?: Counts }>(query())
      .then((r) => { if (alive) { setRows(r.tasks); setNext(r.next); setCats(r.categories); if (r.counts) setCounts(r.counts); setErr(null) } }).catch((e) => alive && setErr(e.message)), q ? 300 : 0)
    return () => { alive = false; clearTimeout(t) }
  }, [status, kind, sort, category, q, stamp]) // eslint-disable-line react-hooks/exhaustive-deps
  const loadMore = async () => {
    if (!next) return
    setMore(true)
    try { const r = await il<{ tasks: Task[]; next: number | null }>(query(next)); setRows((x) => [...(x ?? []), ...r.tasks]); setNext(r.next) } catch (e: any) { setErr(e.message) } finally { setMore(false) }
  }
  // A task ticked off in the "To do" view leaves it a moment later (so the tick is seen and can be undone).
  const toggle = useToggle((t) => setRows((x) => x?.map((u) => (u.id === t.id ? t : u)) ?? null))
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }) }

  const filters = (kind ? 1 : 0) + (category ? 1 : 0) + (sort !== 'due' ? 1 : 0)
  // Open but not shown: repeating tasks already done for this time, waiting for their next day.
  const waiting = status === 'open' && rows && !rows.length ? counts?.waiting ?? 0 : 0

  return (
    <>
      <div className="px-4 pt-4">
        {/* Three numbers: what is open, what is late, and how much of the week is done. Each one filters the list. */}
        {counts && (
          <div className="mb-3 grid grid-cols-3 gap-2">
            <button type="button" onClick={() => set('status', '')} className="rounded-[20px] bg-white p-3 text-left shadow-card active:scale-[.98]">
              <span className="flex items-center justify-between"><span className="text-[22px] font-semibold leading-none tnum">{counts.open}</span><span className="grid h-7 w-7 place-items-center rounded-[10px] bg-brand-50 text-brand-700"><IconList size={15} /></span></span>
              <span className="mt-2 block t-caption text-ink-3">To do</span>
            </button>
            <button type="button" onClick={() => set('status', 'overdue')} className={`rounded-[20px] p-3 text-left active:scale-[.98] ${counts.overdue ? 'bg-brand-50 ring-1 ring-inset ring-brand/20' : 'bg-white shadow-card'}`}>
              <span className="flex items-center justify-between"><span className={`text-[22px] font-semibold leading-none tnum ${counts.overdue ? 'text-brand-700' : ''}`}>{counts.overdue}</span><span className="grid h-7 w-7 place-items-center rounded-[10px] bg-white text-brand-700"><IconClock size={15} /></span></span>
              <span className="mt-2 block t-caption text-ink-3">Overdue</span>
            </button>
            <button type="button" onClick={() => set('status', 'done')} className="rounded-[20px] bg-white p-3 text-left shadow-card active:scale-[.98]">
              <span className="flex items-center justify-between"><span className="text-[22px] font-semibold leading-none tnum">{counts.week_pct}%</span><Ring value={counts.week_pct / 100} size={28} stroke={4} /></span>
              <span className="mt-2 block t-caption text-ink-3">Done this week</span>
            </button>
          </div>
        )}
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1"><SearchField id="il-q" value={q} onChange={setQ} placeholder="Search tasks" /></div>
          <div className="relative">
            <GlassButton label={filters ? `Filters, ${filters} on` : 'Filters'} active={filters > 0} onClick={() => setFiltering(true)}><IconSliders size={22} /></GlassButton>
            {filters > 0 && <span className="pointer-events-none absolute -right-1 -top-1 grid h-5 min-w-[20px] place-items-center rounded-full bg-brand-700 px-1 t-caption font-semibold text-white tnum">{filters}</span>}
          </div>
        </div>
        <div className="mt-3"><Filters label="Show" value={status} onChange={(v) => set('status', v === 'open' ? '' : v)} options={STATUS} /></div>
      </div>

      {err && <div className="mx-4 mt-3"><Banner tone="error">{err}</Banner></div>}
      <Card className="mt-3">
        {!rows ? <div className="p-4"><ListSkeleton rows={4} /></div>
          : !rows.length ? <Empty art={!q && !filters && status === 'open' ? <ArtIlista size={88} /> : undefined} title={q || filters || status !== 'open' ? undefined : waiting ? 'All done for now' : 'No tasks yet'}
            text={q || filters || status !== 'open' ? 'Nothing matches.' : waiting ? `${waiting} repeating task${waiting > 1 ? 's come' : ' comes'} back on ${waiting > 1 ? 'their' : 'its'} next day.` : 'Add what you need to do. We remind you on time.'} cta={status === 'open' && !q ? 'Add a task' : undefined} onClick={() => add(kind === 'bill' ? 'bill' : kind === 'event' ? 'event' : 'task')} />
          : <Rows>{rows.map((t) => <TaskRow key={t.id} t={t} onToggle={toggle} />)}</Rows>}
      </Card>
      {next && <div className="px-4"><button className="btn-ghost mt-4 w-full" onClick={loadMore} disabled={more}>{more ? <Spinner /> : 'Show more'}</button></div>}

      <Modal open={filtering} onClose={() => setFiltering(false)} title="Filter and sort">
        <div className="space-y-5">
          <Choices label="Type" value={kind} onChange={(v) => set('kind', v)} options={KIND} />
          <Choices label="Category" value={category} onChange={setCategory} options={[['', 'All'], ...cats.map((c) => [c, c] as const)]} />
          <Choices label="Sort" value={sort} onChange={setSort} options={SORT} />
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-ghost" disabled={!filters} onClick={() => { set('kind', ''); setCategory(''); setSort('due') }}>Reset</button>
            <button className="btn-brand" onClick={() => setFiltering(false)}>Show results</button>
          </div>
        </div>
      </Modal>
    </>
  )
}
