import { useMemo, useState } from 'react'
import { Modal } from '../../components/ui'
import { downloadCsv } from '../../lib/api'
import { ago, dateTime } from '../../lib/format'
import { ErrorNote, Loading, PageHead, Pager, Pill, useLoad, useStaff } from './aui'
import { BAR, BarChart, PRESETS, RangeBar, money, type By } from './charts'

type Totals = { jobs: number; cancelled: number; fees: number; goods: number; collected: number; pabakal: number; kaon: number; active_riders: number; avg_fee: number; avg_minutes: number | null; avg_rating: number | null }
type Point = { key: string; label: string; jobs: number; fees: number; goods: number }
type GroupRow = Totals & { id: number; name: string; color: string; riders: number }
type Summary = {
  scope: { group: { id: number; name: string; color: string } | null; locked: boolean }
  range: { from: string; to: string; by: 'day' | 'week' | 'month' }
  totals: Totals; previous: Totals; series: Point[]; groups: GroupRow[]; riders_online: number; open_jobs: number
}
type RiderRow = { id: number; name: string | null; code: string | null; group: string | null; group_color: string | null; status: string; online: boolean; vehicle: string
  jobs: number; fees: number; goods: number; cancelled: number; rating: number | null; last_job_at: string | null; lifetime_jobs: number; rating_avg: number }
type Txn = { id: number; reference: string; type: 'store' | 'pabakal'; status: string; store: string | null; at: string | null; fee: number; goods: number; distance_m: number | null; minutes: number | null; rating: number | null; cancel_reason: string | null }



/**
 * Rider income dashboard. The Business admin sees every group (and can filter one);
 * a group in-charge is locked by the server to their own group.
 */
export function DeliveryAnalytics() {
  const staff = useStaff()
  const [preset, setPreset] = useState('30d')
  const [by, setBy] = useState<By>('auto')
  const [group, setGroup] = useState('')
  const [open, setOpen] = useState<RiderRow | null>(null)
  const [from, to] = useMemo(() => PRESETS.find((p) => p.k === preset)!.range(), [preset])
  const qs = `from=${from}&to=${to}${by !== 'auto' ? `&by=${by}` : ''}${group ? `&group=${group}` : ''}`
  const sum = useLoad<Summary>(`/admin/delivery/summary?${qs}`)
  const riders = useLoad<{ riders: RiderRow[] }>(`/admin/delivery/riders?${qs}`)
  const s = sum.data
  const locked = s?.scope.locked ?? staff.role === 'group_admin'
  const title = locked ? `${s?.scope.group?.name ?? 'Your group'} dashboard` : 'Delivery income'

  return (
    <>
      <PageHead title={title} subtitle={locked ? 'Your riders’ jobs and income. Only your group is shown.' : 'Rider jobs and income across all groups (Kaon + Pabakal)'}
        actions={<button className="c-btn-ghost" onClick={() => downloadCsv(`/admin/delivery/riders?${qs}&format=csv`, `rider-income-${from}-to-${to}.csv`)}>Export riders (CSV)</button>} />

      <RangeBar preset={preset} setPreset={setPreset} by={by} setBy={setBy} from={from} to={to}>
        {!locked && s && (
          <select aria-label="Rider group" className="c-field w-auto min-w-[200px]" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">All groups</option>
            {s.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        )}
      </RangeBar>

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
            {!locked ? <GroupTable groups={s.groups} onPick={(id) => setGroup(String(id))} /> : <MixCard t={s.totals} />}
          </div>
        </>
      )}

      <section className="mt-6">
        <h2 className="mb-2 font-semibold text-white">Riders <span className="text-sm font-normal text-console-mute">· ranked by fees in this period. Click a rider for every job.</span></h2>
        {!riders.data ? <Loading /> : <RiderTable rows={riders.data.riders} showGroup={!locked} onOpen={setOpen} />}
      </section>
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

function GroupTable({ groups, onPick }: { groups: GroupRow[]; onPick: (id: number) => void }) {
  const max = Math.max(1, ...groups.map((g) => g.fees))
  return (
    <section className="c-panel p-4">
      <h2 className="font-semibold text-white">By rider group</h2>
      <ul className="mt-3 space-y-3">
        {groups.map((g) => (
          <li key={g.id}>
            <button className="w-full text-left" onClick={() => onPick(g.id)} title="Show only this group">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: g.color }} aria-hidden /><span className="truncate text-white">{g.name}</span></span>
                <span className="shrink-0 font-semibold tabular-nums text-white">{money(g.fees)}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-console-panel2"><div className="h-full rounded-full" style={{ width: `${(g.fees / max) * 100}%`, background: BAR }} /></div>
              <p className="mt-0.5 text-xs text-console-mute tabular-nums">{g.jobs} jobs · {g.riders} riders · {money(g.goods)} goods</p>
            </button>
          </li>
        ))}
        {!groups.length && <li className="text-sm text-console-mute">No groups yet.</li>}
      </ul>
    </section>
  )
}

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

function RiderTable({ rows, showGroup, onOpen }: { rows: RiderRow[]; showGroup: boolean; onOpen: (r: RiderRow) => void }) {
  return (
    <div className="c-panel overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead><tr className="text-left text-xs text-console-mute">
          <th className="px-3 py-2.5 font-medium">#</th><th className="px-3 font-medium">Rider</th>{showGroup && <th className="px-3 font-medium">Group</th>}
          <th className="px-3 text-right font-medium">Jobs</th><th className="px-3 text-right font-medium">Fees earned</th><th className="px-3 text-right font-medium">Goods bought</th>
          <th className="px-3 text-right font-medium">Cancelled</th><th className="px-3 text-right font-medium">Rating</th><th className="px-3 font-medium">Last job</th>
        </tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} className="cursor-pointer hover:bg-console-panel2" onClick={() => onOpen(r)}>
              <td className="c-td tabular-nums text-console-mute">{i + 1}</td>
              <td className="c-td"><p className="font-semibold text-white">{r.name}</p><p className="text-xs text-console-mute"><span className="font-mono">{r.code}</span> · {r.vehicle}{r.status !== 'active' ? '' : r.online ? ' · online' : ''}</p>{r.status !== 'active' && <Pill tone="amber">{r.status}</Pill>}</td>
              {showGroup && <td className="c-td">{r.group ? <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: r.group_color ?? '#888' }} />{r.group}</span> : <span className="text-console-mute">Independent</span>}</td>}
              <td className="c-td text-right tabular-nums">{r.jobs}</td>
              <td className="c-td text-right font-semibold tabular-nums text-white">{money(r.fees)}</td>
              <td className="c-td text-right tabular-nums">{money(r.goods)}</td>
              <td className="c-td text-right tabular-nums">{r.cancelled || '—'}</td>
              <td className="c-td text-right tabular-nums">{r.rating != null ? `${r.rating.toFixed(1)}★` : '—'}</td>
              <td className="c-td text-console-mute">{r.last_job_at ? ago(r.last_job_at) : '—'}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={9} className="c-td py-8 text-center text-console-mute">No approved riders yet.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

function RiderSheet({ r, qs, onClose }: { r: RiderRow; qs: string; onClose: () => void }) {
  const [page, setPage] = useState(1)
  const { data, error } = useLoad<{ rider: { name: string; code: string; group: string | null; vehicle: string; plate_no: string | null; phone: string | null; joined_at: string | null }; totals: Totals
    transactions: { data: Txn[]; current_page: number; last_page: number; total: number } }>(`/admin/delivery/riders/${r.id}?${qs}&page=${page}`)
  return (
    <Modal open onClose={onClose} title={r.name ?? 'Rider'} dark>
      <ErrorNote error={error} />
      {!data ? <Loading /> : (
        <div className="space-y-4 text-sm">
          <p className="text-console-mute"><span className="font-mono">{data.rider.code}</span> · {data.rider.group ?? 'Independent'} · {data.rider.vehicle}{data.rider.plate_no && ` ${data.rider.plate_no}`}{data.rider.phone && <> · <a className="text-console-link" href={`tel:${data.rider.phone}`}>{data.rider.phone}</a></>}</p>
          <div className="grid grid-cols-3 gap-2">
            {[['Fees earned', money(data.totals.fees)], ['Jobs', String(data.totals.jobs)], ['Goods bought', money(data.totals.goods)]].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-console-line p-3"><p className="text-xs text-console-mute">{k}</p><p className="text-lg font-bold tabular-nums text-white">{v}</p></div>
            ))}
          </div>
          <div className="flex items-center justify-between">
            <p className="text-xs text-console-mute">{data.transactions.total} jobs in this period</p>
            <button className="c-btn-ghost" onClick={() => downloadCsv(`/admin/delivery/riders/${r.id}?${qs}&format=csv`, `${data.rider.code}-jobs.csv`)}>Export (CSV)</button>
          </div>
          <ul className="max-h-[46vh] divide-y divide-console-line overflow-y-auto rounded-xl border border-console-line">
            {data.transactions.data.map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-white">{t.store ?? '—'} <span className="text-xs text-console-mute">· {t.type === 'pabakal' ? 'Pabakal' : 'Kaon'}</span></p>
                  <p className="text-xs text-console-mute"><span className="font-mono">{t.reference}</span> · {dateTime(t.at)}{t.minutes != null && ` · ${t.minutes} min`}{t.rating && ` · ${t.rating}★`}</p>
                  {t.cancel_reason && <p className="text-xs text-red-300">Cancelled: {t.cancel_reason}</p>}
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className={t.status === 'delivered' ? 'font-semibold text-emerald-300' : 'text-console-mute line-through'}>{money(t.fee)}</p>
                  {t.goods > 0 && <p className="text-xs text-console-mute">+{money(t.goods)} goods</p>}
                </div>
              </li>
            ))}
            {!data.transactions.data.length && <li className="px-3 py-6 text-center text-console-mute">No jobs in this period.</li>}
          </ul>
          <Pager page={data.transactions.current_page} last={data.transactions.last_page} onPage={setPage} />
        </div>
      )}
    </Modal>
  )
}
