// A quick note: a title and some text. Pinned notes stay on top.
import { useState } from 'react'
import { Banner, Modal, Spinner, Switch } from '../../components/ui'
import { il } from './ILista'

export type Note = { id: number; title: string | null; body: string | null; pinned: boolean; task_id: number | null; list_id: number | null; updated_at: string }

export default function NoteForm({ note, onClose, onSaved, onDelete }: { note?: Note; onClose: () => void; onSaved: (n: Note) => void; onDelete?: () => void }) {
  const [title, setTitle] = useState(note?.title ?? '')
  const [body, setBody] = useState(note?.body ?? '')
  const [pinned, setPinned] = useState(note?.pinned ?? false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const save = async () => {
    setBusy(true); setErr(null)
    const b = { title: title.trim() || null, body: body.trim() || null, pinned }
    try { onSaved((note ? await il<{ note: Note }>(`/notes/${note.id}`, { method: 'PUT', body: b }) : await il<{ note: Note }>('/notes', { body: b })).note) }
    catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={note ? 'Note' : 'New note'}>
      <div className="space-y-4">
        <label htmlFor="nf-t" className="sr-only">Title</label>
        <input id="nf-t" className="field t-headline" maxLength={120} placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="nf-b" className="sr-only">Note</label>
        <textarea id="nf-b" autoFocus={!note} rows={8} className="field min-h-[200px] py-4 leading-relaxed" maxLength={10000} placeholder="Write here" value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="flex items-center justify-between"><span className="t-body ">Pin to the top</span><Switch checked={pinned} onChange={setPinned} label="Pin to the top" /></div>
        {err && <Banner tone="error">{err}</Banner>}
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-brand" onClick={save} disabled={busy || (!title.trim() && !body.trim())}>{busy ? <Spinner /> : 'Save'}</button>
        </div>
        {note && onDelete && <button className="btn-ghost w-full text-sos" onClick={onDelete}>Delete note</button>}
      </div>
    </Modal>
  )
}
