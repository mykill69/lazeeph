import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { peso } from '../lib/format'
import { IconTag } from './icons'
import { Modal, Spinner } from './ui'

export type PromoCtx = { type: 'store' | 'pabakal' | 'padala'; merchant_id?: number; subtotal: number; delivery_fee: number }
/** auto: picked by the app (the best voucher), so it is re-picked when the order changes. */
export type AppliedPromo = { code: string; discount: number; label: string; owner: string | null; auto?: boolean }
type Row = { code: string; title: string; summary: string; owner: string | null; kind: string; auto: boolean; ends_at: string | null; eligible: boolean; discount: number; label: string; reason: string | null }

const ends = (iso: string | null) => {
  if (!iso) return null
  const d = new Date(iso), hours = (d.getTime() - Date.now()) / 3600000
  return hours < 24 ? `Ends in ${Math.max(1, Math.round(hours))}h` : `Until ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

/**
 * Vouchers at checkout, the way the big delivery apps do it: the best voucher for this order is picked for you;
 * tapping it lists every voucher you can use here with what it saves, plus ones that need a bigger order (greyed,
 * "Add ₱50 more"). One voucher per order. You can also type a code (promo, voucher or a friend's referral code).
 * The server checks everything again when the order is placed, so nothing here can be forged into a bigger discount.
 */
export default function PromoField({ ctx, value, onChange }: { ctx: PromoCtx | null; value: AppliedPromo | null; onChange: (p: AppliedPromo | null) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const optedOut = useRef(false)
  const sig = ctx ? JSON.stringify(ctx) : ''
  const pick = (r: Row, auto: boolean) => onChange({ code: r.code, discount: r.discount, label: r.label, owner: r.owner, auto })

  const check = async (c: string) => {
    if (!ctx) return
    setBusy(true); setErr(null)
    try {
      const r = await api<{ label: string; discount: number; owner: string | null }>('/passenger/food/promos/check', { scope: 'passenger', body: { code: c, ...ctx } })
      onChange({ code: c.toUpperCase(), discount: r.discount, label: r.label, owner: r.owner })
      optedOut.current = false
      setOpen(false); setCode('')
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  // The order changed: load the voucher list again, keep the customer's own pick if it still works, else pick the best.
  useEffect(() => {
    if (!ctx) return
    let alive = true
    api<{ best: string | null; promos: Row[] }>('/passenger/food/promos/available', { scope: 'passenger', body: ctx })
      .then((r) => {
        if (!alive) return
        setRows(r.promos)
        const best = r.promos.find((p) => p.code === r.best) ?? null
        const mine = value && !value.auto ? r.promos.find((p) => p.code === value.code) : undefined
        if (value && !value.auto) {
          if (mine?.eligible) { if (mine.discount !== value.discount) pick(mine, false); return }
          if (!mine) { check(value.code); return }   // a typed code that isn't listed (e.g. a friend's referral code)
          setNote(`${value.label}: ${mine.reason}`)
        } else {
          setNote(null)
        }
        if (best && !optedOut.current) pick(best, true); else onChange(null)
      })
      .catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps

  const usable = rows?.filter((r) => r.eligible) ?? []
  const locked = rows?.filter((r) => !r.eligible) ?? []
  // A LazeePH promo that applies by itself is given at checkout anyway, so "no voucher" would only mislead.
  const canSkip = !usable.some((r) => r.auto)

  return (
    <>
      {value ? (
        <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-left text-orange-900">
          <IconTag size={18} className="shrink-0" />
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{value.label}</span><span className="block text-xs">You save {peso(value.discount)}{value.owner ? ` · from ${value.owner}` : ''}{value.auto ? ' · best for this order' : ''}</span></span>
          <span className="shrink-0 text-sm font-semibold text-brand-700">{usable.length > 1 ? `${usable.length} vouchers` : 'Change'}</span>
        </button>
      ) : (
        <button type="button" className="flex w-full items-center gap-2 text-left text-sm font-semibold text-brand-700" onClick={() => setOpen(true)}>
          <IconTag size={16} />
          <span className="flex-1">{usable.length ? `${usable.length} voucher${usable.length > 1 ? 's' : ''} you can use` : locked.length ? `${locked.length} voucher${locked.length > 1 ? 's' : ''} for a bigger order` : 'Add a promo or referral code'}</span>
        </button>
      )}
      {note && <p className="mt-2 text-xs text-ink-3">{note}</p>}

      <Modal open={open} onClose={() => setOpen(false)} title="Vouchers">
        <div className="flex gap-2">
          <label htmlFor="promo-code" className="sr-only">Promo code</label>
          <input id="promo-code" className="field min-w-0 flex-1 uppercase" maxLength={20} placeholder="Enter a code" value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9-]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && code.length >= 3) check(code) }} />
          <button type="button" className="btn-ink shrink-0 px-5" disabled={code.length < 3 || busy || !ctx} onClick={() => check(code)}>{busy ? <Spinner /> : 'Apply'}</button>
        </div>
        {err && <p className="mt-2 text-sm text-sos" role="alert">{err}</p>}
        <p className="mt-2 text-xs text-ink-3">One voucher per order.</p>

        {!ctx ? <p className="mt-3 rounded-[16px] bg-paper px-4 py-6 text-center text-sm text-ink-3">Your vouchers show here once the order has a price. Pick the places first.</p>
          : !rows ? <div className="grid place-items-center py-8"><Spinner className="h-5 w-5 text-ink-3" /></div> : (
          <ul className="mt-3 space-y-2">
            {[...usable, ...locked].map((r) => {
              const on = value?.code === r.code
              return (
                <li key={r.code}>
                  <button type="button" disabled={!r.eligible} onClick={() => { optedOut.current = false; setNote(null); pick(r, false); setOpen(false) }}
                    className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition-colors ${on ? 'border-brand bg-orange-50' : 'border-line bg-white hover:border-line-2'} disabled:opacity-60`}>
                    <span className={`icon-tile h-10 w-10 shrink-0 ${r.eligible ? 'bg-orange-100 text-orange-700' : 'bg-paper text-ink-3'}`}><IconTag size={18} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{r.title}</span>
                      <span className="block text-xs text-ink-3">{r.summary}{r.owner ? ` · ${r.owner}` : ''}</span>
                      {r.eligible
                        ? <span className="mt-1 block text-sm font-semibold text-orange-700">Save {peso(r.discount)}</span>
                        : <span className="mt-1 block text-sm font-semibold text-ink-2">{r.reason}</span>}
                      {ends(r.ends_at) && <span className="mt-0.5 block t-caption text-ink-3">{ends(r.ends_at)}</span>}
                    </span>
                    <span aria-hidden className={`mt-1 h-5 w-5 shrink-0 rounded-full border-2 ${on ? 'border-brand bg-brand shadow-[inset_0_0_0_3px_white]' : 'border-line-2'}`} />
                  </button>
                </li>
              )
            })}
            {!usable.length && !locked.length && <li className="rounded-2xl bg-paper px-4 py-6 text-center text-sm text-ink-3">No vouchers for this order right now. Have a code? Type it above.</li>}
          </ul>
        )}
        {value && canSkip && (
          <button type="button" className="btn-quiet mt-3 w-full" onClick={() => { optedOut.current = true; onChange(null); setOpen(false) }}>Don't use a voucher</button>
        )}
      </Modal>
    </>
  )
}
