import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useConfig } from '../lib/config'
import { IconBack, IconPin, IconSearch } from './icons'
import { Spinner } from './ui'
import { useBackClose } from '../lib/back'

export type Found = { name: string; address: string; lat: number; lng: number }

/** Debounced place search inside the city (the server limits results to ~16 km around it). */
export function usePlaceSearch(q: string, emptyMsg = 'No places found. Try another name, or pin it on the map.') {
  const { city } = useConfig()
  const [res, setRes] = useState<Found[]>([])
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    if (q.trim().length < 3) { setRes([]); setMsg(null); return }
    let live = true
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const r = await api<{ results: Found[]; message?: string }>(`/geo/search?q=${encodeURIComponent(q.trim())}&city=${city.slug}`)
        if (live) { setRes(r.results); setMsg(r.message ?? (r.results.length ? null : emptyMsg)) }
      } catch { if (live) setMsg('Search is unavailable right now. Pin it on the map instead.') } finally { if (live) setLoading(false) }
    }, 400)
    return () => { live = false; clearTimeout(t) }
  }, [q, city.slug]) // eslint-disable-line react-hooks/exhaustive-deps
  return { res, loading, msg }
}

export function ResultList({ res, onPick, compact }: { res: Found[]; onPick: (r: Found) => void; compact?: boolean }) {
  return (
    <ul className={compact ? 'max-h-52 divide-y divide-line overflow-y-auto rounded-xl border border-line' : 'divide-y divide-line'}>
      {res.map((r, i) => (
        <li key={i}><button className={`flex w-full items-center gap-4 text-left hover:bg-paper ${compact ? 'px-4 py-2.5' : 'px-4 py-4'}`} onClick={() => onPick(r)}>
          {!compact && <span className="icon-tile bg-paper text-ink-2"><IconPin size={20} /></span>}
          <span className="min-w-0"><span className="block truncate font-semibold">{r.name}</span><span className="block truncate text-sm text-ink-3">{r.address}</span></span>
        </button></li>
      ))}
    </ul>
  )
}

/** Full-screen place search. `children` are shortcut rows shown above the results (e.g. "Use my location"). */
export function PlaceSearchModal({ open, onClose, onPick, label = 'Search destination', children }: {
  open: boolean; onClose: () => void; onPick: (p: Found) => void; label?: string; children?: React.ReactNode
}) {
  const { city } = useConfig()
  const [q, setQ] = useState('')
  const { res, loading, msg } = usePlaceSearch(q)
  useEffect(() => { if (!open) setQ('') }, [open])
  useBackClose(open, onClose)
  if (!open) return null
  return (
    <div className="sheet-up fixed inset-0 z-40 flex flex-col bg-white" role="dialog" aria-modal="true" aria-label={label}>
      <div className="flex items-center gap-2 border-b border-line p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-paper" onClick={onClose} aria-label="Close search"><IconBack size={22} /></button>
        <label htmlFor="place-q" className="sr-only">{label}</label>
        <div className="relative flex-1">
          <IconSearch size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
          <input id="place-q" autoFocus className="field border-transparent bg-paper pl-11 focus:bg-white" placeholder={label === 'Search destination' ? `Search a place in ${city.name}` : `${label}: search ${city.name}`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {q && <button className="shrink-0 px-2 py-2 text-sm font-semibold text-ink-3 hover:text-ink" onClick={() => setQ('')}>Clear</button>}
      </div>
      <div className="flex-1 overflow-y-auto">
        {children && <div className="divide-y divide-line border-b border-line">{children}</div>}
        {loading && <div className="p-6 text-center"><Spinner className="h-5 w-5 text-ink-3" /></div>}
        {!loading && msg && <p className="p-6 text-center text-sm text-ink-3">{msg}</p>}
        {!loading && q.trim().length < 3 && <p className="p-6 text-sm text-ink-3">Type at least 3 letters, for example “market”, “hospital” or “plaza”.</p>}
        <ResultList res={res} onPick={onPick} />
      </div>
    </div>
  )
}

/** A shortcut row for PlaceSearchModal's children. */
export function SearchShortcut({ icon, title, sub, onClick, disabled }: { icon: React.ReactNode; title: string; sub?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button className="flex w-full items-center gap-4 px-4 py-4 text-left hover:bg-paper disabled:opacity-50" onClick={onClick} disabled={disabled}>
      <span className="icon-tile bg-brand-50 text-brand-700">{icon}</span>
      <span className="min-w-0"><span className="block font-semibold">{title}</span>{sub && <span className="block truncate text-sm text-ink-3">{sub}</span>}</span>
    </button>
  )
}
