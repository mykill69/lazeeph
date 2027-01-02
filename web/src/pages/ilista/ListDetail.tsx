// One list: add items fast, tick them off with one tap, see the estimated total, and hand it to Pabakal.
import { lazy, Suspense, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { DetailSkeleton } from '../../components/Skeleton'
import { Banner, Modal, Spinner } from '../../components/ui'
import { IconArchive, IconCart, IconCheck, IconChevronRight, IconCopy, IconPencil, IconPlus, IconStore, IconTrash } from '../../components/icons'
import { Card, IconTile, LargeTitle, Ring, Row, Rows, Section } from '../../components/screen'
import { itemLine, money, whenLabel, type Item, type List } from '../../lib/ilista'
import { il, useIl } from './ILista'
import { Check } from './parts'

const ListForm = lazy(() => import('./ListForm'))

export default function ListDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { toast, bump } = useIl()
  const [l, setL] = useState<List | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [item, setItem] = useState<Item | null>(null)
  const [editing, setEditing] = useState(false)
  const [ask, setAsk] = useState<null | 'clear' | 'delete'>(null)
  const [busy, setBusy] = useState(false)
  const path = `/lists/${id}`
  const load = () => il<{ list: List }>(path).then((r) => setL(r.list)).catch((e) => setErr(e.status === 404 ? 'This list was deleted.' : e.message))
  useEffect(() => { load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div className="px-4 pt-4"><Banner tone="error">{err}</Banner><button className="btn-ghost mt-4 w-full" onClick={() => nav('/ride/ilista/lists')}>Back to lists</button></div>
  if (!l) return <div className="px-4 pt-4"><DetailSkeleton /></div>
  const items = l.items ?? []
  const open = items.filter((i) => !i.done)
  const bought = items.filter((i) => i.done)
  const shop = l.kind === 'shopping'

  // "2 kg rice 55" → qty 2, unit kg, name rice, price 55. Anything else is just the name.
  const quickAdd = async () => {
    const raw = name.trim()
    if (!raw) return
    const m = raw.match(/^(\d+(?:\.\d+)?)\s*(kg|g|pcs|pc|pack|packs|L|ml|dozen|box|can|bottle|sack|tray)?\s+(.+?)(?:\s+(?:₱|P)?(\d+(?:\.\d+)?))?$/i)
    const row = m ? { name: m[3], qty: Number(m[1]), unit: m[2] ?? null, price: m[4] ? Number(m[4]) : null } : { name: raw }
    setName('')
    const temp: Item = { id: -Date.now(), name: row.name, qty: (row as any).qty ?? null, unit: (row as any).unit ?? null, price: (row as any).price ?? null, note: null, done: false, position: 9999 }
    setL({ ...l, items: [...items, temp], total: l.total + 1 })
    try { setL((await il<{ list: List }>(`${path}/items`, { body: row })).list); bump() } catch (e: any) { toast(e.message); setName(raw); load() }
  }
  const flip = async (i: Item) => {
    setL({ ...l, items: items.map((x) => (x.id === i.id ? { ...x, done: !i.done } : x)), done: l.done + (i.done ? -1 : 1) })
    try { setL((await il<{ list: List }>(`${path}/items/${i.id}`, { method: 'PUT', body: { done: !i.done } })).list) } catch (e: any) { toast(e.message); load() }
  }
  const act = async (what: 'duplicate' | 'clear' | 'archive' | 'delete') => {
    setBusy(true)
    try {
      if (what === 'duplicate') { const r = await il<{ list: List }>(`${path}/duplicate`, { method: 'POST' }); bump(); toast('Copied'); nav(`/ride/ilista/lists/${r.list.id}`) }
      if (what === 'clear') { const r = await il<{ list: List; removed: number }>(`${path}/clear-done`, { method: 'POST' }); setL(r.list); toast(`Removed ${r.removed}`) }
      if (what === 'archive') { const r = await il<{ list: List }>(path, { method: 'PUT', body: { archived: !l.archived } }); setL(r.list); bump(); toast(r.list.archived ? 'Archived' : 'Back in your lists') }
      if (what === 'delete') { await il(path, { method: 'DELETE' }); bump(); toast('List deleted'); nav('/ride/ilista/lists', { replace: true }) }
      setAsk(null)
    } catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }

  const pabakal = shop && open.length > 0 && !l.archived

  return (
    <>
      <LargeTitle eyebrow={`${shop ? 'Shopping list' : 'Checklist'}${l.archived ? ' · Archived' : ''}`} title={l.name} sub={l.note || undefined} />

      {/* Progress, money and where it is bought: the facts at a glance. */}
      <Card className="mt-3">
        <div className="flex items-center gap-4 p-4">
          <Ring value={l.total ? l.done / l.total : 0} size={60} stroke={6}>
            <span className="text-brand-700">{shop ? <IconCart size={22} /> : <IconCheck size={22} />}</span>
          </Ring>
          <div className="min-w-0 flex-1">
            <p className="t-headline tnum text-ink">{l.done} of {l.total} {shop ? 'bought' : 'done'}</p>
            <p className="t-caption tnum text-ink-3">{l.total - l.done} left{shop && l.estimate ? ` · ~${money(l.estimate)} to go` : ''}</p>
          </div>
        </div>
        {shop && (l.store || l.buy_at) && (
          <div className="border-t border-line"><Rows>
            <Row icon={<IconTile tone="brand"><IconStore size={20} /></IconTile>} title={<span className="font-semibold">{l.store?.name ?? 'Any store'}</span>}
              sub={l.used_at ? 'Sent to Pabakal' : l.buy_at ? `Buy ${whenLabel(l.buy_at.slice(0, 10), l.buy_at.slice(11, 16)).toLowerCase()}` : 'No time set'} />
          </Rows></div>
        )}
      </Card>

      <Section title="Items">
        <Card>
          <div className="flex items-center gap-2 p-2 pl-4">
            <label htmlFor="ld-add" className="sr-only">Add an item</label>
            <input id="ld-add" className="h-11 min-w-0 flex-1 bg-transparent t-body text-ink placeholder:text-ink-3 focus:outline-none" maxLength={160}
              placeholder={shop ? 'Add item, e.g. 2 kg rice 55' : 'Add an item'} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && quickAdd()} enterKeyHint="done" />
            <button className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors ${name.trim() ? 'bg-brand text-white' : 'bg-ink/[0.06] text-ink-4'}`}
              disabled={!name.trim()} onClick={quickAdd} aria-label="Add item"><IconPlus size={22} /></button>
          </div>
          {open.length > 0 && <div className="border-t border-line"><ul className="divide-y divide-line [&>li]:ml-4 [&>li]:pr-4">{open.map((i) => <ItemRow key={i.id} i={i} shop={shop} onFlip={flip} onOpen={setItem} />)}</ul></div>}
          {!items.length && <p className="border-t border-line p-4 t-body text-ink-3">No items yet. Type one above and press Enter.</p>}
        </Card>
      </Section>

      {bought.length > 0 && (
        <Section title={`${shop ? 'Bought' : 'Done'} · ${bought.length}`} action={`Clear ${shop ? 'bought' : 'done'}`} onAction={() => setAsk('clear')}>
          <Card><ul className="divide-y divide-line [&>li]:ml-4 [&>li]:pr-4">{bought.map((i) => <ItemRow key={i.id} i={i} shop={shop} onFlip={flip} onOpen={setItem} />)}</ul></Card>
        </Section>
      )}

      <Section title="Manage">
        <Card>
          <Rows>
            <Row icon={<IconTile><IconPencil size={20} /></IconTile>} title="Edit list" sub={shop ? 'Name, store and when to buy' : 'Name and note'} onClick={() => setEditing(true)} />
            <Row icon={<IconTile><IconCopy size={20} /></IconTile>} title="Duplicate" sub="A fresh copy with nothing ticked" onClick={() => !busy && act('duplicate')} />
            <Row icon={<IconTile><IconArchive size={20} /></IconTile>} title={l.archived ? 'Unarchive' : 'Archive'} sub={l.archived ? 'Back to your lists' : 'Hide it, keep it for later'} onClick={() => !busy && act('archive')} />
            <Row icon={<IconTile><IconTrash size={20} className="text-sos" /></IconTile>} title="Delete list" danger onClick={() => setAsk('delete')} chevron={false} />
          </Rows>
        </Card>
      </Section>

      {/* The one primary action: send the list to Pabakal. Pinned in a glass bar so it is always in reach. */}
      {pabakal && <>
        <div className="h-24" aria-hidden />
        <div className="hide-on-kb liquid fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
          <button className="btn-brand w-full" onClick={() => nav(`/ride/food/pabakal?list=${l.id}`)}><IconStore size={20} />Send to Pabakal · {open.length} item{open.length === 1 ? '' : 's'}</button>
        </div>
      </>}

      <Modal open={!!ask} onClose={() => setAsk(null)} title={ask === 'delete' ? 'Delete this list?' : `Remove ${bought.length} ${shop ? 'bought' : 'done'} item${bought.length === 1 ? '' : 's'}?`}>
        <p className="t-body text-ink-3">{ask === 'delete' ? `“${l.name}” and its ${l.total} items will be removed.` : 'They will be taken off the list.'}</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={() => setAsk(null)}>Cancel</button>
          <button className={ask === 'delete' ? 'btn-danger' : 'btn-brand'} disabled={busy} onClick={() => act(ask!)}>{busy ? <Spinner /> : ask === 'delete' ? 'Delete' : 'Remove'}</button>
        </div>
      </Modal>
      {item && <ItemSheet item={item} shop={shop} path={path} ids={items.map((x) => x.id)} onClose={() => setItem(null)} onSaved={(x) => { setL(x); setItem(null) }} />}
      <Suspense fallback={null}>{editing && <ListForm list={l} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); bump(); toast('Saved') }} />}</Suspense>
    </>
  )
}

function ItemRow({ i, shop, onFlip, onOpen }: { i: Item; shop: boolean; onFlip: (i: Item) => void; onOpen: (i: Item) => void }) {
  const line = [i.qty != null ? `${+i.qty}${i.unit ? ` ${i.unit}` : ''}` : i.unit, i.price != null && shop ? `${money(i.price)}${i.qty && i.qty !== 1 ? ' each' : ''}` : null, i.note].filter(Boolean).join(' · ')
  return (
    <li className="flex min-h-[56px] items-center gap-4 py-2">
      <Check on={i.done} onClick={() => i.id > 0 && onFlip(i)} label={`${i.done ? 'Not bought' : 'Bought'}: ${i.name}`} />
      <button className="flex min-w-0 flex-1 items-center gap-2 text-left active:opacity-60" onClick={() => i.id > 0 && onOpen(i)}>
        <span className="min-w-0 flex-1">
          <span className={`block break-words t-body ${i.done ? 'text-ink-3 line-through' : 'text-ink'}`}>{i.name}</span>
          {line && <span className="block t-caption text-ink-3">{line}</span>}
        </span>
        <IconChevronRight size={16} className="shrink-0 text-ink-4" />
      </button>
    </li>
  )
}

function ItemSheet({ item, shop, path, ids, onClose, onSaved }: { item: Item; shop: boolean; path: string; ids: number[]; onClose: () => void; onSaved: (l: List) => void }) {
  const [f, setF] = useState({ name: item.name, qty: item.qty != null ? String(item.qty) : '', unit: item.unit ?? '', price: item.price != null ? String(item.price) : '', note: item.note ?? '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const run = async (fn: () => Promise<{ list: List }>) => { setBusy(true); setErr(null); try { onSaved((await fn()).list) } catch (e: any) { setErr(e.message) } finally { setBusy(false) } }
  const save = () => run(() => il(`${path}/items/${item.id}`, { method: 'PUT', body: { name: f.name.trim(), qty: f.qty ? Number(f.qty) : null, unit: f.unit.trim() || null, price: f.price ? Number(f.price) : null, note: f.note.trim() || null } }))
  const move = (d: -1 | 1) => {
    const at = ids.indexOf(item.id)
    const to = at + d
    if (to < 0 || to >= ids.length) return
    const next = [...ids]; [next[at], next[to]] = [next[to], next[at]]
    run(() => il(`${path}/reorder`, { body: { ids: next } }))
  }
  const num = (v: string) => v.replace(/[^\d.]/g, '')
  return (
    <Modal open onClose={onClose} title="Item">
      <div className="space-y-4">
        <div><label htmlFor="is-name" className="label">Name</label><input id="is-name" className="field" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className={`grid gap-2 ${shop ? 'grid-cols-3' : 'grid-cols-2'}`}>
          <div><label htmlFor="is-qty" className="label">Qty</label><input id="is-qty" className="field tnum" inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: num(e.target.value) })} /></div>
          <div><label htmlFor="is-unit" className="label">Unit</label><input id="is-unit" className="field" maxLength={16} placeholder="kg, pcs" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} /></div>
          {shop && <div><label htmlFor="is-price" className="label">Price each</label><input id="is-price" className="field tnum" inputMode="decimal" placeholder="₱" value={f.price} onChange={(e) => setF({ ...f, price: num(e.target.value) })} /></div>}
        </div>
        <div><label htmlFor="is-note" className="label">Note</label><input id="is-note" className="field" maxLength={160} placeholder="e.g. the red one" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        <p className="t-caption text-ink-3">In Pabakal this reads: {itemLine({ name: f.name || '…', qty: f.qty ? Number(f.qty) : null, unit: f.unit || null, note: f.note || null })}</p>
        {err && <Banner tone="error">{err}</Banner>}
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={() => move(-1)} disabled={busy}>Move up</button>
          <button className="btn-ghost" onClick={() => move(1)} disabled={busy}>Move down</button>
        </div>
        <button className="btn-brand w-full" onClick={save} disabled={busy || !f.name.trim()}>{busy ? <Spinner /> : 'Save'}</button>
        <button className="btn-ghost w-full text-sos" onClick={() => run(() => il(`${path}/items/${item.id}`, { method: 'DELETE' }))} disabled={busy}><IconTrash size={20} />Remove item</button>
      </div>
    </Modal>
  )
}
