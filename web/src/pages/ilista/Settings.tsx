// iLista settings: how and when reminders reach you, quiet hours, the morning summary, categories, the assistant.
import { useEffect, useState } from 'react'
import { ListSkeleton } from '../../components/Skeleton'
import { Banner, PushPrompt, Switch } from '../../components/ui'
import { IconX } from '../../components/icons'
import { usePush } from '../../lib/push'
import type { Prefs } from '../../lib/ilista'
import { LargeTitle, Picker } from '../../components/screen'
import { il, Panel, useIl } from './ILista'

const NAG = [[0, 'Never'], [1, 'Every hour'], [3, 'Every 3 hours'], [6, 'Every 6 hours'], [24, 'Once a day']] as const

export default function Settings() {
  const { toast } = useIl()
  const push = usePush('passenger')
  const [p, setP] = useState<Prefs | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [cat, setCat] = useState('')
  useEffect(() => { il<{ prefs: Prefs }>('/prefs').then((r) => setP(r.prefs)).catch((e) => setErr(e.message)) }, [])

  // Change at once on screen, then save; put it back if the server refuses.
  const save = async (patch: Partial<Prefs>) => {
    if (!p) return
    const before = p
    setP({ ...p, ...patch })
    try { setP((await il<{ prefs: Prefs }>('/prefs', { method: 'PUT', body: patch })).prefs) } catch (e: any) { setP(before); toast(e.message) }
  }
  if (err) return <div className="px-4 pt-4"><Banner tone="error">{err}</Banner></div>
  if (!p) return <div className="px-4 pt-4"><ListSkeleton rows={6} /></div>
  const quiet = !!(p.quiet_from && p.quiet_to)

  return (
    <div className="pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <LargeTitle title="Settings" sub="How and when iLista reminds you" />
      <div className="mx-4 mt-2"><PushPrompt push={push} what="iLista reminders, even when the app is closed" /></div>
      <Panel title="Reminders">
        <Row label="Send to this phone" sub="Reminders also show in your Inbox"><Switch checked={p.push} onChange={(v) => save({ push: v })} label="Send reminders to this phone" /></Row>
        <Row label="Show details on the lock screen" sub={p.push_details ? 'The task name shows on the lock screen' : 'The lock screen says only "You have a reminder"'}><Switch checked={p.push_details} onChange={(v) => save({ push_details: v })} label="Show details on the lock screen" /></Row>
        <Row label="Nudge again if not done">
          <Picker label="Nudge again if not done" hideLabel className="w-40 shrink-0" value={p.nag_hours} onChange={(v) => save({ nag_hours: v })} options={NAG} />
        </Row>
      </Panel>
      <Panel title="Morning summary">
        <Row label="What is due today, each morning"><Switch checked={p.summary} onChange={(v) => save({ summary: v })} label="Morning summary" /></Row>
        {p.summary && <Row label="Time"><input aria-label="Summary time" type="time" className="field min-h-[44px] w-auto py-0" value={p.summary_at} onChange={(e) => e.target.value && save({ summary_at: e.target.value })} /></Row>}
      </Panel>
      <Panel title="Quiet hours">
        <Row label="Hold reminders overnight" sub="They come when quiet hours end. Urgent tasks still come through.">
          <Switch checked={quiet} onChange={(v) => save(v ? { quiet_from: '22:00', quiet_to: '06:00' } : { quiet_from: null, quiet_to: null })} label="Quiet hours" />
        </Row>
        {quiet && (
          <div className="grid grid-cols-2 gap-2 pb-2">
            <div><label htmlFor="q-from" className="label">From</label><input id="q-from" type="time" className="field" value={p.quiet_from!} onChange={(e) => e.target.value && save({ quiet_from: e.target.value })} /></div>
            <div><label htmlFor="q-to" className="label">Until</label><input id="q-to" type="time" className="field" value={p.quiet_to!} onChange={(e) => e.target.value && save({ quiet_to: e.target.value })} /></div>
          </div>
        )}
      </Panel>
      <Panel title="Categories">
        <p className="t-caption text-ink-3">Switch one off to stop its reminders.</p>
        <ul className="mt-2 divide-y divide-line">
          {p.all_categories.map((c) => (
            <li key={c} className="flex min-h-[56px] items-center gap-4">
              <span className="min-w-0 flex-1 t-body text-ink">{c}</span>
              {p.categories.includes(c) && <button className="tap-44 relative grid h-8 w-8 place-items-center rounded-full text-ink-3 hover:bg-paper" onClick={() => save({ categories: p.categories.filter((x) => x !== c) })} aria-label={`Remove category ${c}`}><IconX size={16} /></button>}
              <Switch checked={!p.muted.includes(c)} onChange={(on) => save({ muted: on ? p.muted.filter((x) => x !== c) : [...p.muted, c] })} label={`Reminders for ${c}`} />
            </li>
          ))}
        </ul>
        <div className="mt-2 flex gap-2">
          <label htmlFor="new-cat" className="sr-only">New category</label>
          <input id="new-cat" className="field min-h-[48px]" maxLength={40} placeholder="New category" value={cat} onChange={(e) => setCat(e.target.value)} />
          <button className="btn-ghost min-h-[48px] shrink-0" disabled={!cat.trim() || p.all_categories.includes(cat.trim())} onClick={() => { save({ categories: [...p.categories, cat.trim()] }); setCat('') }}>Add</button>
        </div>
      </Panel>
      <Panel title="Assistant">
        <Row label="Use the iLista assistant" sub={p.ai_available ? 'Suggestions come from LazeePH\u2019s own AI model, not a public service. Nothing is saved until you confirm.' : 'Not available right now.'}>
          <Switch checked={p.ai} disabled={!p.ai_available} onChange={(v) => save({ ai: v })} label="Use the iLista assistant" />
        </Row>
      </Panel>
      <p className="mx-4 mt-4 t-caption text-ink-3">Time zone: {p.tz}. Deleting your LazeePH account deletes all your iLista data.</p>
    </div>
  )
}

function Row({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[56px] items-center justify-between gap-4 py-2">
      <span className="min-w-0"><span className="block t-body text-ink">{label}</span>{sub && <span className="block t-caption text-ink-3">{sub}</span>}</span>
      {children}
    </div>
  )
}
