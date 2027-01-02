// Add or change a task, bill or appointment. Dates and times are on the user's clock; the server turns them into
// reminders. Only the title is needed: everything else is optional and has a sensible default.
import { Picker } from '../../components/screen'
import { useEffect, useState } from 'react'
import { Banner, Modal, Spinner, Switch } from '../../components/ui'
import { KIND_LABEL, OFFSETS, PRIORITY, RECUR_LABEL, todayKey, type Kind, type Recur, type Task } from '../../lib/ilista'
import { il } from './ILista'

export default function TaskForm({ kind: kind0 = 'task', task, preset, onClose, onSaved }: {
  kind?: Kind; task?: Task; preset?: Record<string, unknown>; onClose: () => void; onSaved: (t: Task) => void
}) {
  const p = preset as Partial<Task> | undefined
  const [kind, setKind] = useState<Kind>(task?.kind ?? (p?.kind as Kind) ?? kind0)
  const [title, setTitle] = useState(task?.title ?? p?.title ?? '')
  const [date, setDate] = useState(task?.due_date ?? p?.due_date ?? (kind0 === 'task' ? '' : todayKey()))
  const [time, setTime] = useState(task?.due_time ?? p?.due_time ?? '')
  const [priority, setPriority] = useState<number>(task?.priority ?? p?.priority ?? 1)
  const [category, setCategory] = useState(task?.category ?? p?.category ?? (kind0 === 'bill' ? 'Bills' : 'Personal'))
  const [newCat, setNewCat] = useState<string | null>(null)
  const [catPicked, setCatPicked] = useState(!!(task?.category ?? p?.category))   // chosen by hand: switching kind keeps it
  const [remind, setRemind] = useState<number[]>(task?.remind ?? p?.remind ?? (kind0 === 'bill' ? [1440, 0] : [0]))
  const [recur, setRecur] = useState<Recur | ''>(task?.recur ?? (p?.recur as Recur) ?? '')
  const [until, setUntil] = useState(task?.recur_until ?? '')
  const [nag, setNag] = useState(task?.nag ?? kind0 === 'bill')
  const [amount, setAmount] = useState(task?.amount != null ? String(task.amount) : p?.amount != null ? String(p.amount) : '')
  const [notes, setNotes] = useState(task?.notes ?? '')
  const [cats, setCats] = useState<string[]>(['Personal', 'Work', 'School', 'Family', 'Shopping', 'Health', 'Bills', 'Other'])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { il<{ prefs: { all_categories: string[] } }>('/prefs').then((r) => setCats(r.prefs.all_categories)).catch(() => {}) }, [])

  const save = async () => {
    setBusy(true); setErr(null)
    const body = {
      kind, title: title.trim(), due_date: date || null, due_time: date && time ? time : null, priority,
      category: (newCat ?? '').trim() || category, remind: date ? remind : [], recur: date && recur ? recur : null,
      recur_until: recur && until ? until : null, nag, amount: kind === 'bill' && amount ? Number(amount) : null, notes: notes.trim() || null,
    }
    try {
      const r = task ? await il<{ task: Task }>(`/tasks/${task.id}`, { method: 'PUT', body }) : await il<{ task: Task }>('/tasks', { body })
      onSaved(r.task)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const flip = (m: number) => setRemind((r) => (r.includes(m) ? r.filter((x) => x !== m) : [...r, m].slice(-5)))

  return (
    <Modal open onClose={onClose} title={task ? `Edit ${KIND_LABEL[kind].toLowerCase()}` : `New ${KIND_LABEL[kind].toLowerCase()}`}>
      <div className="space-y-4">
        {!task && (
          <div className="grid grid-cols-3 gap-1 rounded-full bg-ink/[0.06] p-1" role="radiogroup" aria-label="Type">
            {(['task', 'bill', 'event'] as Kind[]).map((k) => (
              <button key={k} role="radio" aria-checked={kind === k} onClick={() => { setKind(k); if (!catPicked) setCategory(k === 'bill' ? 'Bills' : 'Personal') }}
                className={`min-h-[44px] rounded-full t-body font-semibold transition-colors ${kind === k ? 'bg-brand-700 text-white' : 'text-ink-3'}`}>{KIND_LABEL[k]}</button>
            ))}
          </div>
        )}
        <div>
          <label htmlFor="tf-title" className="label">{kind === 'bill' ? 'What bill' : kind === 'event' ? 'What' : 'Task'}</label>
          <input id="tf-title" autoFocus={!task} className="field" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)}
            placeholder={kind === 'bill' ? 'e.g. Electricity (CENECO)' : kind === 'event' ? 'e.g. Dentist' : 'e.g. Submit weekly report'} />
        </div>
        {kind === 'bill' && (
          <div><label htmlFor="tf-amt" className="label">Amount (optional)</label>
            <input id="tf-amt" className="field tnum" inputMode="decimal" placeholder="₱0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} /></div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div><label htmlFor="tf-date" className="label">{kind === 'bill' ? 'Due date' : 'Date'}</label>
            <input id="tf-date" type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><label htmlFor="tf-time" className="label">Time</label>
            <input id="tf-time" type="time" className="field" value={time} disabled={!date} onChange={(e) => setTime(e.target.value)} /></div>
        </div>
        {date && !time && <p className="-mt-2 t-caption text-ink-3">No time: all day. Reminders count from 8:00 AM.</p>}

        {date && (
          <div>
            <p className="label">Remind me</p>
            <div className="flex flex-wrap gap-2">
              {OFFSETS.map((o) => (
                <button key={o.m} type="button" aria-pressed={remind.includes(o.m)} onClick={() => flip(o.m)}
                  className={`h-10 rounded-full border-2 px-4 t-body font-semibold ${remind.includes(o.m) ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-line text-ink-2'}`}>{o.label}</button>
              ))}
            </div>
          </div>
        )}
        {date && (
          <div className="grid grid-cols-2 gap-2">
            <Picker id="tf-recur" label="Repeat" value={recur} onChange={setRecur} options={[['', 'Does not repeat'], ...(Object.keys(RECUR_LABEL) as Recur[]).map((r) => [r, RECUR_LABEL[r]] as const)]} />
            {recur && <div><label htmlFor="tf-until" className="label">Until (optional)</label><input id="tf-until" type="date" className="field" min={date} value={until} onChange={(e) => setUntil(e.target.value)} /></div>}
          </div>
        )}
        {date && kind !== 'event' && (
          <div className="flex items-center justify-between gap-4">
            <span><span className="block t-body ">Remind again if not done</span><span className="block t-caption text-ink-3">A few nudges after it is due</span></span>
            <Switch checked={nag} onChange={setNag} label="Remind again if not done" />
          </div>
        )}

        <div>
          <p className="label">Priority</p>
          <div className="grid grid-cols-4 gap-1 rounded-full bg-ink/[0.06] p-1" role="radiogroup" aria-label="Priority">
            {PRIORITY.map((l, i) => (
              <button key={l} role="radio" aria-checked={priority === i} onClick={() => setPriority(i)}
                className={`min-h-[44px] rounded-full t-body font-semibold transition-colors ${priority === i ? 'bg-brand-700 text-white' : 'text-ink-3'}`}>{l}</button>
            ))}
          </div>
        </div>
        <div>
          {newCat === null ? (
            <Picker id="tf-cat" label="Category" value={category} onChange={(v) => { if (v === '+') setNewCat(''); else { setCategory(v); setCatPicked(true) } }} options={[...cats.map((c) => [c, c] as const), ['+', 'New category…']]} />
          ) : <><label htmlFor="tf-cat" className="label">Category</label><div className="flex gap-2"><input id="tf-cat" autoFocus className="field min-w-0 flex-1" maxLength={40} placeholder="Name the category" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
            <button type="button" onClick={() => setNewCat(null)} className="min-h-[48px] shrink-0 rounded-full px-4 t-body font-semibold text-brand-700 ring-1 ring-inset ring-line active:scale-[.98]">Pick from list</button></div></>}
        </div>
        <div><label htmlFor="tf-notes" className="label">Notes (optional)</label>
          <textarea id="tf-notes" rows={2} className="field py-4" maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>

        {err && <Banner tone="error">{err}</Banner>}
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-brand" onClick={save} disabled={busy || !title.trim()}>{busy ? <Spinner /> : 'Save'}</button>
        </div>
      </div>
    </Modal>
  )
}
