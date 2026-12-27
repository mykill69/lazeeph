import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorNote, Loading, PageHead, can, useLoad, useStaff } from './aui'
import { NAV } from './nav'
import { BAR, BarChart, Delta, PRESETS, RangeBar, money, type By } from './charts'
import { RateCard, type Rate } from './Ads'

type Period = { trips: number; trips_lost: number; fares: number; ride_customers: number; orders_placed: number; orders_delivered: number; orders_failed: number
  pabakal: number; kaon: number; gmv: number; courier_fees: number; food_customers: number; ad_revenue: number; sos: number }
type Data = {
  scope: { city: { id: number; name: string } | null; cities: { id: number; name: string }[] }
  range: { from: string; to: string; by: 'day' | 'week' | 'month' }
  period: Period; previous: Period
  now: { trips_active: number; drivers_online: number; riders_online: number; orders_open: number; orders_waiting_rider: number; stores_open: number; sos_open: number }
  attention: { driver_applications: number; rider_applications: number; safety_reports: number; expiring_permits: number; ads_unpaid: number; ads_in_review: number }
  ads: { billed: number; collected: number; outstanding: number; in_review: number; live: Record<'all' | 'home' | 'food', number>
    by_type: { type: string; label: string; ads: number; billed: number; paid: number }[]; owing: { advertiser: string; ads: number; due: number; since: string }[]
    types: Record<string, string>; placements: Record<string, string>; rate_city: { id: number; name: string } | null; rates: Rate[] }
  people: { passengers: number; passengers_new: number; drivers: number; riders: number; rider_groups: number; stores: number; stores_new: number; staff: number; ads_running: number }
  series: ({ key: string; label: string; trips: number; fares: number; orders: number; gmv: number; courier_fees: number })[]
  cities: { id: number; name: string; trips: number; fares: number; orders: number; gmv: number; courier_fees: number; drivers_online: number; riders_online: number; sos_open: number }[]
  top_stores: { id: number; name: string; color: string; orders: number; sales: number }[]
  top_groups: { id: number; name: string; color: string; jobs: number; fees: number }[]
}

/** Super admin: every service across every city on one page. */
export default function Platform() {
  const [preset, setPreset] = useState('30d')
  const [by, setBy] = useState<By>('auto')
  const [city, setCity] = useState('')
  const [from, to] = useMemo(() => PRESETS.find((p) => p.k === preset)!.range(), [preset])
  const { data: d, error } = useLoad<Data>(`/admin/platform?from=${from}&to=${to}${by !== 'auto' ? `&by=${by}` : ''}${city ? `&city_id=${city}` : ''}`)

  return (
    <>
      <PageHead title="Universal dashboard" subtitle={`Rides, Kaon food, Pabakal, riders, stores, ads and safety · ${d?.scope.city?.name ?? 'all cities'}`} />
      <RangeBar preset={preset} setPreset={setPreset} by={by} setBy={setBy} from={from} to={to}>
        {d && d.scope.cities.length > 1 && (
          <select aria-label="City" className="c-field w-auto min-w-[180px]" value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">All cities</option>
            {d.scope.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
      </RangeBar>
      <ErrorNote error={error} />
      {!d ? <Loading /> : <Body d={d} />}
    </>
  )
}

function Body({ d }: { d: Data }) {
  const p = d.period, q = d.previous, n = d.now, a = d.attention
  const todo = [
    { k: 'SOS alerts open', v: n.sos_open, to: '/admin/sos', urgent: true },
    { k: 'Orders waiting for a rider', v: n.orders_waiting_rider, to: '/admin/food-orders', urgent: true },
    { k: 'Driver applications (CTRAMO reviews)', v: a.driver_applications, to: '/admin/drivers' },
    { k: 'Rider applications (group owners review)', v: a.rider_applications, to: '/admin/riders' },
    { k: 'Safety reports', v: a.safety_reports, to: '/admin/moderation' },
    { k: 'Permits expiring in 30 days', v: a.expiring_permits, to: '/admin/drivers' },
    { k: 'Ads waiting for your approval', v: a.ads_in_review, to: '/admin/ads', urgent: true },
    { k: 'Running ads not yet paid', v: a.ads_unpaid, to: '/admin/ads' },
  ].filter((t) => t.v > 0)

  return (
    <>
      {/* Right now */}
      <section aria-label="Right now" className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-console-line px-4 py-3 text-sm">
        <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-eyebrow text-console-mute"><span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden />Right now</span>
        <Now k="Trips in progress" v={n.trips_active} />
        <Now k="Drivers online" v={n.drivers_online} />
        <Now k="Riders online" v={n.riders_online} />
        <Now k="Food orders open" v={n.orders_open} />
        <Now k="Stores open" v={n.stores_open} />
      </section>

      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Kpi label="Tricycle trips completed" v={p.trips.toLocaleString()} now={p.trips} before={q.trips} sub={`${p.trips_lost} cancelled or unanswered`} />
            <Kpi label="Fares (estimated)" v={money(p.fares)} now={p.fares} before={q.fares} sub="paid in cash to drivers" />
            <Kpi label="Food and Pabakal delivered" v={p.orders_delivered.toLocaleString()} now={p.orders_delivered} before={q.orders_delivered} sub={`${p.kaon} Kaon · ${p.pabakal} Pabakal · ${p.orders_failed} failed`} />
            <Kpi label="Food and goods sales" v={money(p.gmv)} now={p.gmv} before={q.gmv} sub="what customers paid for items" />
            <Kpi label="Delivery fees to riders" v={money(p.courier_fees)} now={p.courier_fees} before={q.courier_fees} sub={<Link to="/admin/delivery" className="text-console-link hover:underline">By rider and group →</Link>} />
            <Kpi label="Ad revenue (paid)" v={money(p.ad_revenue)} now={p.ad_revenue} before={q.ad_revenue} sub={`${d.people.ads_running} ads running`} />
          </div>
          <div className="mt-4">
            <BarChart title={d.range.by === 'day' ? 'daily' : d.range.by === 'week' ? 'weekly' : 'monthly'} series={d.series}
              metrics={[{ k: 'trips', label: 'Trips' }, { k: 'orders', label: 'Deliveries' }, { k: 'gmv', label: 'Food sales', money: true }, { k: 'courier_fees', label: 'Rider fees', money: true }, { k: 'fares', label: 'Fares', money: true }]}
              extra={(r) => `${r.trips} trips · ${r.orders} deliveries`} />
          </div>
        </div>

        <aside className="space-y-4">
          <section className="c-panel p-4">
            <h2 className="font-semibold text-white">Needs attention</h2>
            {todo.length ? (
              <ul className="mt-2 divide-y divide-console-line text-sm">
                {todo.map((t) => (
                  <li key={t.k}><Link to={t.to} className="flex items-center justify-between gap-2 py-2 hover:text-white">
                    <span>{t.k}</span><span className={`rounded-full px-2 text-xs font-semibold leading-5 tabular-nums ${t.urgent ? 'bg-sos text-white' : 'bg-console-panel2 text-white'}`}>{t.v}</span>
                  </Link></li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-console-mute">All clear. Nothing is waiting.</p>}
          </section>
          <section className="c-panel p-4">
            <h2 className="font-semibold text-white">Accounts</h2>
            <dl className="mt-2 space-y-1.5 text-sm">
              <Row k="Passengers" v={d.people.passengers} sub={d.people.passengers_new ? `+${d.people.passengers_new} new` : undefined} />
              <Row k="Tricycle drivers" v={d.people.drivers} />
              <Row k="Delivery riders" v={d.people.riders} sub={`${d.people.rider_groups} groups`} />
              <Row k="Stores and stalls" v={d.people.stores} sub={d.people.stores_new ? `+${d.people.stores_new} new` : undefined} />
              <Row k="Staff accounts" v={d.people.staff} />
            </dl>
            <div className="mt-3 grid gap-1.5 border-t border-console-line pt-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-eyebrow text-console-mute">Create</p>
              <Link className="text-console-link hover:underline" to="/admin/merchants">Store or stall owner account →</Link>
              <Link className="text-console-link hover:underline" to="/admin/riders">Rider group and its owner →</Link>
              <Link className="text-console-link hover:underline" to="/admin/team">Staff account (any role) →</Link>
              <Link className="text-console-link hover:underline" to="/admin/settings">City settings →</Link>
            </div>
          </section>
        </aside>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Ranked title="Top stores by sales" rows={d.top_stores.map((s) => ({ id: s.id, name: s.name, color: s.color, value: s.sales, sub: `${s.orders} orders` }))} link="/admin/merchants" />
        <Ranked title="Rider groups by fees earned" rows={d.top_groups.map((g) => ({ id: g.id, name: g.name, color: g.color, value: g.fees, sub: `${g.jobs} deliveries` }))} link="/admin/delivery" />
      </div>

      <AdsBilling ads={d.ads} />
      <AllTools />

      {d.cities.length > 1 && (
        <section className="mt-4 c-panel overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="text-left text-xs text-console-mute">
              <th className="px-3 py-2.5 font-medium">City</th><th className="px-3 text-right font-medium">Trips</th><th className="px-3 text-right font-medium">Fares</th>
              <th className="px-3 text-right font-medium">Deliveries</th><th className="px-3 text-right font-medium">Food sales</th><th className="px-3 text-right font-medium">Rider fees</th>
              <th className="px-3 text-right font-medium">Online now</th><th className="px-3 text-right font-medium">SOS open</th>
            </tr></thead>
            <tbody>{d.cities.map((c) => (
              <tr key={c.id}>
                <td className="c-td font-semibold text-white">{c.name}</td><td className="c-td text-right tabular-nums">{c.trips}</td><td className="c-td text-right tabular-nums">{money(c.fares)}</td>
                <td className="c-td text-right tabular-nums">{c.orders}</td><td className="c-td text-right tabular-nums">{money(c.gmv)}</td><td className="c-td text-right tabular-nums">{money(c.courier_fees)}</td>
                <td className="c-td text-right tabular-nums">{c.drivers_online} drivers · {c.riders_online} riders</td>
                <td className={`c-td text-right tabular-nums ${c.sos_open ? 'font-semibold text-red-300' : ''}`}>{c.sos_open}</td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </>
  )
}

/** Ads and billing: what was sold, collected and owed in the period, who still owes, and the rate card. */
function AdsBilling({ ads }: { ads: Data['ads'] }) {
  const max = Math.max(1, ...ads.by_type.map((t) => t.billed))
  return (
    <section className="mt-4 c-panel p-4" aria-labelledby="ads-h">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="ads-h" className="font-semibold text-white">Ads and billing</h2>
        <span className="flex gap-3 text-xs"><Link to="/admin/ads" className="text-console-link hover:underline">Manage ads and approvals →</Link></span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Fig k="Billed this period" v={money(ads.billed)} />
        <Fig k="Collected this period" v={money(ads.collected)} />
        <Fig k="Still owed (all)" v={money(ads.outstanding)} warn={ads.outstanding > 0} />
        <Fig k="Waiting for approval" v={String(ads.in_review)} warn={ads.in_review > 0} />
        <Fig k="Live now" v={String(ads.live.all + ads.live.home + ads.live.food)} sub={`${ads.live.all} both · ${ads.live.home} home · ${ads.live.food} Kaon`} />
      </dl>
      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_1fr_1.4fr]">
        <div>
          <h3 className="text-sm font-semibold text-white">Billed by advertiser type</h3>
          <ul className="mt-2 space-y-2.5">
            {ads.by_type.map((t) => (
              <li key={t.type}>
                <div className="flex justify-between gap-2 text-sm"><span>{t.label}</span><span className="font-semibold tabular-nums text-white">{money(t.billed)}</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-console-panel2"><div className="h-full rounded-full" style={{ width: `${(t.billed / max) * 100}%`, background: BAR }} /></div>
                <p className="mt-0.5 text-xs text-console-mute tabular-nums">{t.ads} ads · {money(t.paid)} paid</p>
              </li>
            ))}
            {!ads.by_type.length && <li className="text-sm text-console-mute">No ads sold in this period.</li>}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-white">Who still owes</h3>
          <ul className="mt-2 divide-y divide-console-line text-sm">
            {ads.owing.map((o) => (
              <li key={o.advertiser} className="flex items-baseline justify-between gap-2 py-1.5">
                <span className="min-w-0"><span className="block truncate text-white">{o.advertiser}</span><span className="text-xs text-console-mute">{o.ads} ad{o.ads > 1 ? 's' : ''} · since {o.since.slice(0, 10)}</span></span>
                <span className="font-semibold tabular-nums text-amber-300">{money(o.due)}</span>
              </li>
            ))}
            {!ads.owing.length && <li className="py-1.5 text-console-mute">Everyone has paid.</li>}
          </ul>
        </div>
        <div>
          <div className="flex items-baseline justify-between"><h3 className="text-sm font-semibold text-white">Rate card{ads.rate_city && <span className="font-normal text-console-mute"> · {ads.rate_city.name}</span>}</h3>
            <Link to="/admin/ads" state={{ rates: true }} className="text-xs text-console-link hover:underline">Change prices →</Link></div>
          <div className="mt-2"><RateCard rates={ads.rates} types={ads.types} placements={ads.placements} editable={false} compact /></div>
        </div>
      </div>
    </section>
  )
}

const Fig = ({ k, v, sub, warn }: { k: string; v: string; sub?: string; warn?: boolean }) => (
  <div className="rounded-xl border border-console-line px-3 py-2.5"><dt className="text-xs text-console-mute">{k}</dt><dd className={`mt-0.5 text-xl font-bold tabular-nums ${warn ? 'text-amber-300' : 'text-white'}`}>{v}</dd>{sub && <p className="text-[11px] text-console-mute">{sub}</p>}</div>
)

const Now = ({ k, v }: { k: string; v: number }) => <span className="text-console-mute">{k} <b className="ml-1 font-semibold tabular-nums text-white">{v}</b></span>
const Row = ({ k, v, sub }: { k: string; v: number; sub?: string }) => (
  <div className="flex items-baseline justify-between gap-2"><dt className="text-console-mute">{k}</dt><dd className="tabular-nums"><b className="font-semibold text-white">{v.toLocaleString()}</b>{sub && <span className="ml-1.5 text-xs text-console-mute">{sub}</span>}</dd></div>
)

function Kpi({ label, v, now, before, sub }: { label: string; v: string; now: number; before: number; sub?: React.ReactNode }) {
  return (
    <div className="c-panel p-4">
      <p className="text-xs text-console-mute">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-white">{v}</p>
      <p className="mt-1 text-xs text-console-mute"><Delta now={now} before={before} />{before > 0 && ' vs previous period'}</p>
      {sub && <p className="text-xs text-console-mute">{sub}</p>}
    </div>
  )
}

function Ranked({ title, rows, link }: { title: string; rows: { id: number; name: string; color: string; value: number; sub: string }[]; link: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <section className="c-panel p-4">
      <div className="flex items-baseline justify-between"><h2 className="font-semibold text-white">{title}</h2><Link to={link} className="text-xs text-console-link hover:underline">Open →</Link></div>
      <ul className="mt-3 space-y-3">
        {rows.map((r) => (
          <li key={r.id}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.color }} aria-hidden /><span className="truncate text-white">{r.name}</span></span>
              <span className="shrink-0 font-semibold tabular-nums text-white">{money(r.value)}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-console-panel2"><div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: BAR }} /></div>
            <p className="mt-0.5 text-xs text-console-mute tabular-nums">{r.sub}</p>
          </li>
        ))}
        {!rows.length && <li className="text-sm text-console-mute">Nothing in this period.</li>}
      </ul>
    </section>
  )
}

/** Every console page in one place, by section: nothing is more than one click from here. */
function AllTools() {
  const staff = useStaff()
  const items = NAV.filter((n) => n.to !== 'platform' && n.group !== 'My group' && can(staff, n.perm))
  const groups = [...new Set(items.map((n) => n.group))]
  return (
    <section className="mt-4 c-panel p-4" aria-labelledby="tools-h">
      <h2 id="tools-h" className="font-semibold text-white">Go to</h2>
      <div className="mt-3 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {groups.map((g) => (
          <div key={g}>
            <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-eyebrow text-console-mute">{g}</p>
            <ul className="space-y-0.5">
              {items.filter((n) => n.group === g).map((n) => {
                const Icon = n.icon
                return <li key={n.to}><Link to={`/admin/${n.to}`} className="flex items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-sm text-console-text hover:bg-console-panel2 hover:text-white"><span className="grid h-7 w-7 place-items-center rounded-lg bg-console-panel2 text-emerald-300"><Icon size={15} /></span>{n.label}</Link></li>
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}
