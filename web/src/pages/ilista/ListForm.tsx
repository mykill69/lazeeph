// Make or change a list. A shopping list can name the store and a time to buy it ("buy later"): at that time
// iLista reminds you, and Pabakal offers the list so a rider can buy it.
import { useState } from 'react'
import { Banner, Modal, Spinner, Switch } from '../../components/ui'
import { IconStore, IconX } from '../../components/icons'
import { todayKey, type List, type Store } from '../../lib/ilista'
import { StorePicker } from '../passenger/Pabakal'
import { il } from './ILista'

export default function ListForm({ list, preset, onClose, onSaved }: { list?: List; preset?: Record<string, unknown>; onClose: () => void; onSaved: (id: number) => void }) {
  const [name, setName] = useState(list?.name ?? '')
  const [kind, setKind] = useState<'shopping' | 'checklist'>(list?.kind ?? (preset?.kind === 'checklist' ? 'checklist' : 'shopping'))
  const [note, setNote] = useState(list?.note ?? '')
  const [store, setStore] = useState<Store | null>(list?.store ?? null)
  const [later, setLater] = useState(!!list?.buy_at && !list.used_at)
  const [date, setDate] = useState(list?.buy_at?.slice(0, 10) ?? todayKey())
  const [time, setTime] = useState(list?.buy_at?.slice(11, 16) ?? '11:00')
  const [pick, setPick] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const save = async () => {
    setBusy(true); setErr(null)
    const body = { name: name.trim(), kind, note: note.trim() || null, store: kind === 'shopping' ? store : null,
      buy_date: kind === 'shopping' && later ? date : null, buy_time: kind === 'shopping' && later ? time : null }
    try {
      const r = list ? await il<{ list: List }>(`/lists/${list.id}`, { method: 'PUT', body }) : await il<{ list: List }>('/lists', { body })
      onSaved(r.list.id)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={list ? 'Edit list' : 'New list'}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-full bg-ink/[0.06] p-1" role="radiogroup" aria-label="List type">
          {(['shopping', 'checklist'] as const).map((k) => (
            <button key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
              className={`min-h-[44px] rounded-full t-body font-semibold transition-colors ${kind === k ? 'bg-brand-700 text-white' : 'text-ink-3'}`}>{k === 'shopping' ? 'Shopping list' : 'Checklist'}</button>
          ))}
        </div>
        <div><label htmlFor="lf-name" className="label">Name</label>
          <input id="lf-name" autoFocus={!list} className="field" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'shopping' ? 'e.g. Groceries this week' : 'e.g. School requirements'} /></div>
        <div><label htmlFor="lf-note" className="label">Note (optional)</label>
          <input id="lf-note" className="field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></div>

        {kind === 'shopping' && <>
          <div>
            <p className="label">Where to buy (optional)</p>
            {store ? (
              <div className="flex min-h-[56px] items-center gap-4 rounded-2xl border border-line-2 bg-white px-4">
                <IconStore size={18} className="text-ink-3" />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{store.name}</span>{store.address && <span className="block truncate t-caption text-ink-3">{store.address}</span>}</span>
                <button className="tap-44 relative grid h-8 w-8 place-items-center rounded-full text-ink-3 hover:bg-paper" onClick={() => setStore(null)} aria-label="Remove store"><IconX size={16} /></button>
              </div>
            ) : <button className="btn-ghost w-full" onClick={() => setPick(true)}><IconStore size={18} />Choose a store</button>}
          </div>
          <div className="flex items-center justify-between gap-4">
            <span><span className="block t-body ">Buy later with Pabakal</span><span className="block t-caption text-ink-3">We remind you, then Pabakal offers this list</span></span>
            <Switch checked={later} onChange={setLater} label="Buy later with Pabakal" />
          </div>
          {later && (
            <div className="grid grid-cols-2 gap-2">
              <div><label htmlFor="lf-date" className="label">Date</label><input id="lf-date" type="date" className="field" min={todayKey()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
              <div><label htmlFor="lf-time" className="label">Time</label><input id="lf-time" type="time" className="field" value={time} onChange={(e) => setTime(e.target.value)} /></div>
            </div>
          )}
        </>}

        {err && <Banner tone="error">{err}</Banner>}
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-brand" onClick={save} disabled={busy || !name.trim() || (later && (!date || !time))}>{busy ? <Spinner /> : 'Save'}</button>
        </div>
      </div>
      {pick && <StorePicker near={null} title="Where will you buy these?" cta="Use this store" onClose={() => setPick(false)} onPick={(p) => { setStore(p); setPick(false) }} />}
    </Modal>
  )
}
