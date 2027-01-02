// Notes: search, pin, edit. Newest and pinned first.
import { useEffect, useState } from 'react'
import { ListSkeleton } from '../../components/Skeleton'
import { Banner, Modal } from '../../components/ui'
import { IconNote } from '../../components/icons'
import { Card, SearchField } from '../../components/screen'
import { ago } from '../../lib/format'
import { Empty, il, useIl } from './ILista'
import NoteForm, { type Note } from './NoteForm'

export default function Notes() {
  const { add, toast, stamp } = useIl()
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Note[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<Note | null>(null)
  const [del, setDel] = useState<Note | null>(null)
  const load = () => il<{ notes: Note[] }>(`/notes${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`).then((r) => { setRows(r.notes); setErr(null) }).catch((e) => setErr(e.message))
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t) }, [q, stamp]) // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (n: Note) => {
    setDel(null)
    setRows((r) => r?.filter((x) => x.id !== n.id) ?? null)
    try { await il(`/notes/${n.id}`, { method: 'DELETE' }); toast('Note deleted') } catch (e: any) { toast(e.message); load() }
  }
  return (
    <>
      <div className="px-4 pt-4"><SearchField id="nt-q" value={q} onChange={setQ} placeholder="Search notes" /></div>
      {err && <div className="mx-4 mt-3"><Banner tone="error">{err}</Banner></div>}
      {!rows ? <div className="px-4 pt-4"><ListSkeleton rows={3} /></div>
        : !rows.length ? <Card className="mt-3"><Empty art={q ? undefined : <span className="grid h-16 w-16 place-items-center rounded-[20px] bg-brand-50 text-brand-700"><IconNote size={32} /></span>} title={q ? undefined : 'No notes yet'} text={q ? 'No note has that.' : 'Jot down anything: a recipe, a plate number, what to tell the teacher.'} cta={q ? undefined : 'Write a note'} onClick={() => add('note')} /></Card>
        : (
          <ul className="mt-3 grid grid-cols-2 gap-3 px-4">
            {rows.map((n) => (
              <li key={n.id} className={n.pinned ? 'col-span-2' : ''}>
                <button className="flex h-full min-h-[128px] w-full flex-col rounded-[20px] bg-white p-4 text-left ring-1 ring-inset ring-line active:opacity-70" onClick={() => setOpen(n)}>
                  {n.pinned && <span className="mb-2 self-start rounded-full bg-brand-50 px-2 t-caption font-semibold text-brand-800">Pinned</span>}
                  <span className="line-clamp-2 t-body font-semibold text-ink">{n.title || (n.body ?? '').split('\n')[0]}</span>
                  {n.title && n.body && <span className="line-clamp-3 t-caption text-ink-3">{n.body}</span>}
                  <span className="mt-auto pt-2 t-caption text-ink-4">{ago(n.updated_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      {open && <NoteForm note={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load(); toast('Saved') }} onDelete={() => { setDel(open); setOpen(null) }} />}
      <Modal open={!!del} onClose={() => setDel(null)} title="Delete this note?">
        <p className="t-body text-ink-3">“{del?.title || (del?.body ?? '').slice(0, 60)}”</p>
        <div className="mt-4 grid grid-cols-2 gap-2"><button className="btn-ghost" onClick={() => setDel(null)}>Keep</button><button className="btn-danger" onClick={() => del && remove(del)}>Delete</button></div>
      </Modal>
    </>
  )
}
