import { useState, type FormEvent } from 'react'
import { act, apost, change, ErrorNote, Loading, PageHead, Pill, Stat, swap, useLoad, usePatch, toast } from './aui'
import DataTable, { type Col } from './DataTable'

type Service = 'store' | 'pabakal' | 'padala'
type LPromo = {
  id: number; code: string; title: string; summary: string; discount_type: 'percent' | 'fixed'; value: number; max_discount: number | null
  min_order: number; max_order: number | null; services: Service[] | null; auto_apply: boolean; first_order_only: boolean
  per_user: number; max_uses: number | null; uses_count: number; delivered_uses: number; budget: number | null; given_total: number; budget_left: number | null
  starts_at: string | null; ends_at: string | null; active: boolean; live: boolean
}
type Data = {
  city: { id: number; name: string }; cities: { id: number; name: string }[]; enabled: boolean; promos: LPromo[]
  payouts: { owed: number; owed_count: number; paid: number; paid_count: number; by_fees: number }
}
type Payout = { id: number; reference: string; type: Service; payee_type: 'rider' | 'driver'; payee: string; amount: number; used_for_fees: number; left: number; status: 'owed' | 'paid'; promo: string | null; at: string; paid_at: string | null; payment_ref: string | null; payee_week: number }

const SERVICES: [Service, string][] = [['store', 'Kaon (food)'], ['pabakal', 'Pabakal'], ['padala', 'Padala']]
const money = (n: number) => `₱${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const localInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
const servicesOf = (p: LPromo) => (p.services ?? SERVICES.map((s) => s[0])).map((s) => SERVICES.find((x) => x[0] === s)?.[1]).join(', ')
const promoStatus = (p: LPromo) => (p.live ? 'Live' : p.active ? (p.budget_left === 0 ? 'Budget used up' : 'Not live') : 'Off')
const inDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString()

type Form = {
  title: string; code: string; kind: 'free' | 'percent' | 'fixed'; value: string; max_discount: string; min_order: string; max_order: string
  services: Service[]; auto_apply: boolean; first_order_only: boolean; per_user: string; max_uses: string; budget: string; starts_at: string; ends_at: string
}
const TEMPLATES: { name: string; hint: string; form: Form }[] = [
  { name: 'First order free delivery', hint: 'New customers pay no delivery fee on their first order. Applied by itself.',
    form: { title: 'Free delivery on your first order', code: '', kind: 'free', value: '100', max_discount: '60', min_order: '', max_order: '', services: ['store', 'pabakal', 'padala'],
      auto_apply: true, first_order_only: true, per_user: '1', max_uses: '', budget: '5000', starts_at: '', ends_at: localInput(inDays(30)) } },
  { name: 'Free delivery up to ₱250', hint: 'Free delivery on food orders of ₱250 or less, for a limited time.',
    form: { title: 'Free delivery on orders up to ₱250', code: '', kind: 'free', value: '100', max_discount: '50', min_order: '', max_order: '250', services: ['store'],
      auto_apply: true, first_order_only: false, per_user: '2', max_uses: '', budget: '3000', starts_at: '', ends_at: localInput(inDays(7)) } },
  { name: 'Promo code', hint: 'A code you announce (Facebook, posters). Customers type it.',
    form: { title: '₱20 off delivery', code: '', kind: 'fixed', value: '20', max_discount: '', min_order: '100', max_order: '', services: ['store', 'pabakal', 'padala'],
      auto_apply: false, first_order_only: false, per_user: '1', max_uses: '200', budget: '4000', starts_at: '', ends_at: localInput(inDays(14)) } },
]
const fromPromo = (p: LPromo): Form => ({
  title: p.title, code: p.code, kind: p.discount_type === 'percent' && p.value >= 100 ? 'free' : p.discount_type, value: String(p.value),
  max_discount: p.max_discount ? String(p.max_discount) : '', min_order: p.min_order ? String(p.min_order) : '', max_order: p.max_order ? String(p.max_order) : '',
  services: p.services ?? ['store', 'pabakal', 'padala'], auto_apply: p.auto_apply, first_order_only: p.first_order_only, per_user: String(p.per_user),
  max_uses: p.max_uses ? String(p.max_uses) : '', budget: p.budget ? String(p.budget) : '', starts_at: localInput(p.starts_at), ends_at: localInput(p.ends_at),
})

/**
 * Super admin: promos LazeePH runs and pays for, always on the delivery fee (e.g. free delivery on a first order).
 * The customer pays the rider less cash; LazeePH owes the rider the difference (Payouts below).
 */
export default function LazeePromos() {
  const [cityId, setCityId] = useState<number | null>(null)
  const q = cityId ? `?city_id=${cityId}` : ''
  const { data, error, reload, setData } = useLoad<Data>(`/admin/platform-promos${q}`)
  const [edit, setEdit] = useState<{ promo: LPromo | null; form: Form } | null>(null)
  const [pick, setPick] = useState(false)
  if (!data) return error ? <ErrorNote error={error} /> : <Loading />
  const city = data.city.id

  const toggle = async (p: LPromo) => {
    if (p.active && !confirm(`Switch off “${p.title}”? Orders already placed keep their discount.`)) return
    void act(() => apost(`/admin/platform-promos/${p.id}?city_id=${city}`, { active: !p.active }, 'PATCH'), { done: p.active ? `“${p.title}” switched off` : `“${p.title}” switched on`, after: reload,
      apply: () => change(setData, (d) => ({ ...d, promos: swap(d.promos, p.id, { active: !p.active, ...(p.active ? { live: false } : {}) } as Partial<LPromo>) })) })
  }
  const live = data.promos.filter((p) => p.live)
  const given = data.promos.reduce((s, p) => s + p.given_total, 0)

  const promoCols: Col<LPromo>[] = [
    { key: 'promo', label: 'Promo', sort: (p) => p.title, text: (p) => `${p.title} ${p.code}`,
      render: (p) => <><p className="font-semibold text-white">{p.title}</p><p className="font-mono text-xs text-console-mute">{p.auto_apply ? 'Applied by itself' : p.code}</p></> },
    { key: 'discount', label: 'Discount', className: 'max-w-[220px]', text: (p) => p.summary, render: (p) => p.summary },
    { key: 'for', label: 'For', className: 'text-xs', sort: servicesOf, render: servicesOf },
    { key: 'used', label: 'Used', className: 'tabular-nums', sort: (p) => p.uses_count,
      render: (p) => <>{p.uses_count}{p.max_uses ? ` / ${p.max_uses}` : ''}<p className="text-xs text-console-mute">{p.delivered_uses} delivered</p></> },
    { key: 'budget', label: 'Budget', className: 'tabular-nums', sort: (p) => p.given_total, render: (p) => {
      const pct = p.budget ? Math.min(100, Math.round((p.given_total / p.budget) * 100)) : 0
      return <>{money(p.given_total)}{p.budget ? <span className="text-console-mute"> / {money(p.budget)}</span> : null}
        {p.budget ? <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-console-line"><div className={`h-full ${pct >= 90 ? 'bg-red-400' : 'bg-emerald-400'}`} style={{ width: `${pct}%` }} /></div> : null}</>
    } },
    { key: 'dates', label: 'Dates', className: 'text-xs', sort: (p) => p.ends_at ?? '9999',
      render: (p) => <>{p.starts_at ? <>From {when(p.starts_at)}<br /></> : null}{p.ends_at ? `Until ${when(p.ends_at)}` : 'No end date'}</> },
    { key: 'status', label: 'Status', sort: promoStatus, render: (p) => <Pill tone={p.live ? 'green' : p.active ? 'amber' : 'slate'}>{promoStatus(p)}</Pill> },
    { key: 'act', label: '', align: 'right', className: 'whitespace-nowrap', render: (p) => <>
      <button className="c-btn-ghost" onClick={() => setEdit({ promo: p, form: fromPromo(p) })}>Edit</button>
      <button className="c-btn-ghost" onClick={() => toggle(p)}>{p.active ? 'Switch off' : 'Switch on'}</button>
    </> },
  ]

  return (
    <div className="space-y-6">
      <PageHead title="LazeePH promos" subtitle="Promos LazeePH pays for, on the delivery fee. Customers pay the rider less cash and LazeePH pays the rider back. Every promo has a budget, so the cost can't run over."
        actions={<>
          {data.cities.length > 1 && (
            <select className="c-field w-auto" value={city} onChange={(e) => setCityId(Number(e.target.value))} aria-label="City">
              {data.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <button className="c-btn-primary" onClick={() => setPick(true)}>New promo</button>
        </>} />
      {!data.enabled && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">Promos are switched off in {data.city.name}'s City settings, so none of these apply right now.</p>}
      

      <section className="grid gap-3 sm:grid-cols-4">
        <Stat label="Live now" value={live.length} sub={`${data.promos.length} in total`} />
        <Stat label="Given to customers" value={money(given)} sub="orders not cancelled" />
        <Stat label="Still owed to riders" value={money(data.payouts.owed)} sub={`${data.payouts.owed_count} orders not fully paid back`} />
        <Stat label="Paid back" value={money(data.payouts.paid)} sub={`${money(data.payouts.by_fees)} of it by covering job fees`} />
      </section>

      {pick && (
        <section className="c-panel space-y-3 p-4">
          <h2 className="font-semibold text-white">Start from</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {TEMPLATES.map((t) => (
              <button key={t.name} className="rounded-xl border border-console-line p-3 text-left hover:border-console-mute/60" onClick={() => { setPick(false); setEdit({ promo: null, form: { ...t.form } }) }}>
                <p className="font-semibold text-white">{t.name}</p><p className="mt-1 text-xs text-console-mute">{t.hint}</p>
              </button>
            ))}
          </div>
          <button className="c-btn-ghost" onClick={() => setPick(false)}>Cancel</button>
        </section>
      )}
      {edit && <Editor city={city} promo={edit.promo} init={edit.form} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload() }} />}

      <DataTable<LPromo> title="Promos" rows={data.promos} rowKey={(p) => p.id} columns={promoCols} searchPlaceholder="Search promo, code, service" />

      <Payouts city={city} onChange={reload} />
    </div>
  )
}

function Editor({ city, promo, init, onClose, onSaved }: { city: number; promo: LPromo | null; init: Form; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Form>(init)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }))
  const num = (s: string) => (s.trim() === '' ? null : Number(s))

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!f.services.length) { setErr('Pick at least one service.'); return }
    setBusy(true); setErr(null)
    const body = {
      title: f.title.trim(), code: f.code.trim() || null,
      discount_type: f.kind === 'fixed' ? 'fixed' : 'percent', value: f.kind === 'free' ? 100 : Number(f.value),
      max_discount: f.kind === 'fixed' ? null : num(f.max_discount), min_order: num(f.min_order) ?? 0, max_order: num(f.max_order), services: f.services,
      auto_apply: f.auto_apply, first_order_only: f.first_order_only, per_user: Number(f.per_user) || 1, max_uses: num(f.max_uses), budget: Number(f.budget),
      starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : null, ends_at: f.ends_at ? new Date(f.ends_at).toISOString() : null,
    }
    try {
      if (promo) await apost(`/admin/platform-promos/${promo.id}?city_id=${city}`, body, 'PATCH')
      else await apost(`/admin/platform-promos?city_id=${city}`, { ...body, active: true })
      toast.ok(promo ? 'Promo saved' : 'Promo created and switched on'); onSaved()
    } catch (x: any) { setErr(x.message) } finally { setBusy(false) }
  }
  const lbl = 'text-xs text-console-mute'
  return (
    <form onSubmit={save} className="c-panel space-y-4 p-4">
      <h2 className="font-semibold text-white">{promo ? 'Edit promo' : 'New LazeePH promo'}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={lbl}>Title customers see
          <input className="c-field mt-1" required minLength={3} maxLength={80} value={f.title} onChange={(e) => set('title', e.target.value)} />
        </label>
        <label className={lbl}>Code (optional; blank makes one)
          <input className="c-field mt-1 font-mono uppercase" maxLength={16} pattern="[A-Za-z0-9-]{4,16}" value={f.code} onChange={(e) => set('code', e.target.value.replace(/[^A-Za-z0-9-]/g, ''))} placeholder="e.g. FIRSTFREE" />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <label className={lbl}>Discount on the delivery fee
          <select className="c-field mt-1" value={f.kind} onChange={(e) => set('kind', e.target.value as Form['kind'])}>
            <option value="free">Free delivery</option><option value="percent">Percent off</option><option value="fixed">Pesos off</option>
          </select>
        </label>
        {f.kind !== 'free' && (
          <label className={lbl}>{f.kind === 'percent' ? 'Percent (1–100)' : 'Pesos off'}
            <input className="c-field mt-1" type="number" required min={1} max={f.kind === 'percent' ? 100 : 1000} step="0.01" value={f.value} onChange={(e) => set('value', e.target.value)} />
          </label>
        )}
        {f.kind !== 'fixed' && (
          <label className={lbl}>Most off per order (₱)
            <input className="c-field mt-1" type="number" min={1} max={1000} step="1" value={f.max_discount} onChange={(e) => set('max_discount', e.target.value)} placeholder="No cap" />
          </label>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <label className={lbl}>Minimum order (₱)
          <input className="c-field mt-1" type="number" min={0} step="1" value={f.min_order} onChange={(e) => set('min_order', e.target.value)} placeholder="None" />
        </label>
        <label className={lbl}>Orders up to (₱)
          <input className="c-field mt-1" type="number" min={1} step="1" value={f.max_order} onChange={(e) => set('max_order', e.target.value)} placeholder="No limit" />
        </label>
        <label className={lbl}>Uses per customer
          <input className="c-field mt-1" type="number" min={1} max={10} disabled={f.first_order_only} value={f.first_order_only ? '1' : f.per_user} onChange={(e) => set('per_user', e.target.value)} />
        </label>
        <label className={lbl}>Total uses (all customers)
          <input className="c-field mt-1" type="number" min={1} value={f.max_uses} onChange={(e) => set('max_uses', e.target.value)} placeholder="No limit" />
        </label>
      </div>
      <p className="-mt-2 text-xs text-console-mute">The order amount is the food or goods, before the delivery fee. Padala has no goods, so the amount limits don't block it.</p>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className={lbl}>Budget: the most LazeePH pays in total (₱)
          <input className="c-field mt-1" type="number" required min={1} step="1" value={f.budget} onChange={(e) => set('budget', e.target.value)} />
        </label>
        <label className={lbl}>Starts
          <input className="c-field mt-1" type="datetime-local" value={f.starts_at} onChange={(e) => set('starts_at', e.target.value)} />
          <span className="mt-1 block">Blank: now.</span>
        </label>
        <label className={lbl}>Ends
          <input className="c-field mt-1" type="datetime-local" value={f.ends_at} onChange={(e) => set('ends_at', e.target.value)} />
          <span className="mt-1 block">Blank: until switched off or the budget runs out.</span>
        </label>
      </div>

      <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-console-text">
        <legend className={`${lbl} mb-1`}>For</legend>
        {SERVICES.map(([s, name]) => (
          <label key={s} className="flex items-center gap-2"><input type="checkbox" checked={f.services.includes(s)}
            onChange={(e) => set('services', e.target.checked ? [...f.services, s] : f.services.filter((x) => x !== s))} />{name}</label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-console-text">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.auto_apply} onChange={(e) => set('auto_apply', e.target.checked)} />Apply by itself (no code to type)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.first_order_only} onChange={(e) => set('first_order_only', e.target.checked)} />First order only (one per phone number, even after deleting the account)</label>
      </div>

      <div className="flex gap-2">
        <button className="c-btn-primary" disabled={busy}>{busy ? 'Saving...' : promo ? 'Save' : 'Create and switch on'}</button>
        <button type="button" className="c-btn-ghost" onClick={onClose}>Cancel</button>
      </div>
      <ErrorNote error={err} />
    </form>
  )
}

const PAYOUT_TABS = [['owed', 'To pay'], ['paid', 'Paid'], ['', 'All']] as const

function Payouts({ city, onChange }: { city: number; onChange: () => void }) {
  const [status, setStatus] = useState<'owed' | 'paid' | ''>('owed')
  const [n, setN] = useState(0)
  const rows = usePatch<Payout>((p) => p.id)
  const pay = async (p: Payout) => {
    const ref = prompt(`Paid the ${money(p.left)} left to ${p.payee} in cash for ${p.reference}? Receipt or GCash reference (optional):`)
    if (ref === null) return
    void act(() => apost(`/admin/promo-payouts/${p.id}/paid`, { payment_ref: ref.trim() || null }), { done: `Paid back ${money(p.left)} to ${p.payee}`,
      apply: () => rows.set(p, { status: 'paid' } as Partial<Payout>), after: () => { setN((x) => x + 1); onChange() } })
  }
  const cols: Col<Payout>[] = [
    { key: 'date', label: 'Delivered', sort: true, className: 'text-xs', render: (p) => when(p.at) },
    { key: 'order', label: 'Order', className: 'font-mono text-xs', render: (p) => p.reference },
    { key: 'payee', label: 'Paid to', sort: true, render: (p) => <>{p.payee}<p className="text-xs text-console-mute">{p.payee_type === 'rider' ? 'Rider' : 'Tricycle driver'} · <span className={p.payee_week >= 10 ? 'font-semibold text-amber-300' : ''} title="LazeePH-promo jobs in the last 7 days">{p.payee_week} promo jobs in 7 days</span></p></> },
    { key: 'promo', label: 'Promo', className: 'text-xs', render: (p) => p.promo },
    { key: 'amount', label: 'Amount', sort: true, className: 'tabular-nums', render: (p) => <><span className="font-semibold text-white">{money(p.amount)}</span>{p.used_for_fees > 0 && <p className="text-xs text-console-mute">{money(p.used_for_fees)} covered fees{p.status === 'owed' ? ` · ${money(p.left)} left` : ''}</p>}</> },
    { key: 'status', label: 'Status', sort: true, render: (p) => p.status === 'paid' ? <><Pill tone="green">Paid back</Pill>{p.payment_ref && <p className="mt-1 text-xs text-console-mute">{p.payment_ref}</p>}</> : <Pill tone="amber">To pay</Pill> },
    { key: 'act', label: '', align: 'right', render: (p) => p.status === 'owed' && <button className="c-btn-ghost" onClick={() => pay(p)}>Paid {money(p.left)} in cash</button> },
  ]
  return (
    <section className="space-y-2">
      <p className="text-sm text-console-mute">One line per delivered order with a LazeePH promo. A rider who pays their own fees is paid back by having their next job fees covered, so the line clears by itself. Tricycle drivers are paid in cash: pay them, then mark it paid. Many promo jobs for one rider in a week can mean they order to themselves; check before paying.</p>
      
      <DataTable<Payout> title="Paying riders back" source={`/admin/promo-payouts?city_id=${city}${status ? `&status=${status}` : ''}`} reloadKey={n} patch={rows.view}
        rowKey={(p) => p.id} columns={cols} defaultSort={{ k: 'date', dir: 'desc' }} searchPlaceholder="Payee name or exact order number"
        filters={<div className="flex gap-1">{PAYOUT_TABS.map(([v, l]) => <button key={v} className={`c-tab ${status === v ? 'c-tab-on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}</div>} />
    </section>
  )
}
