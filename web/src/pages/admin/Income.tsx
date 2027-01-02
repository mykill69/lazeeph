import { useMemo, useState } from 'react'
import { downloadCsv } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { ErrorNote, Loading, PageHead, Pill, useLoad } from './aui'
import DataTable from './DataTable'
import { BAR, BarChart, Delta, PRESETS, money } from './charts'

type Key = 'sakay' | 'pabakal' | 'padala' | 'kaon' | 'ads'
type Service = { key: Key; label: string; amount: number; previous: number; share: number; count: number; note: string }
type Overview = {
  scope: { city: { id: number; name: string } | null; cities: { id: number; name: string }[] }
  range: { from: string; to: string; by: 'day' | 'week' | 'month' | 'year'; previous_from: string; previous_to: string }
  services: Service[]; total: number; total_previous: number
  series: ({ key: string; label: string; total: number } & Record<Key, number>)[]
  owed: { fees: number; fees_bills: number; fees_overdue: number; ads: number; ads_count: number }
  collected: { fees: number; ads: number }
}
type Rec = { id: string; at: string; service: Exclude<Key, 'sakay'>; reference: string; what: string; payer: string; amount: number }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const RANGES = [
  ...PRESETS.filter((p) => p.k !== 'last'),
  { k: 'year', label: 'This year', range: (): [string, string] => [`${new Date().getFullYear()}-01-01`, iso(new Date())] },
  { k: 'lastyear', label: 'Last year', range: (): [string, string] => { const y = new Date().getFullYear() - 1; return [`${y}-01-01`, `${y}-12-31`] } },
  { k: 'custom', label: 'Custom', range: (): [string, string] => ['', ''] },
]
const BY = { auto: 'Auto', day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' } as const
const LABEL: Record<Key, string> = { sakay: 'Sakay', pabakal: 'Pabakal', padala: 'Padala', kaon: 'Kaon', ads: 'Ads' }

/**
 * Universal dashboard → LazeePH income (super admin): how much each service earns per day, week, month or year,
 * which earns most, what is still owed, and every income record. Filters live in page state only:
 * the URL never changes, only the data does.
 */
export function Income() {
  const [preset, setPreset] = useState('30d')
  const [custom, setCustom] = useState<[string, string]>(() => PRESETS.find((p) => p.k === '30d')!.range())
  const [by, setBy] = useState<keyof typeof BY>('auto')
  const [city, setCity] = useState('')
  const [from, to] = useMemo(() => (preset === 'custom' ? custom : RANGES.find((p) => p.k === preset)!.range()), [preset, custom])
  const qs = `from=${from}&to=${to}${by !== 'auto' ? `&by=${by}` : ''}${city ? `&city_id=${city}` : ''}`
  const ov = useLoad<Overview>(from && to ? `/admin/income?${qs}` : null)
  const o = ov.data

  // Records table state (also page state only).
  const [service, setService] = useState<'all' | Exclude<Key, 'sakay'>>('all')

  const ranked = o ? [...o.services].sort((a, b) => b.amount - a.amount) : []
  const top = ranked[0]?.amount || 0
  const earning = ranked.filter((s) => s.amount > 0)

  const pick = (k: Key) => { if (k !== 'sakay') { setService(k); document.getElementById('income-records')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) } }

  return (
    <>
      <PageHead title="Income and reports" subtitle="What LazeePH earns from each service and from ads. Cash only, billed weekly; Sakay rides carry no fee yet."
        actions={<button className="c-btn-ghost" disabled={!from || !to} onClick={() => downloadCsv(`/admin/income/records?${qs}&service=${service}&format=csv`, `lazeeph-income-${from}-to-${to}.csv`)}>Export (CSV)</button>} />

      {/* Filters: page state only, so the address bar never changes. */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl border border-console-line p-1" role="group" aria-label="Date range">
          {RANGES.map((p) => <button key={p.k} type="button" className={`c-tab ${preset === p.k ? 'c-tab-on' : ''}`} aria-pressed={preset === p.k}
            onClick={() => { if (p.k === 'custom') setCustom([from, to]); setPreset(p.k) }}>{p.label}</button>)}
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl border border-console-line p-1" role="group" aria-label="Group by">
          {(Object.keys(BY) as (keyof typeof BY)[]).map((b) => <button key={b} type="button" className={`c-tab ${by === b ? 'c-tab-on' : ''}`} aria-pressed={by === b} onClick={() => setBy(b)}>{BY[b]}</button>)}
        </div>
        {o && o.scope.cities.length > 1 && (
          <select aria-label="City" className="c-field w-auto min-w-[180px]" value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">All cities</option>
            {o.scope.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {preset === 'custom' && (
          <span className="flex items-center gap-2">
            <label htmlFor="inc-from" className="text-xs text-console-mute">From</label>
            <input id="inc-from" type="date" className="c-field max-w-[160px]" value={custom[0]} max={custom[1] || undefined} onChange={(e) => setCustom([e.target.value, custom[1]])} />
            <label htmlFor="inc-to" className="text-xs text-console-mute">To</label>
            <input id="inc-to" type="date" className="c-field max-w-[160px]" value={custom[1]} min={custom[0] || undefined} onChange={(e) => setCustom([custom[0], e.target.value])} />
          </span>
        )}
        <span className="ml-auto text-xs text-console-mute tabular-nums">{o ? `${o.range.from} to ${o.range.to}` : `${from} to ${to}`}</span>
      </div>

      <ErrorNote error={ov.error} />
      {!o ? <Loading /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <div className="c-panel col-span-2 p-4 md:col-span-3 xl:col-span-1">
              <p className="text-xs text-console-mute">Total income</p>
              <p className="mt-1 text-3xl font-bold tabular-nums text-white">{money(o.total)}</p>
              <p className="mt-1 text-xs text-console-mute"><Delta now={o.total} before={o.total_previous} /> {o.total_previous > 0 ? 'vs previous period' : 'no income the period before'}</p>
            </div>
            {o.services.map((s) => (
              <button key={s.key} type="button" onClick={() => pick(s.key)} disabled={s.key === 'sakay'}
                className="c-panel p-4 text-left enabled:hover:bg-console-panel2" title={s.key === 'sakay' ? s.note : `Show ${s.label} records`}>
                <p className="flex items-center justify-between text-xs text-console-mute">{s.label}{s.key === 'sakay' && <Pill tone="slate">No fee yet</Pill>}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-white">{money(s.amount)}</p>
                <p className="mt-1 text-xs text-console-mute">
                  {s.key === 'sakay' ? 'Free for drivers and passengers' : <><Delta now={s.amount} before={s.previous} /> {s.count.toLocaleString()} {s.key === 'ads' ? 'paid ads' : 'jobs'}</>}
                </p>
              </button>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            {/* Which service earns most: one hue, longest bar first, values in text. */}
            <section className="c-panel p-4 lg:col-span-2" aria-label="Which service earns most">
              <h2 className="font-semibold text-white">Which earns most</h2>
              <p className="text-xs text-console-mute">Share of income, {o.range.from} to {o.range.to}. Click one to see its records.</p>
              <ol className="mt-4 space-y-3">
                {ranked.map((s, i) => (
                  <li key={s.key}>
                    <button type="button" className="w-full text-left disabled:cursor-default" disabled={s.key === 'sakay'} onClick={() => pick(s.key)}>
                      <span className="flex items-baseline justify-between text-sm">
                        <span className="text-white"><span className="mr-2 tabular-nums text-console-mute">{i + 1}</span>{s.label}</span>
                        <span className="tabular-nums text-white">{money(s.amount)} <span className="text-xs text-console-mute">{s.share}%</span></span>
                      </span>
                      <span className="mt-1 block h-2.5 rounded-full bg-console-line/60">
                        {s.amount > 0 && <span className="block h-2.5 rounded-full" style={{ width: `${Math.max(2, (s.amount / top) * 100)}%`, background: BAR }} />}
                      </span>
                      <span className="mt-0.5 block text-xs text-console-mute">{s.note}</span>
                    </button>
                  </li>
                ))}
              </ol>
              {earning.length > 1 && (
                <p className="mt-4 border-t border-console-line pt-3 text-xs text-console-mute">
                  Earning most: <span className="text-white">{earning[0].label}</span>. Earning least: <span className="text-white">{earning[earning.length - 1].label}</span>{ranked.some((s) => s.amount === 0) ? ` (${ranked.filter((s) => s.amount === 0).map((s) => s.label).join(', ')} earned nothing).` : '.'}
                </p>
              )}
            </section>

            <div className="lg:col-span-3">
              <BarChart title={`income per ${o.range.by}`} series={o.series}
                metrics={[{ k: 'total', label: 'Total', money: true }, ...(['pabakal', 'padala', 'kaon', 'ads'] as Key[]).map((k) => ({ k, label: LABEL[k], money: true }))]}
                extra={(r) => (['pabakal', 'padala', 'kaon', 'ads'] as Key[]).filter((k) => Number(r[k]) > 0).map((k) => `${LABEL[k]} ${money(Number(r[k]))}`).join(' · ')} />
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-4">
            <Mini label="Weekly bills still unpaid" value={money(o.owed.fees)} sub={`${o.owed.fees_bills} open bill${o.owed.fees_bills === 1 ? '' : 's'}${o.owed.fees_overdue > 0 ? ` · ${money(o.owed.fees_overdue)} overdue` : ''}`} warn={o.owed.fees_overdue > 0} />
            <Mini label="Ads approved, not paid yet" value={money(o.owed.ads)} sub={`${o.owed.ads_count} ad${o.owed.ads_count === 1 ? '' : 's'}`} />
            <Mini label="Bills paid in this period" value={money(o.collected.fees)} sub="cash received from stores and riders" />
            <Mini label="Ads paid in this period" value={money(o.collected.ads)} sub="counted on the day paid" />
          </div>

          {/* Records: a data table. Every control changes only the rows. */}
          <div id="income-records" className="scroll-mt-4">
            <DataTable<Rec> title="Income records" source={`/admin/income/records?${qs}&service=${service}`} rowKey={(r) => r.id}
              searchPlaceholder="Search reference, store, rider, advertiser" defaultSort={{ k: 'at', dir: 'desc' }}
              empty="No income records match these filters."
              filters={(
                <div className="flex flex-wrap gap-1" role="group" aria-label="Service">
                  {(['all', 'pabakal', 'padala', 'kaon', 'ads'] as const).map((k) => <button key={k} type="button" className={`c-tab ${service === k ? 'c-tab-on' : ''}`} aria-pressed={service === k} onClick={() => setService(k)}>{k === 'all' ? 'All' : LABEL[k]}</button>)}
                </div>
              )}
              columns={[
                { key: 'at', label: 'Date', sort: true, className: 'whitespace-nowrap text-console-mute', render: (r) => dateTime(r.at) },
                { key: 'service', label: 'Service', sort: true, render: (r) => <Pill tone={r.service === 'ads' ? 'violet' : 'sky'}>{LABEL[r.service]}</Pill> },
                { key: 'reference', label: 'Reference', className: 'font-mono text-xs', render: (r) => r.reference },
                { key: 'what', label: 'Type', render: (r) => r.what },
                { key: 'payer', label: 'Paid by', render: (r) => r.payer },
                { key: 'amount', label: 'Amount', sort: true, align: 'right', className: 'font-semibold tabular-nums text-white', render: (r) => money(r.amount) },
              ]} />
          </div>
        </div>
      )}
    </>
  )
}

function Mini({ label, value, sub, warn }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className="c-panel p-4">
      <p className="text-xs text-console-mute">{label}</p>
      <p className={`mt-1 text-xl font-bold tabular-nums ${warn ? 'text-amber-300' : 'text-white'}`}>{value}</p>
      <p className="mt-1 text-xs text-console-mute">{sub}</p>
    </div>
  )
}
