// Write down an expense or income. By hand only: no bank links, no payments.
import { Picker } from '../../components/screen'
import { useState } from 'react'
import { Banner, Modal, Spinner } from '../../components/ui'
import { todayKey } from '../../lib/ilista'
import { il } from './ILista'

export type Entry = { id: number; type: 'expense' | 'income'; amount: number; on: string; category: string; method: string; note: string | null }
export const MONEY_CATEGORIES = ['Food', 'Groceries', 'Transport', 'Bills', 'Load', 'Rent', 'School', 'Health', 'Family', 'Shopping', 'Fun', 'Savings', 'Salary', 'Business', 'Other']
export const METHODS: Record<string, string> = { cash: 'Cash', gcash: 'GCash', maya: 'Maya', card: 'Card', bank: 'Bank', other: 'Other' }

export default function MoneyForm({ entry, preset, onClose, onSaved, onDelete }: { entry?: Entry; preset?: Record<string, unknown>; onClose: () => void; onSaved: (e: Entry) => void; onDelete?: () => void }) {
  const [type, setType] = useState<'expense' | 'income'>(entry?.type ?? (preset?.type === 'income' ? 'income' : 'expense'))
  const [amount, setAmount] = useState(entry ? String(entry.amount) : '')
  const [on, setOn] = useState(entry?.on ?? todayKey())
  const [category, setCategory] = useState(entry?.category ?? 'Food')
  const [method, setMethod] = useState(entry?.method ?? 'cash')
  const [note, setNote] = useState(entry?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const save = async () => {
    setBusy(true); setErr(null)
    const body = { type, amount: Number(amount), on, category, method, note: note.trim() || null }
    try { onSaved((entry ? await il<{ entry: Entry }>(`/money/${entry.id}`, { method: 'PUT', body }) : await il<{ entry: Entry }>('/money', { body })).entry) }
    catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={entry ? 'Edit entry' : type === 'expense' ? 'Add an expense' : 'Add income'}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-full bg-ink/[0.06] p-1" role="radiogroup" aria-label="Type">
          {(['expense', 'income'] as const).map((k) => (
            <button key={k} role="radio" aria-checked={type === k} onClick={() => setType(k)} className={`min-h-[44px] rounded-full t-body font-semibold transition-colors ${type === k ? 'bg-brand-700 text-white' : 'text-ink-3'}`}>{k === 'expense' ? 'Expense' : 'Income'}</button>
          ))}
        </div>
        <div><label htmlFor="mf-amt" className="label">Amount</label>
          <input id="mf-amt" autoFocus={!entry} className="field text-2xl font-semibold tnum" inputMode="decimal" placeholder="₱0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} /></div>
        <div className="grid grid-cols-2 gap-2">
          <Picker id="mf-cat" label="Category" value={category} onChange={setCategory} options={MONEY_CATEGORIES.map((c) => [c, c] as const)} />
          <div><label htmlFor="mf-on" className="label">Date</label><input id="mf-on" type="date" className="field" value={on} max={todayKey()} onChange={(e) => setOn(e.target.value)} /></div>
        </div>
        <div><p className="label">Paid with</p>
          <div className="flex flex-wrap gap-2">{Object.entries(METHODS).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={method === k} onClick={() => setMethod(k)} className={`h-10 rounded-full border-2 px-4 t-body font-semibold ${method === k ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-line text-ink-2'}`}>{l}</button>
          ))}</div></div>
        <div><label htmlFor="mf-note" className="label">Note (optional)</label><input id="mf-note" className="field" maxLength={160} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {err && <Banner tone="error">{err}</Banner>}
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-brand" onClick={save} disabled={busy || !(Number(amount) > 0) || !on}>{busy ? <Spinner /> : 'Save'}</button>
        </div>
        {entry && onDelete && <button className="btn-ghost w-full text-sos" onClick={onDelete} disabled={busy}>Delete this entry</button>}
      </div>
    </Modal>
  )
}
