import { useMemo, useState } from 'react'
import { Modal } from '../../components/ui'
import { downloadCsv } from '../../lib/api'
import { ago, dateTime } from '../../lib/format'
import { ErrorNote, Loading, PageHead, Pill, useLoad } from './aui'
import DataTable, { type Col } from './DataTable'
import { BAR, BarChart, PRESETS, RangeBar, money, type By } from './charts'

type Totals = { jobs: number; cancelled: number; fees: number; goods: number; collected: number; pabakal: number; kaon: number; active_riders: number; avg_fee: number; avg_minutes: number | null; avg_rating: number | null }
type Point = { key: string; label: string; jobs: number; fees: number; goods: number }
type Summary = {
  range: { from: string; to: string; by: 'day' | 'week' | 'month' }
  totals: Totals; previous: Totals; series: Point[]; riders_online: number; open_jobs: number
}
type RiderRow = { id: number; name: string | null; code: string | null; status: string; online: boolean; vehicle: string
  jobs: number; fees: number; goods: number; cancelled: number; rating: number | null; last_job_at: string | null; lifetime_jobs: number; rating_avg: number }
type Txn = { id: number; reference: string; type: 'store' | 'pabakal'; status: string; store: string | null; at: string | null; fee: number; goods: number; distance_m: number | null; minutes: number | null; rating: number | null; cancel_reason: string | null }



/** Rider income dashboard for the Business admin. */
export function DeliveryAnalytics() {
  const [preset, setPreset] = useState('30d')
  const [by, setBy] = useState<By>('auto')
  const [open, setOpen] = useState<RiderRow | null>(null)
  const [from, to] = useMemo(() => PRESETS.find((p) => p.k === preset)!.range(), [preset])
  const qs = `from=${from}&to=${to}${by !== 'auto' ? `&by=${by}` : ''}`
  const sum = useLoad<Summary>(`/admin/delivery/summary?${qs}`)
  const riders = useLoad<{ riders: RiderRow[] }>(`/admin/delivery/riders?${qs}`)
  const s = sum.data

  return (
    <>
      <PageHead title="Delivery income" subtitle="Rider jobs and income (Kaon + Pabakal)"
        actions={<button className="c-btn-ghost" onClick={() => downloadCsv(`/admin/delivery/riders?${qs}&format=csv`, `rider-income-${from}-to-${to}.csv`)}>Export riders (CSV)</button>} />

      <RangeBar preset={preset} setPreset={setPreset} by={by} setBy={setBy} from={from} to={to} />

      <ErrorNote error={sum.error ?? riders.error} />
      {!s ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Rider fees earned" value={money(s.totals.fees)} now={s.totals.fees} before={s.previous.fees} hero />
            <Kpi label="Deliveries" value={s.totals.jobs.toLocaleString()} now={s.totals.jobs} before={s.previous.jobs} sub={`${s.totals.pabakal} Pabakal · ${s.totals.kaon} Kaon`} />
            <Kpi label="Goods bought for customers" value={money(s.totals.goods)} now={s.totals.goods} before={s.previous.goods} sub="paid back by customers in cash" />
            <Kpi label="Cash collected" value={money(s.totals.collected)} now={s.totals.collected} before={s.previous.collected} sub="fees + goods" />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 rounded-2xl border border-console-line px-4 py-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
            <Mini k="Avg fee per job" v={money(s.totals.avg_fee)} />
            <Mini k="Avg job time" v={s.totals.avg_minutes != null ? `${s.totals.avg_minutes} min` : '—'} />
            <Mini k="Riders who worked" v={String(s.totals.active_riders)} />
            <Mini k="Online now" v={String(s.riders_online)} />
            <Mini k="Cancelled" v={String(s.totals.cancelled)} />
            <Mini k="Avg rating" v={s.totals.avg_rating != null ? `${s.totals.avg_rating.toFixed(1)}★` : '—'} />
          </dl>

          <div className="mt-5 grid gap-4 xl:grid-cols-[2fr_1fr]">
            <BarChart title={s.range.by === 'day' ? 'daily' : s.range.by === 'week' ? 'weekly' : 'monthly'} series={s.series}
              metrics={[{ k: 'fees', label: 'Rider fees', money: true }, { k: 'jobs', label: 'Deliveries' }, { k: 'goods', label: 'Goods bought', money: true }]}
              extra={(r) => `${r.jobs} jobs · ${money(Number(r.fees))} fees`} />
            <MixCard t={s.totals} />
          </div>
        </>
      )}

      <div className="mt-6">
        <RiderTable rows={riders.data?.riders ?? null} onOpen={setOpen} />
      </div>
      {open && <RiderSheet r={open} qs={`from=${from}&to=${to}`} onClose={() => setOpen(null)} />}
    </>
  )
}

function Kpi({ label, value, now, before, sub, hero }: { label: string; value: string; now: number; before: number; sub?: string; hero?: boolean }) {
  const pct = before > 0 ? Math.round(((now - before) / before) * 100) : null
  return (
    <div className="c-panel p-4">
      <p className="text-xs text-console-mute">{label}</p>
      <p className={`mt-1 font-bold tabular-nums text-white ${hero ? 'text-3xl' : 'text-2xl'}`}>{value}</p>
      <p className="mt-1 text-xs text-console-mute">
        {pct !== null && <span className={`mr-1.5 font-semibold ${pct >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{pct >= 0 ? '▲' : '▼'} {Math.abs(pct)}%</span>}
        {pct !== null ? 'vs previous period' : sub ?? ' '}
      </p>
      {pct !== null && sub && <p className="text-xs text-console-mute">{sub}</p>}
    </div>
  )
}

const Mini = ({ k, v }: { k: string; v: string }) => <div><dt className="text-xs text-console-mute">{k}</dt><dd className="font-semibold tabular-nums text-white">{v}</dd></div>

function MixCard({ t }: { t: Totals }) {
  const total = Math.max(1, t.jobs)
  return (
    <section className="c-panel p-4">
      <h2 className="font-semibold text-white">Job mix</h2>
      {[['Pabakal (buy for customer)', t.pabakal], ['Kaon store delivery', t.kaon]].map(([k, v]) => (
        <div key={k as string} className="mt-3">
          <div className="flex justify-between text-sm"><span>{k}</span><span className="font-semibold tabular-nums text-white">{v}</span></div>
          <div className="mt-1 h-1.5 rounded-full bg-console-panel2"><div className="h-full rounded-full" style={{ width: `${((v as number) / total) * 100}%`, background: BAR }} /></div>
        </div>
      ))}
      <p className="mt-4 text-xs text-console-mute">Cancelled jobs earn nothing and are not counted in income.</p>
    </section>
  )
}

function RiderTable({ rows, onOpen }: { rows: RiderRow[] | null; onOpen: (r: RiderRow) => void }) {
  // The rank stays the server's order (most fees first), whatever the table is sorted by.
  const rank = useMemo(() => new Map((rows ?? []).map((r, i) => [r.id, i + 1])), [rows])
  const cols: Col<RiderRow>[] = [
    { key: 'rank', label: '#', className: 'tabular-nums text-console-mute', sort: (r) => rank.get(r.id), text: () => '', render: (r) => rank.get(r.id) },
    { key: 'name', label: 'Rider', sort: (r) => r.name, text: (r) => `${r.name ?? ''} ${r.code ?? ''} ${r.vehicle} ${r.status}`,
      render: (r) => <><p className="font-semibold text-white">{r.name}</p><p className="text-xs text-console-mute"><span className="font-mono">{r.code}</span> · {r.vehicle}{r.status !== 'active' ? '' : r.online ? ' · online' : ''}</p>{r.status !== 'active' && <Pill tone="amber">{r.status}</Pill>}</> },
    { key: 'jobs', label: 'Jobs', align: 'right', className: 'tabular-nums', sort: (r) => r.jobs, text: () => '', render: (r) => r.jobs },
    { key: 'fees', label: 'Fees earned', align: 'right', className: 'font-semibold tabular-nums text-white', sort: (r) => r.fees, text: () => '', render: (r) => money(r.fees) },
    { key: 'goods', label: 'Goods bought', align: 'right', className: 'tabular-nums', sort: (r) => r.goods, text: () => '', render: (r) => money(r.goods) },
    { key: 'cancelled', label: 'Cancelled', align: 'right', className: 'tabular-nums', sort: (r) => r.cancelled, text: () => '', render: (r) => r.cancelled || '—' },
    { key: 'rating', label: 'Rating', align: 'right', className: 'tabular-nums', sort: (r) => r.rating, text: () => '', render: (r) => (r.rating != null ? `${r.rating.toFixed(1)}★` : '—') },
    { key: 'last', label: 'Last job', className: 'text-console-mute', sort: (r) => r.last_job_at, text: () => '', render: (r) => (r.last_job_at ? ago(r.last_job_at) : '—') },
  ]
  return (
    <DataTable<RiderRow> title="Riders" filters={<span className="text-sm text-console-mute">Ranked by fees in this period. Click a rider for every job.</span>}
      rows={rows} rowKey={(r) => r.id} columns={cols} onRowClick={onOpen} defaultSort={{ k: 'rank', dir: 'asc' }} minWidth={760}
      searchPlaceholder="Search rider or code" empty="No approved riders yet." />
  )
}

type Sheet = { rider: { name: string; code: string; vehicle: string; plate_no: string | null; phone: string | null; joined_at: string | null }; totals: Totals }

function RiderSheet({ r, qs, onClose }: { r: RiderRow; qs: string; onClose: () => void }) {
  const [data, setData] = useState<Sheet | null>(null)
  return (
    <Modal open onClose={onClose} title={r.name ?? 'Rider'} dark>
      <div className="space-y-4 text-sm">
        {!data ? <Loading /> : (
          <>
            <p className="text-console-mute"><span className="font-mono">{data.rider.code}</span> · {data.rider.vehicle}{data.rider.plate_no && ` ${data.rider.plate_no}`}{data.rider.phone && <> · <a className="text-console-link" href={`tel:${data.rider.phone}`}>{data.rider.phone}</a></>}</p>
            <div className="grid grid-cols-3 gap-2">
              {[['Fees earned', money(data.totals.fees)], ['Jobs', String(data.totals.jobs)], ['Goods bought', money(data.totals.goods)]].map(([k, v]) => (
                <div key={k} className="rounded-xl border border-console-line p-3"><p className="text-xs text-console-mute">{k}</p><p className="text-lg font-bold tabular-nums text-white">{v}</p></div>
              ))}
            </div>
          </>
        )}
        <DataTable<Txn> title="Jobs in this period" source={`/admin/delivery/riders/${r.id}?${qs}`} pick={(j) => j.transactions} onLoaded={setData}
          rowKey={(t) => t.id} perPage={10} minWidth={600} defaultSort={{ k: 'at', dir: 'desc' }} searchPlaceholder="Search reference, store"
          empty="No jobs in this period."
          actions={<button className="c-btn-ghost" onClick={() => downloadCsv(`/admin/delivery/riders/${r.id}?${qs}&format=csv`, `${data?.rider.code ?? r.code ?? 'rider'}-jobs.csv`)}>Export (CSV)</button>}
          columns={[
            { key: 'at', label: 'Date', sort: true, className: 'whitespace-nowrap text-console-mute', render: (t) => dateTime(t.at) },
            { key: 'reference', label: 'Job', sort: true,
              render: (t) => <div className="min-w-0">
                <p className="truncate text-white">{t.store ?? '—'} <span className="text-xs text-console-mute">· {t.type === 'pabakal' ? 'Pabakal' : 'Kaon'}</span></p>
                <p className="text-xs text-console-mute"><span className="font-mono">{t.reference}</span>{t.minutes != null && ` · ${t.minutes} min`}{t.rating && ` · ${t.rating}★`}</p>
                {t.cancel_reason && <p className="text-xs text-red-300">Cancelled: {t.cancel_reason}</p>}
              </div> },
            { key: 'fee', label: 'Fee', sort: true, align: 'right', className: 'tabular-nums',
              render: (t) => <><p className={t.status === 'delivered' ? 'font-semibold text-emerald-300' : 'text-console-mute line-through'}>{money(t.fee)}</p>
                {t.goods > 0 && <p className="text-xs text-console-mute">+{money(t.goods)} goods</p>}</> },
          ]} />
      </div>
    </Modal>
  )
}
