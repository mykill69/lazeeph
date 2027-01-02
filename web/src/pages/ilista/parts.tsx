// Rows and controls shared by the iLista screens.
import { useNavigate } from 'react-router-dom'
import { IconCheck, IconChevronRight } from '../../components/icons'
import { KIND_LABEL, money, PRIORITY, RECUR_LABEL, whenLabel, type Task } from '../../lib/ilista'
import { il, useIl } from './ILista'

/** A round tick box with a 44 px touch area. */
export function Check({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={(e) => { e.stopPropagation(); onClick() }}
      className="tap-44 relative grid h-6 w-6 shrink-0 place-items-center rounded-full">
      <span className={`grid h-6 w-6 place-items-center rounded-full border-2 transition-colors ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-4 bg-white'}`}>{on && <IconCheck size={14} strokeWidth={3} />}</span>
    </button>
  )
}

/**
 * Tick a task off at once (optimistic) and tell the server; if the server says no, it goes back and a toast says
 * why. A repeating task: this time is saved under Done and the task moves to its next time; the toast says when.
 */
export function useToggle(onChange: (t: Task) => void) {
  const { toast, bump } = useIl()
  return async (t: Task) => {
    const next = !t.done
    onChange({ ...t, done: next, overdue: next ? false : t.overdue })
    try {
      const r = await il<{ task: Task; moved: boolean; copy: Task | null }>(`/tasks/${t.id}/done`, { body: { done: next } })
      // A repeating task: this time is saved as done (it shows under Done) and the task waits for its next time.
      // The row shows this time ticked off, then leaves "To do" when the list reloads.
      const undo = (id: number) => () => il<{ task: Task }>(`/tasks/${id}/done`, { body: { done: false } }).then((x) => { onChange(x.task); bump() })
        .catch((e: any) => toast(e.message ?? 'Could not undo. Try again.'))
      onChange(r.moved ? { ...r.task, done: true, overdue: false, due_at: t.due_at, due_date: t.due_date, due_time: t.due_time } : r.task)
      bump()
      if (r.moved && r.copy) toast(`Done. Next one: ${whenLabel(r.task.due_date, r.task.due_time)}`, { label: 'Undo', onClick: undo(r.copy.id) })
      else if (next) toast('Done', { label: 'Undo', onClick: undo(t.id) })
    } catch (e: any) {
      onChange(t)
      toast(e.message ?? 'Could not save. Try again.')
    }
  }
}

export function TaskRow({ t, onToggle }: { t: Task; onToggle: (t: Task) => void }) {
  const nav = useNavigate()
  const meta = [
    t.kind !== 'task' ? KIND_LABEL[t.kind] : null,
    t.due_date ? whenLabel(t.due_date, t.due_time) : null,
    t.recur ? RECUR_LABEL[t.recur] : null,
    t.amount != null ? money(t.amount) : null,
    t.category,
  ].filter(Boolean).join(' · ')
  const steps = t.steps?.length ? `${t.steps.filter((s) => s.done).length}/${t.steps.length} steps` : null
  return (
    <li className="relative flex min-h-[64px] items-center gap-4 py-2">
      {/* Priority shows as a short bar at the row's edge: brand for urgent, sunshine for high. */}
      {t.priority >= 2 && !t.done && <span className={`absolute -left-4 top-1/2 h-8 w-1 -translate-y-1/2 rounded-r-full ${t.priority >= 3 ? 'bg-brand-700' : 'bg-accent'}`} aria-hidden />}
      {t.kind === 'event' ? <span className="grid h-6 w-6 shrink-0 place-items-center" aria-hidden><span className="h-2 w-2 rounded-full bg-brand" /></span>
        : <Check on={t.done} onClick={() => onToggle(t)} label={`${t.done ? 'Not done' : 'Done'}: ${t.title}`} />}
      <button className="flex min-w-0 flex-1 items-center gap-2 text-left active:opacity-60" onClick={() => nav(`/ride/ilista/tasks/${t.id}`)}>
        <span className="min-w-0 flex-1">
          <span className={`block truncate t-body ${t.done ? 'text-ink-3 line-through' : 'text-ink'}`}>{t.title}</span>
          <span className="block truncate t-caption text-ink-3">
            {t.overdue && <span className="font-semibold text-amber-700">Overdue · </span>}
            {meta}{steps ? ` · ${steps}` : ''}
          </span>
        </span>
        {t.priority >= 2 && !t.done && <span className={`shrink-0 rounded-full px-2 py-0.5 t-caption font-semibold ${t.priority >= 3 ? 'bg-brand-50 text-brand-700' : 'bg-accent-50 text-accent-700'}`}>{PRIORITY[t.priority]}</span>}
        <IconChevronRight size={18} className="shrink-0 text-ink-4" />
      </button>
    </li>
  )
}
