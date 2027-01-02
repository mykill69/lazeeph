import { useMemo, useState } from 'react'
import { API_BASE, auth } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { Loading, PageHead, useLoad } from './aui'
import DataTable, { type Col } from './DataTable'

const TYPES = [
  { key: 'bookings', label: 'Bookings' },
  { key: 'drivers', label: 'Drivers' },
  { key: 'sos', label: 'Safety / SOS' },
  { key: 'complaints', label: 'Complaints' },
]
type Row = { i: number; r: any[] }
const iso = (d: Date) => d.toISOString().slice(0, 10)

export default function Reports() {
  const { city } = useConfig()
  const [type, setType] = useState('bookings')
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 864e5)))
  const [to, setTo] = useState(iso(new Date()))
  const { data, error } = useLoad<any>(`/admin/reports/${type}?from=${from}&to=${to}`)
  const rows = useMemo<Row[] | null>(() => data ? data.rows.map((r: any[], i: number) => ({ i, r })) : null, [data])
  // Report columns come from the server; each one sorts and searches by its own cell.
  const columns = useMemo<Col<Row>[]>(() => (data?.columns ?? []).map((label: string, j: number) => ({
    key: String(j), label, className: 'max-w-[260px] truncate', sort: (x: Row) => x.r[j], text: (x: Row) => x.r[j] == null ? null : String(x.r[j]),
    render: (x: Row) => x.r[j] ?? '—',
  })), [data])

  const csv = async () => {
    const r = await fetch(`${API_BASE}/admin/reports/${type}?from=${from}&to=${to}&format=csv`, { headers: { Authorization: `Bearer ${auth.get('admin')}` } })
    const url = URL.createObjectURL(await r.blob())
    Object.assign(document.createElement('a'), { href: url, download: `${type}-report-${from}-to-${to}.csv` }).click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="print:text-black">
      <PageHead title="Reports" subtitle={`${city.office.name} · ${city.name}`} actions={<>
        <button className="c-btn-ghost print:hidden" onClick={csv}>CSV</button>
        <button className="c-btn-ghost print:hidden" onClick={() => window.print()}>Print / PDF</button>
      </>} />
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        {TYPES.map((t) => <button key={t.key} onClick={() => setType(t.key)} className={`c-tab ${type === t.key ? 'c-tab-on' : ''}`}>{t.label}</button>)}
        {type !== 'drivers' && <>
          <label htmlFor="rf" className="ml-auto text-xs text-console-mute">From</label><input id="rf" type="date" className="c-field max-w-[160px]" value={from} onChange={(e) => setFrom(e.target.value)} />
          <label htmlFor="rt" className="text-xs text-console-mute">To</label><input id="rt" type="date" className="c-field max-w-[160px]" value={to} onChange={(e) => setTo(e.target.value)} />
        </>}
      </div>
      {error && <p className="text-red-300">{error}</p>}
      {!data ? <Loading /> : (
        <>
          <p className="mb-2 hidden text-sm print:block">{TYPES.find((t) => t.key === type)?.label} report · {type === 'drivers' ? 'as of today' : `${data.from} to ${data.to}`}</p>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            {Object.entries(data.summary).filter(([, v]) => typeof v !== 'object').map(([k, v]) => (
              <div key={k} className="c-panel p-3"><p className="text-xs capitalize text-console-mute">{k.replace(/_/g, ' ')}</p><p className="text-xl font-bold tabular-nums text-white">{String(v)}</p></div>
            ))}
            {data.summary.by_status && Object.entries(data.summary.by_status).map(([k, v]) => (
              <div key={k} className="c-panel p-3"><p className="text-xs capitalize text-console-mute">{k}</p><p className="text-xl font-bold tabular-nums text-white">{String(v)}</p></div>
            ))}
          </div>
          <div className="print:hidden">
            <DataTable<Row> rows={rows} columns={columns} rowKey={(r) => r.i} title={TYPES.find((t) => t.key === type)?.label} empty="No records in this period." />
          </div>
          {/* Print / PDF: the whole report, not just the page on screen. */}
          <table className="hidden w-full text-xs print:table">
            <thead><tr>{data.columns.map((c: string) => <th key={c} className="c-th">{c}</th>)}</tr></thead>
            <tbody>{data.rows.slice(0, 500).map((r: any[], i: number) => <tr key={i}>{r.map((c, j) => <td key={j} className="c-td">{c ?? '—'}</td>)}</tr>)}</tbody>
          </table>
          {data.rows.length > 500 && <p className="hidden p-3 text-xs print:block">Printed 500 of {data.rows.length} rows. Download the CSV for all rows.</p>}
        </>
      )}
    </div>
  )
}
