import { ConsoleSkeleton } from '../../components/Skeleton'
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { api } from '../../lib/api'

export type Staff = { id: number; name: string; email: string; role: string; city: { id: number; slug: string; name: string } | null; permissions: string[]; on_duty?: boolean; badge_no?: string | null }
export const StaffCtx = createContext<Staff | null>(null)
export const useStaff = () => useContext(StaffCtx)!
export const can = (s: Staff, p: string) => s.permissions.includes(p)

export const aget = <T = any,>(path: string) => api<T>(path, { scope: 'admin' })
/** A save. While any save is in flight, a thin bar runs along the top of the console (see Toasts). */
export const apost = <T = any,>(path: string, body?: any, method = 'POST') => {
  saving(1)
  return api<T>(path, { scope: 'admin', body: body ?? {}, method }).finally(() => saving(-1))
}
let inflight = 0
const busySubs = new Set<() => void>()
function saving(d: number) { inflight = Math.max(0, inflight + d); busySubs.forEach((f) => f()) }

/** Fetch once (and on demand) for admin pages. */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!path) return
    let alive = true
    setError(null)
    aget<T>(path).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message))
    return () => { alive = false }
  }, [path, n])
  return { data, error, reload: () => setN((x) => x + 1), setData }
}

export function PageHead({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0"><h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>{subtitle && <p className="mt-1 max-w-3xl text-sm text-console-mute">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

const tones: Record<string, string> = {
  green: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30', violet: 'bg-blue-500/15 text-blue-300 ring-blue-500/30',
  amber: 'bg-amber-500/15 text-amber-300 ring-amber-500/30', red: 'bg-red-500/15 text-red-300 ring-red-500/30',
  slate: 'bg-slate-500/15 text-slate-300 ring-slate-500/30', sky: 'bg-sky-500/15 text-sky-300 ring-sky-500/30',
}
export function Pill({ tone = 'slate', children }: { tone?: keyof typeof tones | string; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${tones[tone] ?? tones.slate}`}>{children}</span>
}

export const statusTone = (s: string) => ({
  active: 'green', approved: 'green', completed: 'green', resolved: 'green', closed: 'slate', visible: 'green',
  pending: 'amber', needs_documents: 'sky', accepted: 'violet', driver_arriving: 'violet', arrived: 'violet', in_progress: 'violet',
  suspended: 'amber', revoked: 'red', rejected: 'red', cancelled: 'slate', expired: 'slate', hidden: 'slate',
  new: 'red', acknowledged: 'amber', assigned: 'amber', responding: 'violet', open: 'amber', reviewing: 'sky', actioned: 'green', dismissed: 'slate',
}[s] ?? 'slate')

/** A number with its label. Only alerts get colour: red when SOS > 0, a pulsing dot for live counts. */
export function Stat({ label, value, sub, tone, live = false, onClick }: { label: string; value: ReactNode; sub?: string; tone?: string; live?: boolean; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  const alert = tone === 'red' && Number(value) > 0
  return (
    <Tag onClick={onClick} className={`c-panel block p-4 text-left ${onClick ? 'transition-colors hover:border-console-mute/50' : ''} ${alert ? 'border-sos/60' : ''}`}>
      <span className="flex items-center gap-1.5 truncate text-xs text-console-mute">
        {live && <span className="relative flex h-1.5 w-1.5" aria-hidden><span className="sos-ping absolute inset-0 rounded-full bg-emerald-400" /><span className="relative h-1.5 w-1.5 rounded-full bg-emerald-400" /></span>}
        {label}
      </span>
      <span className={`mt-1.5 block text-2xl font-bold leading-none tabular-nums ${alert ? 'text-red-400' : 'text-white'}`}>{value}</span>
      {sub && <span className="mt-1.5 block truncate text-xs text-console-mute">{sub}</span>}
    </Tag>
  )
}

export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px]">
        <thead><tr>{head.map((h) => <th key={h} className="c-th">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
      {empty && <p className="border-t border-console-line px-3 py-10 text-center text-sm text-console-mute">Nothing to show.</p>}
    </div>
  )
}

export function Pager({ page, last, onPage }: { page: number; last: number; onPage: (p: number) => void }) {
  if (last <= 1) return null
  return (
    <div className="flex items-center justify-end gap-2 border-t border-console-line px-3 py-2 text-sm text-console-mute">
      <button className="c-btn-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {last}</span>
      <button className="c-btn-ghost" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  )
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null
  return <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>
}

export function Loading() {
  return <ConsoleSkeleton />
}

/* ---------- Feedback: every save says what happened, at once ---------- */

type Note = { id: number; tone: 'ok' | 'err'; text: string }
let notes: Note[] = []
let seq = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

/** Console-wide toasts (bottom right). ok: 3.5 s; err: 7 s, so there is time to read why. */
export const toast = {
  show(tone: Note['tone'], text: string) {
    const id = ++seq
    notes = [...notes.filter((n) => n.text !== text).slice(-2), { id, tone, text }]
    emit()
    setTimeout(() => toast.drop(id), tone === 'err' ? 7000 : 3500)
    return id
  },
  ok: (text: string) => toast.show('ok', text),
  err: (text: string) => toast.show('err', text),
  drop(id: number) { notes = notes.filter((n) => n.id !== id); emit() },
}

export function Toasts() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => notes)
  const busy = useSyncExternalStore((f) => { busySubs.add(f); return () => { busySubs.delete(f) } }, () => inflight > 0)
  return (
    <>
    {busy && <div className="saving-bar fixed inset-x-0 top-0 z-[80] h-0.5" role="progressbar" aria-label="Saving" />}
    <div className="pointer-events-none fixed bottom-20 right-4 z-[70] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
      {list.map((n) => (
        <div key={n.id} role={n.tone === 'err' ? 'alert' : 'status'}
          className={`toast-in pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm shadow-2xl backdrop-blur ${n.tone === 'ok' ? 'border-emerald-500/40 bg-console-panel/95 text-console-text' : 'border-red-500/50 bg-console-panel/95 text-console-text'}`}>
          <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white ${n.tone === 'ok' ? 'bg-emerald-500' : 'bg-sos'}`} aria-hidden>{n.tone === 'ok' ? '✓' : '!'}</span>
          <span className="min-w-0 flex-1">{n.text}</span>
          <button className="text-console-mute hover:text-console-text" onClick={() => toast.drop(n.id)} aria-label="Dismiss">×</button>
        </div>
      ))}
    </div>
    </>
  )
}

/**
 * Optimistic save: the screen changes and says so at once, the server is asked in the background, and if it refuses
 * the change is put back and the reason shown. `after` runs either way (usually a quiet reload).
 * Use it for one-click actions; forms with fields the server checks keep their own "Saving..." button instead.
 */
export async function act<T>(save: () => Promise<T>, o: { done: string; apply?: () => void | (() => void); after?: () => void }): Promise<T | undefined> {
  const undo = o.apply?.()
  const shown = toast.ok(o.done)
  try { return await save() }
  catch (e: any) { if (typeof undo === 'function') undo(); toast.drop(shown); toast.err(`Not saved. ${e?.message ?? 'Try again.'}`); return undefined }
  finally { o.after?.() }
}

/** Changes a page's loaded data (useLoad's setData) on screen now; returns the undo. */
export function change<D>(setData: (f: (d: D | null) => D | null) => void, f: (d: D) => D) {
  let prev: D | null = null
  setData((d) => { prev = d; return d && f(d) })
  return () => setData(() => prev)
}
const swap = <R extends { id: number }>(list: R[], id: number, p: Partial<R>) => list.map((x) => (x.id === id ? { ...x, ...p } : x))
export { swap }

/**
 * Rows changed on screen before the server answers. `set` returns its own undo; an entry lapses after 20 s,
 * by when the reload has the server's copy (so a later change by someone else is never hidden).
 */
export function usePatch<T>(key: (r: T) => string | number) {
  const [m, setM] = useState<Record<string, { p: Partial<T>; at: number }>>({})
  const view = useCallback((r: T): T => {
    const e = m[String(key(r))]
    return e && Date.now() - e.at < 20000 ? { ...r, ...e.p } : r
  }, [m]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (r: T, p: Partial<T>) => {
    const k = String(key(r))
    setM((x) => ({ ...x, [k]: { p, at: Date.now() } }))
    return () => setM((x) => { const y = { ...x }; delete y[k]; return y })
  }
  return { view, set }
}
