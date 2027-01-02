// One task, bill or appointment: its details, its steps, and the actions (done, snooze, edit, delete, break it down).
import { lazy, Suspense, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { DetailSkeleton } from '../../components/Skeleton'
import { Banner, Modal, Spinner } from '../../components/ui'
import { IconBell, IconCalendar, IconClock, IconFlag, IconPencil, IconPlus, IconRepeat, IconSparkle, IconTrash, IconWallet, IconX } from '../../components/icons'
import { Card, IconTile, LargeTitle, Row, Rows, Section } from '../../components/screen'
import { KIND_LABEL, money, OFFSETS, PRIORITY, RECUR_LABEL, SNOOZE, whenLabel, type Task } from '../../lib/ilista'
import { dateTime } from '../../lib/format'
import { il, useIl } from './ILista'
import { Check, useToggle } from './parts'

const TaskForm = lazy(() => import('./TaskForm'))

export default function TaskDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { toast, bump } = useIl()
  const [t, setT] = useState<Task | null>(null)
  const [nextAt, setNextAt] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [snooze, setSnooze] = useState(false)
  const [step, setStep] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const load = () => il<{ task: Task; next_reminder: string | null }>(`/tasks/${id}`).then((r) => { setT(r.task); setNextAt(r.next_reminder) }).catch((e) => setErr(e.status === 404 ? 'This item was deleted.' : e.message))
  useEffect(() => { load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = useToggle((x) => { setT(x); if (x.id === t?.id) load() })

  if (err) return <div className="px-4 pt-4"><Banner tone="error">{err}</Banner><button className="btn-ghost mt-4 w-full" onClick={() => nav('/ride/ilista/tasks')}>Back to tasks</button></div>
  if (!t) return <div className="px-4 pt-4"><DetailSkeleton /></div>

  const doSnooze = async (m: number) => {
    setBusy('snooze')
    try { const r = await il<{ at: string }>(`/tasks/${t.id}/snooze`, { body: { minutes: m } }); setSnooze(false); setNextAt(r.at); toast(`We will remind you again at ${dateTime(r.at)}`) }
    catch (e: any) { toast(e.message) } finally { setBusy(null) }
  }
  const remove = async () => {
    setBusy('del')
    try { await il(`/tasks/${t.id}`, { method: 'DELETE' }); bump(); toast('Deleted'); nav('/ride/ilista/tasks', { replace: true }) }
    catch (e: any) { toast(e.message); setBusy(null) }
  }
  const addStep = async () => {
    if (!step.trim()) return
    const title = step.trim()
    setStep('')
    try { const r = await il<{ task: Task }>(`/tasks/${t.id}/steps`, { body: { titles: [title] } }); setT(r.task) } catch (e: any) { toast(e.message); setStep(title) }
  }
  const toggleStep = async (s: { id: number; done: boolean }) => {
    setT({ ...t, steps: t.steps?.map((x) => (x.id === s.id ? { ...x, done: !s.done } : x)) ?? null })
    try { await il(`/tasks/${s.id}/done`, { body: { done: !s.done } }) } catch (e: any) { toast(e.message); load() }
  }
  const delStep = async (sid: number) => {
    setT({ ...t, steps: t.steps?.filter((x) => x.id !== sid) ?? null })
    try { await il(`/tasks/${sid}`, { method: 'DELETE' }) } catch (e: any) { toast(e.message); load() }
  }
  const doneLabel = t.kind === 'bill' ? (t.done ? 'Paid' : 'Mark as paid') : t.done ? 'Done' : 'Mark as done'

  const reminders = t.remind.length ? t.remind.map((m) => OFFSETS.find((o) => o.m === m)?.label ?? `${m} min before`).join(', ') : 'None'
  // next_reminder is on the user's iLista clock (with its offset): show that wall time, not the phone's.
  const nextLine = nextAt ? `Next: ${dateTime(nextAt.slice(0, 19))}` : t.done ? undefined : t.due_date ? 'No more reminders for this one' : undefined

  return (
    <>
      <LargeTitle eyebrow={`${KIND_LABEL[t.kind]} · ${t.category}`}
        title={<span className={t.done ? 'text-ink-3 line-through' : ''}>{t.title}</span>}
        sub={t.overdue ? <span className="font-semibold text-amber-700">Overdue</span> : t.done ? (t.kind === 'bill' ? 'Paid' : 'Done') : undefined} />

      <Card className="mt-3">
        <Rows>
          <Row icon={<IconTile><IconCalendar size={20} /></IconTile>} title={t.due_date ? whenLabel(t.due_date, t.due_time) + (t.all_day ? ' · all day' : '') : 'No date'} sub="When" />
          {t.recur && <Row icon={<IconTile><IconRepeat size={20} /></IconTile>} title={RECUR_LABEL[t.recur] + (t.recur_until ? ` until ${new Date(t.recur_until + 'T00:00').toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}` : '')} sub="Repeats" />}
          <Row icon={<IconTile><IconBell size={20} /></IconTile>} title={reminders} sub={nextLine ?? 'Reminders'} />
          {t.amount != null && <Row icon={<IconTile><IconWallet size={20} /></IconTile>} title={<span className="font-semibold tnum">{money(t.amount)}</span>} sub="Amount" />}
          <Row icon={<IconTile tone={t.priority >= 2 ? 'brand' : 'neutral'}><IconFlag size={20} /></IconTile>} title={PRIORITY[t.priority]} sub="Priority" />
        </Rows>
        {t.notes && <p className="whitespace-pre-wrap break-words border-t border-line p-4 t-body text-ink-2">{t.notes}</p>}
      </Card>

      {t.kind !== 'event' && (
        <Section title="Steps" action="Break it down" onAction={() => nav(`/ride/ilista/assistant?mode=steps&task=${t.id}`)}>
          <Card>
            {!!t.steps?.length && (
              <ul className="divide-y divide-line border-b border-line [&>li]:ml-4 [&>li]:pr-4">
                {t.steps.map((s) => (
                  <li key={s.id} className="flex min-h-[56px] items-center gap-4 py-2">
                    <Check on={s.done} onClick={() => toggleStep(s)} label={`${s.done ? 'Not done' : 'Done'}: ${s.title}`} />
                    <span className={`min-w-0 flex-1 break-words t-body ${s.done ? 'text-ink-3 line-through' : 'text-ink'}`}>{s.title}</span>
                    <button className="tap-44 relative grid h-8 w-8 place-items-center rounded-full text-ink-3 hover:bg-paper" onClick={() => delStep(s.id)} aria-label={`Remove step ${s.title}`}><IconX size={16} /></button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center gap-2 p-2 pl-4">
              <label htmlFor="td-step" className="sr-only">New step</label>
              <input id="td-step" className="h-11 min-w-0 flex-1 bg-transparent t-body text-ink placeholder:text-ink-3 focus:outline-none" maxLength={160} placeholder="Add a step" value={step} onChange={(e) => setStep(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addStep()} />
              <button className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors ${step.trim() ? 'bg-brand text-white' : 'bg-ink/[0.06] text-ink-4'}`} disabled={!step.trim()} onClick={addStep} aria-label="Add step"><IconPlus size={22} /></button>
            </div>
          </Card>
          {!t.steps?.length && <p className="mx-4 mt-2 flex items-center gap-2 t-caption text-ink-3"><IconSparkle size={16} />Big task? Break it down into small steps.</p>}
        </Section>
      )}

      <Section title="Manage">
        <Card>
          <Rows>
            {!t.done && t.due_date && <Row icon={<IconTile><IconClock size={20} /></IconTile>} title="Snooze" sub="Remind me again in a while" onClick={() => setSnooze(true)} />}
            <Row icon={<IconTile><IconPencil size={20} /></IconTile>} title="Edit" sub="Date, reminders, repeat, priority" onClick={() => setEditing(true)} />
            <Row icon={<IconTile><IconTrash size={20} className="text-sos" /></IconTile>} title={`Delete ${KIND_LABEL[t.kind].toLowerCase()}`} danger chevron={false} onClick={() => setConfirmDel(true)} />
          </Rows>
        </Card>
      </Section>

      {/* The one primary action, pinned. */}
      {t.kind !== 'event' && <>
        <div className="h-24" aria-hidden />
        <div className="hide-on-kb liquid fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
          <button className={t.done ? 'btn-ghost w-full' : 'btn-brand w-full'} onClick={() => toggle(t)}>{t.done ? `${doneLabel} · Undo` : doneLabel}</button>
        </div>
      </>}

      <Modal open={snooze} onClose={() => setSnooze(false)} title="Remind me again in">
        <div className="grid grid-cols-2 gap-2">
          {SNOOZE.map((m) => <button key={m} className="btn-ghost" disabled={!!busy} onClick={() => doSnooze(m)}>{m < 60 ? `${m} minutes` : '1 hour'}</button>)}
        </div>
      </Modal>
      <Modal open={confirmDel} onClose={() => setConfirmDel(false)} title={`Delete this ${KIND_LABEL[t.kind].toLowerCase()}?`}>
        <p className="t-body text-ink-3">“{t.title}”{t.steps?.length ? ' and its steps' : ''} will be removed, with its reminders.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={() => setConfirmDel(false)}>Keep it</button>
          <button className="btn-danger" onClick={remove} disabled={busy === 'del'}>{busy === 'del' ? <Spinner /> : 'Delete'}</button>
        </div>
      </Modal>
      <Suspense fallback={null}>
        {editing && <TaskForm task={t} onClose={() => setEditing(false)} onSaved={(x) => { setEditing(false); setT(x); bump(); load(); toast('Saved. Reminders updated.') }} />}
      </Suspense>
    </>
  )
}
