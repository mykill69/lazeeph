import { useCallback, useEffect, useState } from 'react'
import { api, type Scope } from '../lib/api'
import { dateTime, peso } from '../lib/format'
import type { Promo } from '../lib/food'
import { IconGift, IconPlus, IconTag } from './icons'
import { Banner, Modal, Spinner } from './ui'

type Limits = { max_active_per_owner: number; max_percent: number; max_fixed: number }

/** Class names for the light owner apps and the dark admin console. */
const THEMES = {
  light: { card: 'rounded-2xl bg-white p-4 shadow-card', mute: 'text-ink-3', body: 'text-ink-2', strong: '', primary: 'btn-brand', ghost: 'btn-quiet', small: 'btn-quiet btn-sm', field: 'field', label: 'label', seg: 'bg-paper', segOn: 'bg-white text-ink shadow-sm', empty: 'rounded-2xl bg-white px-4 py-6 text-center text-sm text-ink-3 shadow-card', note: 'rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-900' },
  console: { card: 'c-panel p-4', mute: 'text-console-mute', body: 'text-console-text', strong: 'text-white', primary: 'c-btn-primary', ghost: 'c-btn-ghost', small: 'c-btn-ghost', field: 'c-field', label: 'mb-1 block text-sm text-console-mute', seg: 'bg-console-panel2', segOn: 'bg-console-line text-white', empty: 'c-panel px-4 py-6 text-center text-sm text-console-mute', note: 'rounded-xl bg-violet-400/10 px-3 py-2 text-sm text-violet-200' },
}
type Theme = typeof THEMES.light

/**
 * Promos run (and paid for) by a store or a rider group. Store promos take money off the food; rider-group promos
 * take it off the delivery fee. A referral reward gives a friend's first order a discount and the friend who
 * shared the code a voucher. The server enforces the caps; the Business office can switch any promo off.
 */
export default function PromoManager({ path, scope, owner, dark = false }: { path: string; scope: Scope; owner: 'store' | 'group'; dark?: boolean }) {
  const t = dark ? THEMES.console : THEMES.light
  const [data, setData] = useState<{ promos: Promo[]; limits: Limits } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [edit, setEdit] = useState<Promo | 'new-code' | 'new-referral' | null>(null)
  const load = useCallback(() => api<{ promos: Promo[]; limits: Limits }>(path, { scope }).then(setData).catch((e) => setErr(e.message)), [path, scope])
  useEffect(() => { load() }, [load])

  const toggle = async (p: Promo) => {
    try { await api(`${path}/${p.id}`, { method: 'PATCH', scope, body: { active: !p.active } }); load() } catch (e: any) { setErr(e.message) }
  }
  if (!data) return err ? <Banner tone="error">{err}</Banner> : <div className="grid place-items-center py-10"><Spinner className="h-5 w-5 text-ink-3" /></div>
  const hasReferral = data.promos.some((p) => p.kind === 'referral')
  const on = (owner === 'store' ? 'the food' : 'the delivery fee')

  return (
    <div className="space-y-4">
      <p className={`text-sm ${t.mute}`}>Discounts come off {on} and are paid by {owner === 'store' ? 'your store' : 'your group'}. Up to {data.limits.max_active_per_owner} at once, {data.limits.max_percent}% or {peso(data.limits.max_fixed)} off at most.</p>
      {err && <Banner tone="error">{err}</Banner>}
      <div className="flex flex-wrap gap-2">
        <button className={t.primary} onClick={() => setEdit('new-code')}><IconPlus size={18} />New promo code</button>
        {!hasReferral && <button className={t.ghost} onClick={() => setEdit('new-referral')}><IconGift size={18} />Referral reward</button>}
      </div>
      {!data.promos.length ? <p className={t.empty}>No promos yet.</p> : (
        <ul className="space-y-2.5">
          {data.promos.map((p) => (
            <li key={p.id} className={`${t.card} ${p.active ? '' : 'opacity-70'}`}>
              <div className="flex items-start gap-3">
                <span className={`icon-tile h-10 w-10 ${p.kind === 'referral' ? 'bg-violet-50 text-violet-700' : 'bg-emerald-50 text-emerald-700'}`}>{p.kind === 'referral' ? <IconGift size={20} /> : <IconTag size={20} />}</span>
                <div className="min-w-0 flex-1">
                  <p className={`font-semibold ${t.strong}`}>{p.title}</p>
                  <p className={`text-sm ${t.body}`}>{p.summary}{p.kind === 'referral' && p.reward_value ? ` · referrer gets ${peso(p.reward_value)}` : ''}</p>
                  <p className={`mt-0.5 text-xs ${t.mute}`}>
                    {p.kind === 'code' && p.code && <span className={`mr-2 font-mono font-bold ${t.body}`}>{p.code}</span>}
                    Used {p.uses_count ?? 0}{p.max_uses ? ` of ${p.max_uses}` : ''} · {p.new_customers_only ? 'new customers' : 'everyone'}{p.ends_at ? ` · until ${dateTime(p.ends_at)}` : ''}
                  </p>
                  {p.suspended_note && <p className="mt-1.5 text-xs font-semibold text-sos">Switched off by the Business office: {p.suspended_note}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${p.live ? 'bg-emerald-100 text-emerald-800' : dark ? 'bg-console-panel2 text-console-mute' : 'bg-paper text-ink-3'}`}>{p.live ? 'Live' : p.active ? 'Not live' : 'Off'}</span>
              </div>
              <div className="mt-3 flex gap-2">
                <button className={t.small} onClick={() => setEdit(p)}>Edit</button>
                {!p.suspended_note && <button className={t.small} onClick={() => toggle(p)}>{p.active ? 'Switch off' : 'Switch on'}</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {edit && <PromoEditor path={path} scope={scope} promo={typeof edit === 'string' ? null : edit} kind={typeof edit === 'string' ? (edit === 'new-referral' ? 'referral' : 'code') : edit.kind as 'code' | 'referral'}
        limits={data.limits} t={t} dark={dark} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </div>
  )
}

function PromoEditor({ path, scope, promo, kind, limits, t, dark, onClose, onSaved }: { path: string; scope: Scope; promo: Promo | null; kind: 'code' | 'referral'; limits: Limits; t: Theme; dark: boolean; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState<'percent' | 'fixed'>(promo?.discount_type ?? 'percent')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const ref = kind === 'referral'
  const local = (iso: string | null | undefined) => iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null); setBusy(true)
    const f = new FormData(e.currentTarget)
    const num = (k: string) => (f.get(k) ? Number(f.get(k)) : null)
    const ends = f.get('ends_at') as string
    const body: Record<string, unknown> = {
      title: f.get('title'), discount_type: type, value: num('value'), max_discount: type === 'percent' ? num('max_discount') : null,
      min_order: num('min_order') ?? 0, max_uses: num('max_uses'), per_user: num('per_user') ?? 1,
      new_customers_only: ref ? true : f.get('new_customers_only') === 'on', ends_at: ends ? new Date(ends).toISOString() : null,
    }
    if (ref) body.reward_value = num('reward_value')
    else body.code = (f.get('code') as string) || null
    if (!promo) body.kind = kind
    try { await api(promo ? `${path}/${promo.id}` : path, { method: promo ? 'PATCH' : 'POST', scope, body }); onSaved() }
    catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open dark={dark} onClose={onClose} title={promo ? 'Edit promo' : ref ? 'Referral reward' : 'New promo code'}>
      <form onSubmit={save} className="space-y-4">
        {ref && <p className={t.note}>A customer types a friend's referral code on their first order with you and gets this discount. When it's delivered, the friend gets a voucher worth the reward, to use with you.</p>}
        <div><label className={t.label} htmlFor="p-title">Title customers see</label><input id="p-title" name="title" className={t.field} required minLength={3} maxLength={80} defaultValue={promo?.title ?? (ref ? 'Friend referral' : '')} placeholder="e.g. Payday treat" /></div>
        {!ref && <div><label className={t.label} htmlFor="p-code">Code <span className={`font-normal ${t.mute}`}>(leave blank to make one)</span></label><input id="p-code" name="code" className={`${t.field} font-mono uppercase`} pattern="[A-Za-z0-9\-]{4,16}" maxLength={16} defaultValue={promo?.code ?? ''} placeholder="e.g. PAYDAY20" /></div>}
        <fieldset>
          <legend className={t.label}>Discount</legend>
          <div className={`grid grid-cols-2 gap-1 rounded-xl p-1 text-sm font-semibold ${t.seg}`}>
            {(['percent', 'fixed'] as const).map((x) => <button key={x} type="button" aria-pressed={type === x} onClick={() => setType(x)} className={`rounded-lg py-2 ${type === x ? t.segOn : t.mute}`}>{x === 'percent' ? 'Percent off' : 'Peso amount off'}</button>)}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <input name="value" type="number" min={1} max={type === 'percent' ? limits.max_percent : limits.max_fixed} step="1" required className={`${t.field} tnum`} aria-label={type === 'percent' ? 'Percent off' : 'Pesos off'} placeholder={type === 'percent' ? `% (max ${limits.max_percent})` : `₱ (max ${limits.max_fixed})`} defaultValue={promo?.value} />
            {type === 'percent' && <input name="max_discount" type="number" min={1} className={`${t.field} tnum`} aria-label="Maximum discount in pesos" placeholder="Max ₱ off (optional)" defaultValue={promo?.max_discount ?? ''} />}
          </div>
        </fieldset>
        {ref && <div><label className={t.label} htmlFor="p-reward">Reward for the friend who shared (₱ voucher)</label><input id="p-reward" name="reward_value" type="number" min={1} max={limits.max_fixed} required className={`${t.field} tnum`} defaultValue={promo?.reward_value ?? ''} /></div>}
        <div className="grid grid-cols-2 gap-3">
          <div><label className={t.label} htmlFor="p-min">Minimum order (₱)</label><input id="p-min" name="min_order" type="number" min={0} className={`${t.field} tnum`} defaultValue={promo?.min_order || ''} placeholder="None" /></div>
          <div><label className={t.label} htmlFor="p-max">Total uses</label><input id="p-max" name="max_uses" type="number" min={1} className={`${t.field} tnum`} defaultValue={promo?.max_uses ?? ''} placeholder="No limit" /></div>
          <div><label className={t.label} htmlFor="p-per">Uses per customer</label><input id="p-per" name="per_user" type="number" min={1} max={10} className={`${t.field} tnum`} defaultValue={promo?.per_user ?? 1} /></div>
          <div><label className={t.label} htmlFor="p-end">Ends</label><input id="p-end" name="ends_at" type="datetime-local" className={t.field} defaultValue={local(promo?.ends_at)} /></div>
        </div>
        {!ref && <label className={`flex items-center gap-2.5 text-sm ${t.body}`}><input type="checkbox" name="new_customers_only" defaultChecked={promo?.new_customers_only} className="h-5 w-5 accent-[rgb(var(--brand))]" />Only for customers ordering from you for the first time</label>}
        {err && <Banner tone="error">{err}</Banner>}
        <button className={`${t.primary} w-full`} disabled={busy}>{busy ? <Spinner /> : 'Save promo'}</button>
      </form>
    </Modal>
  )
}
