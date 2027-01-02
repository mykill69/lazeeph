import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { AdPreview } from '../../components/Ads'
import { Modal } from '../../components/ui'
import { api } from '../../lib/api'
import { ago } from '../../lib/format'
import { act, apost, change, ErrorNote, Loading, PageHead, Pill, swap, useLoad, toast } from './aui'
import { money } from './charts'

export type Rate = { advertiser_type: string; placement: string; per_day: number; per_week: number; per_month: number }
type AdState = 'live' | 'paused' | 'scheduled' | 'ended' | 'in review' | 'rejected'
type AdminAd = {
  id: number; advertiser: string; advertiser_type: string; advertiser_contact: string | null; headline: string; body: string | null; cta_label: string | null
  link_url: string | null; image_url: string | null; bg_color: string; placement: 'all' | 'home' | 'food'; active: boolean; state: AdState; weight: number
  review_status: 'pending' | 'approved' | 'rejected'; review_note: string | null; reviewed_at: string | null; created_by: string | null
  starts_on: string | null; ends_on: string | null; contract_amount: number; paid: boolean; paid_at: string | null
  impressions: number; clicks: number; impressions_30d: number; clicks_30d: number
}
type AdsData = { ads: AdminAd[]; rates: Rate[]; types: Record<string, string>; placements: Record<string, string>; can_review: boolean; can_set_rates: boolean }

const STATE_TONE: Record<AdState, string> = { live: 'green', paused: 'slate', scheduled: 'sky', ended: 'slate', 'in review': 'amber', rejected: 'red' }
const TABS = [['all', 'All'], ['review', 'In review'], ['live', 'Live'], ['unpaid', 'Unpaid']] as const

/**
 * Sponsored cards. The Business admin sells and drafts ads; only the super admin approves what customers see
 * and sets the rate card. Prices depend on who is advertising (store, local business, brand, government).
 */
export function Ads() {
  const { data, error, reload, setData } = useLoad<AdsData>('/admin/ads')
  const [edit, setEdit] = useState<AdminAd | 'new' | null>(null)
  const [review, setReview] = useState<AdminAd | null>(null)
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('all')
  const [rates, setRates] = useState(!!(useLocation().state as { rates?: boolean } | null)?.rates)
  const quick = (a: AdminAd, body: Partial<AdminAd>, done: string) => {
    const fd = new FormData()
    Object.entries(body).forEach(([k, v]) => fd.append(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v)))
    void act(() => api(`/admin/ads/${a.id}`, { scope: 'admin', body: fd }), { done, after: reload,
      apply: () => change(setData, (d) => ({ ...d, ads: swap(d.ads, a.id, body) })) })
  }
  const ads = data?.ads ?? []
  const shown = ads.filter((a) => tab === 'all' || (tab === 'review' ? a.review_status === 'pending' : tab === 'live' ? a.state === 'live' : !a.paid && a.contract_amount > 0 && a.review_status === 'approved'))
  const collected = ads.reduce((t, a) => t + (a.paid ? a.contract_amount : 0), 0)
  const due = ads.reduce((t, a) => t + (!a.paid && a.review_status === 'approved' ? a.contract_amount : 0), 0)
  const inReview = ads.filter((a) => a.review_status === 'pending').length

  return (
    <>
      <PageHead title="Ads" subtitle={data?.can_review ? 'You approve what advertisers show customers, and set the prices.' : 'Sponsored cards on the passenger home and Kaon screens. New ads and content changes are approved by the platform admin.'}
        actions={<><button className="c-btn-ghost" onClick={() => setRates(true)}>Rate card</button><button className="c-btn-primary" onClick={() => setEdit('new')}>New ad</button></>} />
      <ErrorNote error={error} />
      {!data ? <Loading /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile k="Collected (all time)" v={money(collected)} />
            <Tile k="Still owed" v={money(due)} warn={due > 0} />
            <Tile k="Live now" v={String(ads.filter((a) => a.state === 'live').length)} />
            <Tile k="Waiting for approval" v={String(inReview)} warn={inReview > 0} />
          </div>
          <div className="mb-4 flex flex-wrap gap-1">
            {TABS.map(([k, l]) => <button key={k} className={`c-tab ${tab === k ? 'c-tab-on' : ''}`} onClick={() => setTab(k)}>{l}{k === 'review' && inReview > 0 && ` · ${inReview}`}</button>)}
          </div>
          {!shown.length ? <p className="c-panel p-10 text-center text-console-mute">{ads.length ? 'Nothing here.' : 'No ads yet. Create one to start earning from local advertisers.'}</p> : (
            <div className="grid gap-4 lg:grid-cols-2">
              {shown.map((a) => {
                const ctr = a.impressions ? ((a.clicks / a.impressions) * 100).toFixed(1) : '0.0'
                return (
                  <article key={a.id} className={`c-panel p-4 ${a.review_status === 'pending' ? 'border-amber-500/40' : ''}`}>
                    <AdPreview ad={a} />
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Pill tone={STATE_TONE[a.state]}>{a.state}</Pill>
                      <Pill>{data.placements[a.placement]}</Pill>
                      <Pill tone="violet">{data.types[a.advertiser_type] ?? a.advertiser_type}</Pill>
                      <span className="text-xs text-console-mute">{a.starts_on ?? 'now'} → {a.ends_on ?? 'no end'}</span>
                    </div>
                    {a.review_status === 'rejected' && a.review_note && <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-200">Not approved: {a.review_note}</p>}
                    {a.review_status === 'pending' && <p className="mt-2 text-xs text-amber-200">Waiting for approval{a.created_by && ` · sent by ${a.created_by}`}. It won’t show to customers until approved.</p>}
                    <dl className="mt-3 grid grid-cols-4 gap-2 text-sm">
                      <Cell k="Impressions" v={a.impressions.toLocaleString()} />
                      <Cell k="Taps" v={a.clicks.toLocaleString()} />
                      <Cell k="Tap rate" v={`${ctr}%`} />
                      <div><dt className="text-xs text-console-mute">Contract</dt><dd className="font-semibold tabular-nums text-white">{money(a.contract_amount)} <span className={`text-xs ${a.paid ? 'text-emerald-300' : 'text-amber-300'}`}>{a.paid ? 'paid' : 'due'}</span></dd></div>
                    </dl>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {data.can_review && a.review_status !== 'approved' && <button className="c-btn-primary" onClick={() => setReview(a)}>Review</button>}
                      <button className="c-btn-ghost" onClick={() => setEdit(a)}>Edit</button>
                      {a.review_status === 'approved' && <button className="c-btn-ghost" onClick={() => quick(a, { active: !a.active }, a.active ? `${a.headline} paused` : `${a.headline} resumed`)}>{a.active ? 'Pause' : 'Resume'}</button>}
                      {!a.paid && a.contract_amount > 0 && a.review_status === 'approved' && <button className="c-btn-ghost" onClick={() => quick(a, { paid: true }, `${a.headline} marked paid`)}>Mark paid</button>}
                      {data.can_review && a.review_status === 'approved' && <button className="c-btn-ghost" onClick={() => setReview(a)}>Take down</button>}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}
      {edit && data && <AdEditor ad={edit === 'new' ? null : edit} data={data} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload() }} />}
      {review && <ReviewAd ad={review} onClose={() => setReview(null)} onDone={reload} mark={(p) => change(setData, (d) => ({ ...d, ads: swap(d.ads, review.id, p) }))} />}
      {rates && data && <Modal open dark title="Ad rate card" onClose={() => setRates(false)}><RateCard rates={data.rates} types={data.types} placements={data.placements} editable={data.can_set_rates} onSaved={reload} /></Modal>}
    </>
  )
}

const Tile = ({ k, v, warn }: { k: string; v: string; warn?: boolean }) => (
  <div className="c-panel p-4"><p className="text-xs text-console-mute">{k}</p><p className={`mt-1 text-2xl font-bold tabular-nums ${warn ? 'text-amber-300' : 'text-white'}`}>{v}</p></div>
)
const Cell = ({ k, v }: { k: string; v: string }) => <div><dt className="text-xs text-console-mute">{k}</dt><dd className="font-semibold tabular-nums text-white">{v}</dd></div>

/** Approve, reject (with a reason the seller sees) or take down an ad. Super admin only. */
function ReviewAd({ ad, onClose, onDone, mark }: { ad: AdminAd; onClose: () => void; onDone: () => void; mark: (p: Partial<AdminAd>) => () => void }) {
  const [note, setNote] = useState('')
  const decide = async (decision: 'approve' | 'reject') => {
    onClose()
    void act(() => apost(`/admin/ads/${ad.id}/review`, { decision, note: note || undefined }), { done: decision === 'approve' ? `${ad.advertiser}'s ad approved` : `${ad.advertiser}'s ad ${ad.review_status === 'approved' ? 'taken down' : 'rejected'}`,
      apply: () => mark({ review_status: decision === 'approve' ? 'approved' : 'rejected', review_note: note || null }), after: onDone })
  }
  return (
    <Modal open dark title={`Review: ${ad.advertiser}`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <AdPreview ad={ad} />
        <dl className="grid grid-cols-2 gap-2">
          <Cell k="Contact" v={ad.advertiser_contact ?? '—'} />
          <Cell k="Runs" v={`${ad.starts_on ?? 'now'} → ${ad.ends_on ?? 'no end'}`} />
          <Cell k="Contract" v={`${money(ad.contract_amount)} · ${ad.paid ? 'paid' : 'not paid'}`} />
          <Cell k="Link" v={ad.link_url ?? 'none'} />
        </dl>
        <p className="text-xs text-console-mute">Check the content is true, legal, and suitable for all ages, and that any link goes where it says. {ad.reviewed_at && `Last reviewed ${ago(ad.reviewed_at)}.`}</p>
        <div><label htmlFor="rv-note" className="mb-1 block text-console-mute">Reason (required to reject; the seller sees it)</label>
          <input id="rv-note" className="c-field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Remove the price claim, or use a clearer photo" /></div>
        <div className="flex gap-2">
          <button className="c-btn-danger flex-1" disabled={!note.trim()} onClick={() => decide('reject')}>{ad.review_status === 'approved' ? 'Take down' : 'Reject'}</button>
          {ad.review_status !== 'approved' && <button className="c-btn-primary flex-1" onClick={() => decide('approve')}>Approve and allow to run</button>}
        </div>
      </div>
    </Modal>
  )
}

/** The city's ad prices by advertiser type and placement. Editable by the super admin only. */
export function RateCard({ rates, types, placements, editable, onSaved, compact }: { rates: Rate[]; types: Record<string, string>; placements: Record<string, string>; editable: boolean; onSaved?: () => void; compact?: boolean }) {
  const key = (t: string, p: string) => `${t}|${p}`
  const build = () => Object.fromEntries(Object.keys(types).flatMap((t) => Object.keys(placements).map((p) => {
    const r = rates.find((x) => x.advertiser_type === t && x.placement === p)
    return [key(t, p), { per_day: String(r?.per_day ?? 0), per_week: String(r?.per_week ?? 0), per_month: String(r?.per_month ?? 0) }]
  })))
  const [rows, setRows] = useState(build)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { if (!editing) setRows(build()) }, [rates]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setBusy(true); setErr(null); setMsg(null)
    try {
      await api('/admin/ad-rates', { scope: 'admin', method: 'PUT', body: { rates: Object.entries(rows).map(([k, v]) => {
        const [advertiser_type, placement] = k.split('|')
        return { advertiser_type, placement, per_day: Number(v.per_day), per_week: Number(v.per_week), per_month: Number(v.per_month) }
      }) } })
      setEditing(false); setMsg('Saved. New ads are quoted with these prices; existing contracts keep their amount.'); onSaved?.()
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const units = [['per_day', 'Day'], ['per_week', 'Week'], ['per_month', 'Month']] as const
  return (
    <div className="text-sm">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead><tr className="text-left text-xs text-console-mute"><th className="py-2 pr-3 font-medium">Who is advertising</th><th className="pr-3 font-medium">Shown on</th>{units.map(([, l]) => <th key={l} className="pr-1 text-right font-medium">{l}</th>)}</tr></thead>
          <tbody>
            {Object.keys(types).map((t) => Object.keys(placements).filter((p) => !compact || p === 'all').map((p, i) => (
              <tr key={key(t, p)} className={i === 0 ? 'border-t border-console-line' : ''}>
                <td className="py-1.5 pr-3 text-white">{i === 0 ? types[t] : ''}</td>
                <td className="pr-3 text-console-mute">{placements[p]}</td>
                {units.map(([u]) => (
                  <td key={u} className="py-1 pl-2 text-right tabular-nums">
                    {editing ? <input aria-label={`${types[t]}, ${placements[p]}, ${u.replace('per_', 'per ')}`} type="number" min={0} step="1" className="c-field h-8 min-h-0 w-24 text-right"
                      value={rows[key(t, p)][u]} onChange={(e) => setRows((r) => ({ ...r, [key(t, p)]: { ...r[key(t, p)], [u]: e.target.value } }))} />
                      : Number(rows[key(t, p)][u]) ? money(Number(rows[key(t, p)][u])) : <span className="text-console-mute">Free</span>}
                  </td>
                ))}
              </tr>
            )))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-console-mute">Longer runs are billed by the month (30 days), then by the week, then by the day, and never more than the next bigger unit would cost.{compact && ' Showing Home + Kaon prices; open Ads for all placements.'}</p>
      <ErrorNote error={err} />
      {msg && <p role="status" className="mt-2 text-xs text-emerald-300">{msg}</p>}
      {editable && !compact && (
        <div className="mt-3 flex justify-end gap-2">
          {editing ? <><button className="c-btn-ghost" onClick={() => { setEditing(false); setRows(build()) }}>Cancel</button><button className="c-btn-primary" disabled={busy} onClick={save}>Save prices</button></>
            : <button className="c-btn-ghost" onClick={() => setEditing(true)}>Change prices</button>}
        </div>
      )}
    </div>
  )
}

function AdEditor({ ad, data, onClose, onSaved }: { ad: AdminAd | null; data: AdsData; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    advertiser: ad?.advertiser ?? '', advertiser_type: ad?.advertiser_type ?? 'local_business', advertiser_contact: ad?.advertiser_contact ?? '',
    headline: ad?.headline ?? '', body: ad?.body ?? '', cta_label: ad?.cta_label ?? '', link_url: ad?.link_url ?? '',
    bg_color: ad?.bg_color ?? '#2B170C', placement: ad?.placement ?? 'all', starts_on: ad?.starts_on ?? '', ends_on: ad?.ends_on ?? '',
    weight: String(ad?.weight ?? 5), contract_amount: ad ? String(ad.contract_amount) : '', paid: ad?.paid ?? false, active: ad?.active ?? true,
  })
  const [quote, setQuote] = useState<{ amount: number; breakdown: string; days: number } | null>(null)
  const [image, setImage] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(ad?.image_url ?? null)
  const [removeImage, setRemoveImage] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }))

  // Live price from the rate card whenever who / where / how long changes.
  useEffect(() => {
    const qs = new URLSearchParams({ advertiser_type: f.advertiser_type, placement: f.placement, ...(f.starts_on && { starts_on: f.starts_on }), ...(f.ends_on && { ends_on: f.ends_on }) })
    api<{ amount: number; breakdown: string; days: number }>(`/admin/ads-quote?${qs}`, { scope: 'admin' }).then(setQuote).catch(() => setQuote(null))
  }, [f.advertiser_type, f.placement, f.starts_on, f.ends_on])

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null)
    const fd = new FormData()
    Object.entries(f).forEach(([k, v]) => { if (k === 'contract_amount' && v === '') return; fd.append(k, typeof v === 'boolean' ? (v ? '1' : '0') : v) })
    if (image) fd.append('image', image)
    if (removeImage) fd.append('remove_image', '1')
    try { await api(ad ? `/admin/ads/${ad.id}` : '/admin/ads', { scope: 'admin', body: fd }); toast.ok(ad ? 'Ad saved' : data.can_review ? 'Ad created' : 'Ad sent for approval'); onSaved() } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!ad || !confirm(`Delete the ${ad.advertiser} ad and its statistics?`)) return
    try { await api(`/admin/ads/${ad.id}`, { method: 'DELETE', scope: 'admin' }); toast.ok('Ad deleted'); onSaved() } catch (e: any) { setErr(e.message) }
  }
  const inp = (k: keyof typeof f, l: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label htmlFor={`ad-${k}`} className="mb-1 block text-console-mute">{l}</label><input id={`ad-${k}`} className="c-field" value={f[k] as string} onChange={set(k)} {...props} /></div>
  )
  return (
    <Modal open onClose={onClose} title={ad ? 'Edit ad' : 'New ad'} dark>
      <form onSubmit={save} className="space-y-3 text-sm">
        <AdPreview ad={{ ...f, body: f.body || null, cta_label: f.cta_label || null, link_url: f.link_url || null, image_url: removeImage ? null : preview }} />
        {!data.can_review && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">{ad ? 'Changing the text, link, colour or image sends the ad back for approval.' : 'The platform admin approves new ads before they show to customers.'}</p>}
        <p className="pt-1 text-xs font-semibold uppercase tracking-eyebrow text-console-mute">Advertiser</p>
        <div className="grid grid-cols-2 gap-3">
          {inp('advertiser', 'Name', { required: true, maxLength: 80 })}
          <div><label htmlFor="ad-type" className="mb-1 block text-console-mute">Type (sets the price)</label>
            <select id="ad-type" className="c-field" value={f.advertiser_type} onChange={set('advertiser_type')}>{Object.entries(data.types).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        </div>
        {inp('advertiser_contact', 'Contact person or number (for billing)', { maxLength: 80 })}
        <p className="pt-1 text-xs font-semibold uppercase tracking-eyebrow text-console-mute">Content</p>
        {inp('headline', 'Headline', { required: true, maxLength: 80 })}
        {inp('body', 'Short text', { maxLength: 140 })}
        <div className="grid grid-cols-2 gap-3">
          {inp('cta_label', 'Button label', { maxLength: 24, placeholder: 'e.g. Order now' })}
          <div><label htmlFor="ad-color" className="mb-1 block text-console-mute">Background</label><input id="ad-color" type="color" className="h-10 w-full cursor-pointer rounded-[10px] border border-console-line bg-console-panel2" value={f.bg_color} onChange={set('bg_color')} /></div>
        </div>
        {inp('link_url', 'Link (https://… or in-app path like /ride/food/m/3)', { maxLength: 500 })}
        <div>
          <label htmlFor="ad-img" className="mb-1 block text-console-mute">Image (optional, wide photo works best)</label>
          <input id="ad-img" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm text-console-mute file:mr-3 file:rounded-lg file:border-0 file:bg-console-panel2 file:px-3 file:py-1.5 file:text-console-text"
            onChange={(e) => { const file = e.target.files?.[0] ?? null; setImage(file); setRemoveImage(false); setPreview(file ? URL.createObjectURL(file) : ad?.image_url ?? null) }} />
          {preview && !image && <label className="mt-1.5 flex items-center gap-2 text-console-mute"><input type="checkbox" checked={removeImage} onChange={(e) => setRemoveImage(e.target.checked)} />Remove image</label>}
        </div>
        <p className="pt-1 text-xs font-semibold uppercase tracking-eyebrow text-console-mute">Schedule and billing</p>
        <div className="grid grid-cols-3 gap-3">
          <div><label htmlFor="ad-place" className="mb-1 block text-console-mute">Shown on</label><select id="ad-place" className="c-field" value={f.placement} onChange={set('placement')}>{Object.entries(data.placements).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          {inp('starts_on', 'Starts', { type: 'date' })}
          {inp('ends_on', 'Ends', { type: 'date' })}
        </div>
        {quote && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-console-line px-3 py-2">
            <p><span className="text-console-mute">Rate card price · {quote.days} days ({quote.breakdown})</span><br /><b className="text-lg tabular-nums text-white">{money(quote.amount)}</b></p>
            <button type="button" className="c-btn-ghost" onClick={() => setF((s) => ({ ...s, contract_amount: String(quote.amount) }))}>Use this price</button>
          </div>
        )}
        <div className="grid grid-cols-3 gap-3">
          {inp('contract_amount', 'Contract (₱)', { type: 'number', min: 0, step: '0.01', placeholder: quote ? String(quote.amount) : '' })}
          {inp('weight', 'Priority 1–10', { type: 'number', min: 1, max: 10 })}
          <div className="flex flex-col justify-end gap-1.5 pb-1">
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.paid} onChange={set('paid')} />Paid</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.active} onChange={set('active')} />Running</label>
          </div>
        </div>
        {!ad && f.contract_amount === '' && <p className="text-xs text-console-mute">Leave the contract empty to bill the rate card price.</p>}
        <ErrorNote error={err} />
        <div className="flex gap-2">
          {ad && <button type="button" className="c-btn-danger" onClick={remove}>Delete</button>}
          <button className="c-btn-primary flex-1" disabled={busy}>{ad ? 'Save ad' : data.can_review ? 'Create ad' : 'Send for approval'}</button>
        </div>
      </form>
    </Modal>
  )
}
