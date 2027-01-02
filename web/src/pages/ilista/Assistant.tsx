// The iLista assistant. It suggests; you decide. Every suggestion is shown as a card you can change, and nothing is
// saved until you tap the save button on it. It runs on LazeePH's own AI model; the chat is kept on this screen only.
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Banner, Spinner } from '../../components/ui'
import { IconCalendar, IconCart, IconChart, IconCheck, IconFlag, IconPlus, IconSend, IconWallet, IconX } from '../../components/icons'
import { Sloth } from '../../components/Brand'
import { money, PRIORITY, RECUR_LABEL, whenLabel, type Kind, type List, type Recur, type Task } from '../../lib/ilista'
import { LargeTitle } from '../../components/screen'
import { il, useIl } from './ILista'
import { Check } from './parts'

const TaskForm = lazy(() => import('./TaskForm'))

type Mode = 'task' | 'list' | 'steps' | 'plan' | 'prioritize' | 'review' | 'spend'
type TaskProposal = { title: string; kind: Kind; due_date: string | null; due_time: string | null; priority: number; category: string; recur: Recur | null; amount: number | null; remind: number[] }
type Reply =
  | { mode: 'task'; proposal: TaskProposal; ask: string | null }
  | { mode: 'list'; proposal: { name: string; items: { name: string; qty: number | null; unit: string | null }[] } }
  | { mode: 'steps'; proposal: { task_id: number; steps: string[] } }
  | { mode: 'plan' | 'prioritize'; order: Ordered[]; note: string }
  | { mode: 'review' | 'spend'; facts: Record<string, any>; tips: string[] }
type Ordered = { id: number; title: string; kind: Kind; priority: number; why: string; due_date: string | null; due_time: string | null; overdue: boolean }
type Msg = { id: number; who: 'me' | 'ai'; text?: string; reply?: Reply; done?: string; error?: string }

// plan and prioritize are worked out by the server without the model: instant, and they work with the assistant off.
const CHIPS: { mode: Mode; label: string; sub: string; icon: ReactNode; hint?: string; local?: boolean }[] = [
  { mode: 'plan', label: 'Plan my day', sub: 'What to do today, in order', icon: <IconCalendar size={20} />, local: true },
  { mode: 'prioritize', label: 'Prioritize', sub: 'Late and urgent first', icon: <IconFlag size={20} />, local: true },
  { mode: 'task', label: 'Add a task', sub: 'Say it, I fill the form', icon: <IconPlus size={20} />, hint: 'e.g. Remind me to pay the electricity bill on the 15th at 9am' },
  { mode: 'list', label: 'Shopping list', sub: 'From a short note', icon: <IconCart size={20} />, hint: 'e.g. Groceries for a week of meals for 4' },
  { mode: 'review', label: 'Weekly review', sub: 'How your week went', icon: <IconChart size={20} /> },
  { mode: 'spend', label: 'My spending', sub: 'This month, by category', icon: <IconWallet size={20} /> },
]

export default function Assistant() {
  const nav = useNavigate()
  const { toast, bump } = useIl()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState<{ ready: boolean; reason: string | null } | null>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [mode, setMode] = useState<Mode>('task')
  const [picked, setPicked] = useState(false)   // highlight a typing chip only once the user chose it
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  // "Still thinking" only after a few seconds: quick answers should not flash a warning.
  const [slow, setSlow] = useState(false)
  useEffect(() => { if (!busy) { setSlow(false); return } const t = setTimeout(() => setSlow(true), 4000); return () => clearTimeout(t) }, [busy])
  useEffect(() => { il<{ ready: boolean; reason: string | null }>('/ai').then(setStatus).catch(() => setStatus({ ready: false, reason: 'The assistant is not available right now.' })) }, [])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs, busy])

  const ask = async (m: Mode, said?: string, taskId?: number) => {
    const label = said ?? CHIPS.find((c) => c.mode === m)?.label ?? 'Break this task into steps'
    const id = Date.now()
    setMsgs((x) => [...x, { id, who: 'me', text: label }])
    setBusy(true)
    try {
      const r = await il<any>('/ai', { body: { mode: m, text: said, task_id: taskId } })
      setMsgs((x) => [...x, { id: id + 1, who: 'ai', reply: { mode: m, ...r } as Reply }])
    } catch (e: any) {
      setMsgs((x) => [...x, { id: id + 1, who: 'ai', error: e.message ?? 'The assistant did not answer. Try again.' }])
    } finally { setBusy(false) }
  }
  // "Break it down" from a task's page.
  useEffect(() => {
    const t = Number(params.get('task'))
    if (params.get('mode') === 'steps' && t && status?.ready) { setParams({}, { replace: true }); ask('steps', undefined, t) }
  }, [status]) // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => { if (text.trim().length < 3 || busy) return; ask(mode, text.trim()); setText(''); if (box.current) box.current.style.height = '' }
  const chip = (c: typeof CHIPS[number]) => { if (c.hint) { setMode(c.mode); setPicked(true); setText(''); box.current?.focus() } else ask(c.mode) }
  const finish = (id: number, done: string) => setMsgs((x) => x.map((m) => (m.id === id ? { ...m, done } : m)))
  const needsText = mode === 'task' || mode === 'list'

  const canAsk = (c: typeof CHIPS[number]) => !busy && (c.local || !!status?.ready)
  const hint = CHIPS.find((c) => c.mode === mode)?.hint

  return (
    <div className="flex min-h-[calc(100%-60px)] flex-col">
      <LargeTitle title="Assistant" sub="Suggestions only. Nothing is saved until you confirm it."
        trailing={msgs.length > 0 ? <button className="min-h-[44px] shrink-0 px-2 t-body font-semibold text-brand-700" onClick={() => setMsgs([])}>Clear</button> : undefined} />
      {status && !status.ready && <div className="mx-4 mt-2"><Banner tone="warn">{status.reason} Plan my day and Prioritize still work.</Banner></div>}

      {!msgs.length ? (
        // First look: Lazee says hello, and every action is a card with an icon (nothing hidden off-screen).
        <div className="mt-3 px-4">
          <div className="flex items-end gap-2">
            <Sloth size={40} rounded="rounded-full" className="shrink-0" />
            <p className="rounded-[18px] rounded-bl-[6px] bg-white px-4 py-2.5 t-body text-ink shadow-card">What can I help you sort out? Tap one, or type a task below.</p>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2" role="group" aria-label="What to ask">
            {CHIPS.map((c) => {
              const on = picked && !!c.hint && mode === c.mode
              return (
                <button key={c.mode} disabled={!canAsk(c)} onClick={() => chip(c)}
                  className={`flex min-h-[88px] flex-col justify-between rounded-[20px] p-3 text-left transition-transform active:scale-[.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-45 ${on ? 'bg-brand-50 ring-2 ring-brand' : 'bg-white shadow-card'}`}>
                  <span className={`grid h-9 w-9 place-items-center rounded-[12px] ${c.local ? 'hero-brand text-white' : 'bg-brand-50 text-brand-700'}`}>{c.icon}</span>
                  <span><span className="block t-body font-semibold text-ink">{c.label}</span><span className="block truncate t-caption text-ink-3">{c.sub}</span></span>
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="relative mt-2">
          <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pr-10" role="group" aria-label="What to ask">
            {CHIPS.map((c) => (
              <button key={c.mode} disabled={!canAsk(c)} onClick={() => chip(c)}
                className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 t-body font-semibold transition-colors disabled:opacity-45 ${picked && c.hint && mode === c.mode ? 'bg-brand-700 text-white' : 'bg-white text-ink ring-1 ring-inset ring-line-2'}`}>
                <span className={picked && c.hint && mode === c.mode ? 'text-white' : 'text-brand-700'}>{c.icon}</span>{c.label}
              </button>
            ))}
          </div>
          <span className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-paper to-transparent" aria-hidden />
        </div>
      )}

      <div className="mt-4 flex-1 space-y-3 px-4 pb-2">
        {msgs.map((m) => m.who === 'me'
          ? <div key={m.id} className="ml-auto w-fit max-w-[85%] rounded-[20px] rounded-br-[6px] bg-brand-700 px-4 py-2 t-body text-white">{m.text}</div>
          : (
            <div key={m.id} className="flex items-end gap-2">
              <Sloth size={28} rounded="rounded-full" className="mb-1 shrink-0" />
              <div className="min-w-0 flex-1 rounded-[20px] rounded-bl-[6px] bg-white p-4 shadow-card">
                {m.error ? <p className="t-body text-sos">{m.error}</p>
                  : m.done ? <p className="flex items-center gap-2 t-body text-ink-2"><IconCheck size={18} className="shrink-0 text-brand-700" />{m.done}</p>
                  : <ReplyCard reply={m.reply!} onDone={(t) => { finish(m.id, t); bump(); toast(t) }} onOpen={(id) => nav(`/ride/ilista/tasks/${id}`)} onError={toast} onChanged={bump} />}
              </div>
            </div>
          ))}
        {busy && (
          <div className="flex items-end gap-2" role="status" aria-label="Thinking">
            <Sloth size={28} rounded="rounded-full" className="mb-1 shrink-0" />
            <div className="rounded-[20px] rounded-bl-[6px] bg-white px-4 py-3 shadow-card">
              <span className="flex gap-1" aria-hidden>{[0, 1, 2].map((i) => <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-brand" style={{ animationDelay: `${i * 0.15}s` }} />)}</span>
              {slow && <span className="mt-1.5 block t-caption text-ink-3">Still thinking… this can take up to a minute</span>}
            </div>
          </div>
        )}
        <div ref={end} />
      </div>

      {/* The composer sits on the page colour, so nothing shows through it; the example sits inside it. */}
      <div className="sticky bottom-0 z-10 bg-gradient-to-t from-paper from-70% to-transparent px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-4">
        <div className="rounded-[24px] bg-white p-1.5 shadow-card">
          {needsText && hint && (
            <div className="flex items-center gap-2 px-3 pt-1.5">
              <span className="min-w-0 flex-1 truncate t-caption text-ink-3">{hint}</span>
              <button className="shrink-0 t-caption font-semibold text-brand-700" onClick={() => setText(hint.replace(/^e\.g\. /, ''))}>Use example</button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <label htmlFor="ai-text" className="sr-only">Message</label>
            <textarea id="ai-text" ref={box} rows={1} className="max-h-32 min-h-[44px] min-w-0 flex-1 resize-none bg-transparent px-3 py-2.5 t-body text-ink placeholder:text-ink-3 focus:outline-none" maxLength={600} disabled={!status?.ready}
              placeholder={!status?.ready ? 'Typing needs the assistant' : mode === 'list' ? 'What do you need to buy?' : 'Tell me a task, with its date'} value={text}
              onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px` }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
            <button className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors ${text.trim().length >= 3 && status?.ready && !busy ? 'bg-brand text-white' : 'bg-ink/[0.06] text-ink-4'}`}
              disabled={busy || text.trim().length < 3 || !status?.ready} onClick={send} aria-label="Send"><IconSend size={20} /></button>
          </div>
        </div>
      </div>
    </div>
  )
}

function ReplyCard({ reply: r, onDone, onOpen, onError, onChanged }: { reply: Reply; onDone: (t: string) => void; onOpen: (id: number) => void; onError: (t: string) => void; onChanged: () => void }) {
  if (r.mode === 'task') return <TaskCard p={r.proposal} ask={r.ask} onDone={onDone} onError={onError} />
  if (r.mode === 'list') return <ListCard p={r.proposal} onDone={onDone} onError={onError} />
  if (r.mode === 'steps') return <StepsCard p={r.proposal} onDone={onDone} onError={onError} />
  if (r.mode === 'plan' || r.mode === 'prioritize') return <OrderCard r={r} onOpen={onOpen} onError={onError} onChanged={onChanged} />
  const s = r as Extract<Reply, { mode: 'review' | 'spend' }>
  const f = s.facts
  return (
    <>
      <p className="eyebrow">{r.mode === 'review' ? 'Your week' : `Spending · ${f.month}`}</p>
      {r.mode === 'review' ? (
        <dl className="mt-2 grid grid-cols-2 gap-2 t-body">
          <Fact k="Done this week" v={f.done_this_week} /><Fact k="Still open" v={f.open} /><Fact k="Overdue" v={f.overdue} /><Fact k="Due in 7 days" v={f.due_next_7_days} />
        </dl>
      ) : (
        <>
          <p className="mt-2 t-title tnum">{money(f.spent)}{f.budget ? <span className="t-body text-ink-3"> of {money(f.budget)}</span> : null}</p>
          <ul className="mt-2 space-y-1">{Object.entries(f.by_category as Record<string, number>).map(([c, v]) => <li key={c} className="flex justify-between t-body"><span>{c}</span><span className="tnum">{money(v)}</span></li>)}</ul>
          {!Object.keys(f.by_category).length && <p className="t-body text-ink-3">Nothing written down this month yet.</p>}
        </>
      )}
      {s.tips.length > 0 && <ul className="mt-4 space-y-1.5 border-t border-line pt-4">{s.tips.map((t, i) => <li key={i} className="flex gap-2.5 t-body"><span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-ink-3" />{t}</li>)}</ul>}
      {r.mode === 'spend' && <p className="mt-4 t-caption text-ink-3">From what you typed in. Observations, not financial advice.</p>}
    </>
  )
}

/** The order, with the reason for each place. Tick one off right here; tap it to open. */
function OrderCard({ r, onOpen, onError, onChanged }: { r: Extract<Reply, { mode: 'plan' | 'prioritize' }>; onOpen: (id: number) => void; onError: (t: string) => void; onChanged: () => void }) {
  const [done, setDone] = useState<Set<number>>(new Set())
  const tick = async (o: Ordered) => {
    const on = !done.has(o.id)
    setDone((d) => { const n = new Set(d); if (on) n.add(o.id); else n.delete(o.id); return n })
    try { await il(`/tasks/${o.id}/done`, { body: { done: on } }); onChanged() }
    catch (e: any) { setDone((d) => { const n = new Set(d); if (on) n.delete(o.id); else n.add(o.id); return n }); onError(e.message ?? 'Could not save. Try again.') }
  }
  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <p className="eyebrow">{r.mode === 'plan' ? 'A plan for today' : 'Suggested order'}</p>
        {r.order.length > 0 && <p className="t-caption text-ink-3 tnum">{done.size} of {r.order.length} done</p>}
      </div>
      {!r.order.length ? <p className="mt-2 t-body">{r.note || 'Nothing to order.'}</p> : (
        <ol className="-mx-1 mt-2 divide-y divide-line">
          {r.order.map((o, i) => {
            const d = done.has(o.id)
            return (
              <li key={o.id} className="flex items-center gap-3 px-1 py-2">
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full t-caption font-semibold tnum ${o.overdue && !d ? 'bg-brand-700 text-white' : 'bg-brand-50 text-brand-800'}`}>{i + 1}</span>
                <button className="min-w-0 flex-1 text-left active:opacity-60" onClick={() => onOpen(o.id)}>
                  <span className={`block truncate t-body ${d ? 'text-ink-3 line-through' : 'text-ink'}`}>{o.title}</span>
                  <span className="block truncate t-caption text-ink-3">
                    <span className={o.overdue ? 'font-semibold text-brand-700' : ''}>{o.why}</span>
                    {o.due_date && !o.why.startsWith('Due today') ? ` · ${whenLabel(o.due_date, o.due_time)}` : ''}
                  </span>
                </button>
                <Check on={d} onClick={() => tick(o)} label={`${d ? 'Not done' : 'Done'}: ${o.title}`} />
              </li>
            )
          })}
        </ol>
      )}
      {r.note && r.order.length > 0 && <p className="mt-3 rounded-[14px] bg-brand-50 px-3 py-2 t-caption text-ink-2">{r.note}</p>}
    </>
  )
}

const Fact = ({ k, v }: { k: string; v: number }) => <div className="rounded-[16px] bg-paper p-3"><dt className="t-caption text-ink-3">{k}</dt><dd className="text-xl font-semibold tnum">{v}</dd></div>

function TaskCard({ p, ask, onDone, onError }: { p: TaskProposal; ask: string | null; onDone: (t: string) => void; onError: (t: string) => void }) {
  const [t, setT] = useState(p)
  const [busy, setBusy] = useState(false)
  const [more, setMore] = useState(false)
  const save = async () => {
    setBusy(true)
    try { await il<{ task: Task }>('/tasks', { body: { ...t, due_date: t.due_date || null, due_time: t.due_date ? t.due_time || null : null, recur: t.due_date ? t.recur : null } }); onDone(`Saved “${t.title}”${t.due_date ? ` for ${whenLabel(t.due_date, t.due_time).toLowerCase()}` : ''}.`) }
    catch (e: any) { onError(e.message) } finally { setBusy(false) }
  }
  return (
    <>
      <p className="eyebrow">Suggested {t.kind === 'bill' ? 'bill' : t.kind === 'event' ? 'appointment' : 'task'}</p>
      {ask && <p className="mt-2 t-body text-amber-700">{ask}</p>}
      <label htmlFor="ai-t" className="sr-only">Title</label>
      <input id="ai-t" className="field mt-2" value={t.title} maxLength={160} onChange={(e) => setT({ ...t, title: e.target.value })} />
      <div className="mt-2 grid grid-cols-2 gap-2">
        <input aria-label="Date" type="date" className="field" value={t.due_date ?? ''} onChange={(e) => setT({ ...t, due_date: e.target.value || null })} />
        <input aria-label="Time" type="time" className="field" value={t.due_time ?? ''} disabled={!t.due_date} onChange={(e) => setT({ ...t, due_time: e.target.value || null })} />
      </div>
      <p className="mt-2 t-caption text-ink-3">{[PRIORITY[t.priority], t.category, t.recur && t.due_date ? RECUR_LABEL[t.recur] : null, t.amount != null ? money(t.amount) : null, !t.due_date ? 'No date given' : null].filter(Boolean).join(' · ')}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="btn-ghost" onClick={() => setMore(true)}>Edit more</button>
        <button className="btn-brand" onClick={save} disabled={busy || !t.title.trim()}>{busy ? <Spinner /> : `Save ${t.kind === 'bill' ? 'bill' : t.kind === 'event' ? 'appointment' : 'task'}`}</button>
      </div>
      <Suspense fallback={null}>{more && <TaskForm kind={t.kind} preset={t as any} onClose={() => setMore(false)} onSaved={(x) => { setMore(false); onDone(`Saved “${x.title}”.`) }} />}</Suspense>
    </>
  )
}

function ListCard({ p, onDone, onError }: { p: { name: string; items: { name: string; qty: number | null; unit: string | null }[] }; onDone: (t: string) => void; onError: (t: string) => void }) {
  const [name, setName] = useState(p.name)
  const [items, setItems] = useState(p.items.map((i) => ({ ...i, keep: true })))
  const [busy, setBusy] = useState(false)
  const kept = items.filter((i) => i.keep && i.name.trim())
  const save = async () => {
    setBusy(true)
    try { const r = await il<{ list: List }>('/lists', { body: { name: name.trim() || 'Shopping list', kind: 'shopping', items: kept.map(({ keep: _, ...i }) => ({ ...i, name: i.name.trim() })) } }); onDone(`Made the list “${r.list.name}” with ${r.list.total} items.`) }
    catch (e: any) { onError(e.message) } finally { setBusy(false) }
  }
  return (
    <>
      <p className="eyebrow">Suggested shopping list</p>
      <input aria-label="List name" className="field mt-2" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <ul className="mt-2 divide-y divide-line">
        {items.map((i, k) => (
          <li key={k} className="flex min-h-[48px] items-center gap-4">
            <Check on={i.keep} onClick={() => setItems((x) => x.map((y, j) => (j === k ? { ...y, keep: !y.keep } : y)))} label={`Keep ${i.name}`} />
            <input aria-label={`Item ${k + 1}`} className={`min-w-0 flex-1 bg-transparent py-2 t-body focus:outline-none ${i.keep ? '' : 'text-ink-4 line-through'}`} value={i.name} maxLength={120}
              onChange={(e) => setItems((x) => x.map((y, j) => (j === k ? { ...y, name: e.target.value } : y)))} />
            {i.qty != null && <span className="shrink-0 t-caption tnum text-ink-3">{i.qty}{i.unit ? ` ${i.unit}` : ''}</span>}
          </li>
        ))}
      </ul>
      <button className="btn-brand mt-4 w-full" onClick={save} disabled={busy || !kept.length}>{busy ? <Spinner /> : `Create list (${kept.length} items)`}</button>
    </>
  )
}

function StepsCard({ p, onDone, onError }: { p: { task_id: number; steps: string[] }; onDone: (t: string) => void; onError: (t: string) => void }) {
  const [steps, setSteps] = useState(p.steps.map((s) => ({ s, keep: true })))
  const [busy, setBusy] = useState(false)
  const kept = steps.filter((x) => x.keep && x.s.trim())
  const save = async () => {
    setBusy(true)
    try { await il(`/tasks/${p.task_id}/steps`, { body: { titles: kept.map((x) => x.s.trim()) } }); onDone(`Added ${kept.length} steps to the task.`) }
    catch (e: any) { onError(e.message) } finally { setBusy(false) }
  }
  return (
    <>
      <p className="eyebrow">Suggested steps</p>
      <ul className="mt-2 divide-y divide-line">
        {steps.map((x, k) => (
          <li key={k} className="flex min-h-[48px] items-center gap-4">
            <Check on={x.keep} onClick={() => setSteps((a) => a.map((y, j) => (j === k ? { ...y, keep: !y.keep } : y)))} label={`Keep step ${k + 1}`} />
            <input aria-label={`Step ${k + 1}`} className={`min-w-0 flex-1 bg-transparent py-2 t-body focus:outline-none ${x.keep ? '' : 'text-ink-4 line-through'}`} value={x.s} maxLength={160}
              onChange={(e) => setSteps((a) => a.map((y, j) => (j === k ? { ...y, s: e.target.value } : y)))} />
            <button className="tap-44 relative grid h-8 w-8 place-items-center rounded-full text-ink-3" aria-label={`Remove step ${k + 1}`} onClick={() => setSteps((a) => a.filter((_, j) => j !== k))}><IconX size={16} /></button>
          </li>
        ))}
      </ul>
      <button className="btn-brand mt-4 w-full" onClick={save} disabled={busy || !kept.length}>{busy ? <Spinner /> : `Add ${kept.length} steps`}</button>
    </>
  )
}
