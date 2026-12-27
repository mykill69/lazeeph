import { ConsoleSkeleton } from '../../components/Skeleton'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '../../lib/api'

export type Staff = { id: number; name: string; email: string; role: string; city: { id: number; slug: string; name: string } | null; permissions: string[]; on_duty?: boolean; badge_no?: string | null; rider_group?: { id: number; name: string; color: string } | null }
export const StaffCtx = createContext<Staff | null>(null)
export const useStaff = () => useContext(StaffCtx)!
export const can = (s: Staff, p: string) => s.permissions.includes(p)

export const aget = <T = any,>(path: string) => api<T>(path, { scope: 'admin' })
export const apost = <T = any,>(path: string, body?: any, method = 'POST') => api<T>(path, { scope: 'admin', body: body ?? {}, method })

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
