import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { peso } from '../lib/format'
import { IconTag, IconX } from './icons'
import { Spinner } from './ui'

export type PromoCtx = { type: 'store' | 'pabakal' | 'padala'; merchant_id?: number; rider_group_id?: number | null; subtotal: number; delivery_fee: number }
export type AppliedPromo = { code: string; discount: number; label: string; owner: string | null }

/**
 * A promo, voucher or friend's referral code. The server checks it (throttled) and works out the discount;
 * it is checked again when the order is placed, so nothing here can be forged into a bigger discount.
 * When the order changes (cart, group, fee) an applied code is checked again.
 */
export default function PromoField({ ctx, value, onChange }: { ctx: PromoCtx | null; value: AppliedPromo | null; onChange: (p: AppliedPromo | null) => void }) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const sig = ctx ? JSON.stringify(ctx) : ''

  const check = async (c: string) => {
    if (!ctx) return
    setBusy(true); setErr(null)
    try {
      const r = await api<{ label: string; discount: number; owner: string | null }>('/passenger/food/promos/check', { scope: 'passenger', body: { code: c, ...ctx, rider_group_id: ctx.rider_group_id ?? undefined } })
      onChange({ code: c.toUpperCase(), discount: r.discount, label: r.label, owner: r.owner })
      setOpen(false)
    } catch (e: any) { setErr(e.message); onChange(null) } finally { setBusy(false) }
  }
  // Re-check an applied code when what it applies to changes.
  useEffect(() => { if (value && ctx) check(value.code) }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-orange-200 bg-orange-50 px-3.5 py-2.5 text-orange-900">
        <IconTag size={18} className="shrink-0" />
        <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{value.label}</span><span className="block text-xs">{value.code} · {peso(value.discount)} off{value.owner ? `, from ${value.owner}` : ''}</span></span>
        <button className="grid h-9 w-9 place-items-center rounded-full hover:bg-orange-100" onClick={() => { onChange(null); setCode('') }} aria-label="Remove code"><IconX size={16} /></button>
      </div>
    )
  }
  if (!open) return <button type="button" className="flex items-center gap-2 text-sm font-semibold text-brand-700" onClick={() => setOpen(true)}><IconTag size={16} />Add a promo or referral code</button>
  return (
    <div>
      <div className="flex gap-2">
        <label htmlFor="promo-code" className="sr-only">Promo code</label>
        <input id="promo-code" autoFocus className="field min-w-0 flex-1 uppercase" maxLength={20} placeholder="Enter code" value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9-]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && code.length >= 3) check(code) }} />
        <button type="button" className="btn-ink shrink-0 px-5" disabled={code.length < 3 || busy || !ctx} onClick={() => check(code)}>{busy ? <Spinner /> : 'Apply'}</button>
      </div>
      {err && <p className="mt-1.5 text-sm text-sos" role="alert">{err}</p>}
    </div>
  )
}
