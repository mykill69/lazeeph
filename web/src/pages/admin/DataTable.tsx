import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ErrorNote, Loading, Pager, useLoad } from './aui'

/**
 * The console's one data table (the Income records look): a title, optional filter tabs, live search (no Enter
 * needed), rows per page, sortable column headers, a record count and pages. Every table in the admin console uses it.
 *
 * Two ways to feed it:
 *   rows    the whole list is already loaded: search, sort and pages happen in the browser.
 *   source  the server pages the list: the table loads `${source}&page=&per_page=&sort=&dir=&q=` itself and expects a
 *           Laravel page ({ data, current_page, last_page, total }). `pick` takes the page out of a bigger answer.
 *           The endpoint must accept those parameters (backend: Concerns\Tabular::tablePage).
 */
export type Col<T> = {
  key: string
  label: ReactNode
  render: (r: T) => ReactNode
  /** Sortable. Client tables: the value to sort by. Server tables: true (the server sorts by `key`). */
  sort?: ((r: T) => string | number | null | undefined) | true
  /** Client tables: text the search looks in (defaults to the sort value). */
  text?: (r: T) => string | null | undefined
  align?: 'right'
  className?: string
}
export type Paged<T> = { data: T[]; current_page: number; last_page: number; total: number }
type Sort = { k: string; dir: 'asc' | 'desc' }

type Base<T> = {
  title?: ReactNode
  /** Filter tabs or selects shown next to the title. */
  filters?: ReactNode
  /** Buttons at the right end of the toolbar (e.g. Export). */
  actions?: ReactNode
  columns: Col<T>[]
  rowKey: (r: T) => string | number
  searchPlaceholder?: string
  /** No search box (very short lists). */
  noSearch?: boolean
  empty?: string
  defaultSort?: Sort
  perPage?: number
  minWidth?: number
  rowClassName?: (r: T) => string
  onRowClick?: (r: T) => void
  /** Client tables: change it when the page's own filter changes (a tab), so the table goes back to page 1. */
  resetKey?: string | number
  /** Shows rows as just changed on screen, before the server answers (aui usePatch().view). */
  patch?: (r: T) => T
}
type ClientProps<T> = Base<T> & { rows: T[] | null; source?: never; reloadKey?: never; pick?: never; onLoaded?: never }
type ServerProps<T> = Base<T> & { source: string; rows?: never; reloadKey?: number; pick?: (json: any) => Paged<T>; onLoaded?: (json: any) => void }

const PER_PAGE = [10, 25, 50, 100]

/** Search text: waits until typing pauses, so every key press doesn't reload. */
function useDebounced(v: string, ms = 300) {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}

export default function DataTable<T>(p: ClientProps<T> | ServerProps<T>) {
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim())
  const [sort, setSort] = useState<Sort | null>(p.defaultSort ?? null)
  const [perPage, setPerPage] = useState(p.perPage ?? 25)
  const [page, setPage] = useState(1)
  // Any change of filters, search, sort or page size starts again at page 1.
  useEffect(() => { setPage(1) }, [dq, sort?.k, sort?.dir, perPage, p.source, p.resetKey])

  const server = p.source !== undefined
  const sep = server && p.source!.includes('?') ? '&' : '?'
  const url = server ? `${p.source}${sep}page=${page}&per_page=${perPage}${sort ? `&sort=${sort.k}&dir=${sort.dir}` : ''}${dq ? `&q=${encodeURIComponent(dq)}` : ''}${p.reloadKey ? `&_r=${p.reloadKey}` : ''}` : null
  const remote = useLoad<any>(url)
  useEffect(() => { if (server && remote.data) p.onLoaded?.(remote.data) }, [remote.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const local = useMemo(() => {
    if (server || !p.rows) return null
    const needle = dq.toLowerCase()
    let list = p.rows
    if (needle) {
      list = list.filter((r) => p.columns.some((c) => {
        const t = c.text ? c.text(r) : typeof c.sort === 'function' ? c.sort(r) : null
        return t != null && String(t).toLowerCase().includes(needle)
      }))
    }
    const col = sort && p.columns.find((c) => c.key === sort.k)
    if (col && typeof col.sort === 'function') {
      const f = col.sort
      list = [...list].sort((a, b) => {
        const x = f(a), y = f(b)
        if (x == null && y == null) return 0
        if (x == null) return 1
        if (y == null) return -1
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })
        return sort!.dir === 'asc' ? c : -c
      })
    }
    const last = Math.max(1, Math.ceil(list.length / perPage))
    const cur = Math.min(page, last)
    return { data: list.slice((cur - 1) * perPage, cur * perPage), current_page: cur, last_page: last, total: list.length } as Paged<T>
  }, [server, p.rows, p.columns, dq, sort, perPage, page])

  const shown: Paged<T> | null = server ? (remote.data ? (p.pick ? p.pick(remote.data) : remote.data) : null) : local
  const stale = server && shown && shown.current_page !== page
  const sortBy = (k: string) => setSort((s) => (s?.k === k ? { k, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { k, dir: 'desc' }))

  return (
    <section className="c-panel overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-console-line p-3">
        {p.title && <h2 className="mr-2 font-semibold text-white">{p.title}</h2>}
        {p.filters}
        <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {!p.noSearch && (
            <input type="search" aria-label="Search" placeholder={p.searchPlaceholder ?? 'Search'} className="c-field w-full sm:w-[280px]"
              value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} />
          )}
          <select aria-label="Rows per page" className="c-field w-auto" value={perPage} onChange={(e) => setPerPage(Number(e.target.value))}>
            {PER_PAGE.map((n) => <option key={n} value={n}>{n} rows</option>)}
          </select>
          {p.actions}
        </div>
      </div>
      {server && <ErrorNote error={remote.error} />}
      <div className="overflow-x-auto">
        <table className="w-full" style={{ minWidth: p.minWidth ?? 720 }}>
          <thead>
            <tr>
              {p.columns.map((c) => (
                <th key={c.key} className={`c-th ${c.align === 'right' ? 'text-right' : ''}`} aria-sort={sort?.k === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.sort ? <button type="button" className="uppercase tracking-[inherit] hover:text-white" onClick={() => sortBy(c.key)}>{c.label}{sort?.k === c.key ? (sort.dir === 'desc' ? ' ▼' : ' ▲') : ''}</button> : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={stale ? 'opacity-60' : ''}>
            {shown?.data.map((r0) => { const r = p.patch ? p.patch(r0) : r0; return (
              <tr key={p.rowKey(r)} className={`border-t border-console-line ${p.onRowClick ? 'cursor-pointer hover:bg-console-panel2/60' : ''} ${p.rowClassName?.(r) ?? ''}`}
                onClick={p.onRowClick ? () => p.onRowClick!(r) : undefined}>
                {p.columns.map((c) => <td key={c.key} className={`c-td ${c.align === 'right' ? 'text-right' : ''} ${c.className ?? ''}`}>{c.render(r)}</td>)}
              </tr>
            ) })}
          </tbody>
        </table>
        {!shown ? <div className="p-3"><Loading /></div>
          : shown.data.length === 0 && <p className="border-t border-console-line px-3 py-10 text-center text-sm text-console-mute">{dq ? 'Nothing matches your search.' : p.empty ?? 'Nothing to show.'}</p>}
      </div>
      {shown && (
        <div className="flex items-center justify-between gap-2">
          <p className="px-3 py-2 text-xs text-console-mute">{shown.total.toLocaleString()} record{shown.total === 1 ? '' : 's'}</p>
          <Pager page={shown.current_page} last={shown.last_page} onPage={setPage} />
        </div>
      )}
    </section>
  )
}
