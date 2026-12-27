// The Pabakal shopping list, shared by the customer's order screen and the rider's job screen.
// Either of them can change it while the rider is buying, one at a time:
//   Edit → takes a 2-minute lock (the other side sees "… is editing") → Save or Cancel releases it.
// The save carries the version it started from, so a change can never overwrite one made in between.
//
// More than one store: each store has its own list. "Add another store" searches a place; lines can be moved
// between stores (cut from one box, paste in the other: the chat note says "moved to …").
// A store the rider adds costs the customer nothing until they OK it here.
import { useEffect, useState } from 'react'
import { api, type Scope } from '../lib/api'
import type { ExtraStore, FoodOrder } from '../lib/food'
import { useNow } from '../lib/hooks'
import { IconCheck, IconFile, IconPlus, IconSearch, IconStore, IconX } from './icons'
import { ResultList, usePlaceSearch, type Found } from './PlaceSearch'
import { Modal, Spinner } from './ui'

type EditStore = { key?: string; name: string; address: string | null; lat: number; lng: number; items: string; status?: 'ok' | 'pending' }
type Editing = { text: string; version: number; until: number; stores: EditStore[] }

const peso = (n: number) => `₱${Math.round(n).toLocaleString()}`

export default function ShoppingList({ order, path, scope, dark = false, onChanged, label = 'Shopping list' }: {
  order: FoodOrder; path: string; scope: Scope; dark?: boolean; onChanged: (o: FoodOrder) => void; label?: string
}) {
  const st = order.list
  const [edit, setEdit] = useState<Editing | null>(null)
  const [note, setNote] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const now = useNow(1000)
  const left = edit ? Math.max(0, Math.ceil((edit.until - now) / 1000)) : 0
  const isCustomer = scope === 'passenger'
  const other = isCustomer ? 'Your rider' : 'The customer'
  const stores = order.extra_stores ?? []
  const fee = st?.store_fee ?? 0

  // Leaving the screen with the editor open gives the lock back.
  useEffect(() => () => { if (edit) api(`${path}/list/lock`, { scope, method: 'DELETE' }).catch(() => {}) }, [!!edit]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = async () => {
    setErr(null); setBusy(true)
    try {
      const r = await api<{ order: FoodOrder; lock_minutes: number }>(`${path}/list/lock`, { scope, method: 'POST' })
      onChanged(r.order)
      setEdit({ text: r.order.request_text ?? '', version: r.order.list!.version, until: Date.now() + r.lock_minutes * 60000,
        stores: (r.order.extra_stores ?? []).map((x) => ({ ...x, items: x.items ?? '' })) })
      setNote(''); setAdding(false)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const cancel = () => { setEdit(null); api(`${path}/list/lock`, { scope, method: 'DELETE' }).catch(() => {}) }
  const save = async () => {
    if (!edit) return
    setErr(null); setBusy(true)
    try {
      const r = await api<{ order: FoodOrder }>(`${path}/list`, { scope, method: 'PUT', body: {
        request_text: edit.text, version: edit.version, note: note.trim() || undefined,
        stores: edit.stores.map((x) => (x.key ? { key: x.key, items: x.items } : { name: x.name, address: x.address ?? undefined, lat: x.lat, lng: x.lng, items: x.items })),
      } })
      setEdit(null); onChanged(r.order)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const answer = async (x: ExtraStore, accept: boolean) => {
    setErr(null); setBusy(true)
    try { onChanged((await api<{ order: FoodOrder }>(`${path}/stores/${x.key}`, { scope, method: 'POST', body: { accept } })).order) }
    catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  const addStore = (p: Found) => {
    if (!edit) return
    setEdit({ ...edit, stores: [...edit.stores, { name: p.name, address: p.address, lat: p.lat, lng: p.lng, items: '' }] })
    setAdding(false)
  }
  // Removing a store keeps its items: they go back on the first store's list.
  const removeStore = (i: number) => {
    if (!edit) return
    const x = edit.stores[i]
    setEdit({ ...edit, text: [edit.text.trim(), x.items.trim()].filter(Boolean).join('\n'), stores: edit.stores.filter((_, j) => j !== i) })
  }
  const setItems = (i: number, items: string) => edit && setEdit({ ...edit, stores: edit.stores.map((x, j) => (j === i ? { ...x, items } : x)) })

  const someoneElse = st?.locked_by && st.locked_by !== 'you'
  const multi = stores.length > 0
  const t = dark
    ? { box: 'rounded-xl bg-night-2 p-3.5', head: 'text-[11px] font-semibold uppercase tracking-wider text-night-mute', text: 'text-night-text', sub: 'text-night-text font-semibold', btn: 'border border-night-line text-night-text hover:bg-night-3', note: 'text-night-mute', warn: 'text-amber-300', err: 'text-red-300', pend: 'border-amber-400/40 bg-amber-400/10' }
    : { box: '', head: 'text-xs font-semibold uppercase tracking-wider text-ink-3', text: 'text-ink', sub: 'text-ink font-semibold', btn: 'border border-line-2 text-ink hover:bg-paper', note: 'text-ink-3', warn: 'text-amber-700', err: 'text-sos', pend: 'border-amber-300 bg-amber-50' }
  const totalStores = 1 + (edit?.stores.length ?? 0)
  const canAdd = !!edit && totalStores < (st?.max_stores ?? 1)
  const nothing = !!edit && edit.text.trim().length < 3 && !edit.stores.some((x) => x.items.trim().length >= 3)

  return (
    <div className={t.box}>
      <div className="flex items-center justify-between gap-2">
        <p className={t.head}>{label}{st && st.version > 1 && <span className="ml-1.5 normal-case tracking-normal">· updated</span>}</p>
        {st?.editable && (
          <button className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ${t.btn} disabled:opacity-45`} onClick={open} disabled={busy || !!someoneElse}>
            {busy && !edit ? <Spinner className="h-3.5 w-3.5" /> : <IconFile size={15} />}Edit list
          </button>
        )}
      </div>

      {multi && <p className={`mt-2 text-sm ${t.sub}`}>{order.merchant.name}</p>}
      <p className={`${multi ? 'mt-0.5' : 'mt-1.5'} whitespace-pre-wrap break-words text-[15px] leading-relaxed ${t.text}`}>{order.request_text || <span className={t.note}>Nothing here</span>}</p>
      {stores.map((x) => (
        <div key={x.key} className={`mt-3 ${x.status === 'pending' ? `rounded-xl border p-3 ${t.pend}` : ''}`}>
          <p className={`text-sm ${t.sub}`}>{x.name}</p>
          <p className={`mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed ${t.text}`}>{x.items || <span className={t.note}>No items yet</span>}</p>
          {x.status === 'pending' && (isCustomer ? (
            <div className="mt-2">
              <p className={`text-sm ${t.warn}`}>Your rider added this store. It adds {peso(fee)} to the delivery fee.</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button className="btn-quiet min-h-[40px]" disabled={busy} onClick={() => answer(x, false)}><IconX size={16} />No, one store</button>
                <button className="btn-brand min-h-[40px]" disabled={busy} onClick={() => answer(x, true)}><IconCheck size={16} />OK, +{peso(fee)}</button>
              </div>
            </div>
          ) : <p className={`mt-1 text-sm ${t.warn}`}>Waiting for the customer to OK +{peso(fee)}. Until then, no extra fee.</p>)}
        </div>
      ))}
      {someoneElse && <p className={`mt-2 flex items-center gap-1.5 text-sm font-medium ${t.warn}`}><Spinner className="h-3.5 w-3.5" />{other} is editing the list…</p>}
      {err && !edit && <p role="alert" className={`mt-2 text-sm ${t.err}`}>{err}</p>}

      <Modal open={!!edit} onClose={cancel} title="Edit the shopping list">
        {edit && (
          <div className="space-y-3">
            <p className="text-sm text-ink-3">One item per line. {other} can't edit while you do, and gets your changes in the chat.{edit.stores.length > 0 && ' To move an item, cut it from one store and paste it under the other.'}</p>
            <StoreBox title={order.merchant.name} id="list-main" value={edit.text} onChange={(v) => setEdit({ ...edit, text: v })} autoFocus multi={edit.stores.length > 0} />
            {edit.stores.map((x, i) => (
              <StoreBox key={x.key ?? `new${i}`} id={`list-s${i}`} title={x.name} value={x.items} onChange={(v) => setItems(i, v)} multi
                badge={!x.key ? (isCustomer ? `New · +${peso(fee)}` : `New · needs the customer's OK`) : x.status === 'pending' ? 'Waiting for OK' : undefined}
                onRemove={() => removeStore(i)} />
            ))}

            {canAdd && !adding && (
              <button className="flex w-full items-center gap-2 rounded-xl border border-dashed border-line-2 px-3.5 py-3 text-left text-sm font-semibold text-ink hover:bg-paper" onClick={() => setAdding(true)}>
                <IconPlus size={18} />Add another store<span className="ml-auto font-normal text-ink-3">+{peso(fee)}{isCustomer ? '' : ' if the customer OKs'}</span>
              </button>
            )}
            {adding && <AddStore onPick={addStore} onCancel={() => setAdding(false)} />}

            <label htmlFor="list-note" className="sr-only">Note</label>
            <input id="list-note" className="field" maxLength={200} placeholder={isCustomer ? 'Note, e.g. "If no Coke, any soda"' : 'Note, e.g. "Yum burger is out, got cheeseburger"'} value={note} onChange={(e) => setNote(e.target.value)} />
            <p className={`text-xs tnum ${left <= 30 ? 'font-semibold text-amber-700' : 'text-ink-3'}`}>
              {left > 0 ? `Save within ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}. After that ${other.toLowerCase()} may edit it instead.` : 'Your editing time ran out. Cancel and open it again.'}
            </p>
            {err && <p role="alert" className="text-sm text-sos">{err}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-quiet" onClick={cancel} disabled={busy}>Cancel</button>
              <button className="btn-brand" onClick={save} disabled={busy || nothing}>{busy ? <Spinner /> : 'Save changes'}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function StoreBox({ id, title, value, onChange, multi, badge, onRemove, autoFocus }: {
  id: string; title: string; value: string; onChange: (v: string) => void; multi: boolean; badge?: string; onRemove?: () => void; autoFocus?: boolean
}) {
  return (
    <div>
      {multi && (
        <div className="mb-1.5 flex items-center gap-2">
          <IconStore size={16} className="text-ink-3" />
          <label htmlFor={id} className="min-w-0 truncate text-sm font-semibold">{title}</label>
          {badge && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{badge}</span>}
          {onRemove && <button className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-paper" onClick={onRemove} aria-label={`Remove ${title}`}><IconX size={16} /></button>}
        </div>
      )}
      {!multi && <label htmlFor={id} className="sr-only">Shopping list</label>}
      <textarea id={id} autoFocus={autoFocus} rows={multi ? 3 : 6} maxLength={1000} className={`field py-3 leading-relaxed ${multi ? 'min-h-[90px]' : 'min-h-[150px]'}`}
        placeholder={multi ? 'What to buy here, one per line' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

function AddStore({ onPick, onCancel }: { onPick: (p: Found) => void; onCancel: () => void }) {
  const [q, setQ] = useState('')
  const { res, loading, msg } = usePlaceSearch(q, 'No store found by that name. Try another name.')
  return (
    <div className="space-y-2 rounded-xl border border-line p-3">
      <div className="flex items-center gap-2">
        <label htmlFor="add-store-q" className="sr-only">Search a store</label>
        <div className="relative flex-1">
          <IconSearch size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input id="add-store-q" autoFocus className="field pl-10" placeholder="Search the store, e.g. McDonald's" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="shrink-0 px-2 text-sm font-semibold text-ink-3 hover:text-ink" onClick={onCancel}>Cancel</button>
      </div>
      {loading && <div className="py-2 text-center"><Spinner className="h-4 w-4 text-ink-3" /></div>}
      {!loading && msg && <p className="text-sm text-ink-3">{msg}</p>}
      {res.length > 0 && <ResultList compact res={res} onPick={onPick} />}
    </div>
  )
}
