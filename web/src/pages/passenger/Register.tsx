import { useState } from 'react'
import { Banner, Modal, Spinner } from '../../components/ui'
import { IconCheck, IconChevronRight } from '../../components/icons'
import { BrandLockup } from '../../components/Brand'
import { api } from '../../lib/api'
import { useConfig } from '../../lib/config'
import type { Me } from './Account'
import NameFields, { nameBody, nameFrom, nameReady } from '../../components/NameFields'

/** Latest birthdate allowed (13 years ago today), as yyyy-mm-dd for the date input. */
const maxBirthdate = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 13); return d.toISOString().slice(0, 10) }

/**
 * Step 3 of 3 for a new passenger (1: mobile number, 2: one-time code, 3: this form).
 * Collects what a ride and delivery service needs to know about its customer, nothing more:
 * a real name, a birthdate (13+), an optional email for receipts, an optional emergency contact,
 * and consent to the Terms and Privacy Notice (Data Privacy Act of 2012). Deal alerts are opt-in.
 */
export function Register({ me, onDone, onLogout }: { me: Me; onDone: (m: Me) => void; onLogout: () => void }) {
  const { city } = useConfig()
  const [name, setName] = useState(() => nameFrom(me))
  const returning = !!me.name // an older account finishing its details, not a brand-new one
  const [email, setEmail] = useState(me.email ?? '')
  const [birthdate, setBirthdate] = useState(me.birthdate ?? '')
  const [ecOpen, setEcOpen] = useState(false)
  const [ecName, setEcName] = useState('')
  const [ecPhone, setEcPhone] = useState('')
  const [terms, setTerms] = useState(false)
  const [deals, setDeals] = useState(false) // opt-in: unticked until the person chooses (Data Privacy Act)
  const [doc, setDoc] = useState<null | 'terms' | 'privacy'>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const app = city.app_name

  const ready = nameReady(name) && !!birthdate && terms && (!ecName || ecPhone.trim().length >= 7)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      onDone(await api<Me>('/me/register', {
        method: 'POST', scope: 'passenger', body: {
          ...nameBody(name), email: email.trim() || null, birthdate,
          emergency_contact: ecName.trim() && ecPhone.trim() ? { name: ecName.trim(), phone: ecPhone.trim() } : null,
          terms: true, marketing_opt_in: deals,
        },
      }))
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="screen-in flex min-h-full flex-col bg-white">
      <header className="bg-gradient-to-br from-brand-600 to-brand-800 px-6 pb-7 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto max-w-sm">
          <div className="flex items-center justify-between">
            <BrandLockup tone="white" size={36} title={app} />
            <button className="text-sm font-semibold text-white/80 hover:text-white" onClick={onLogout}>Not you?</button>
          </div>
          <div className="mt-6 flex gap-1.5" aria-hidden>
            <span className="h-1.5 flex-1 rounded-full bg-white" /><span className="h-1.5 flex-1 rounded-full bg-white" /><span className="h-1.5 flex-1 rounded-full bg-accent" />
          </div>
          <p className="mt-3 text-[13px] font-semibold text-white/75">{returning ? 'One more step · Your details' : 'Step 3 of 3 · Your details'}</p>
          <h1 className="mt-1 text-[28px] font-bold leading-tight tracking-tightish">{returning ? 'Complete your account' : <>Create your {app} account</>}</h1>
        </div>
      </header>

      <form onSubmit={submit} className="mx-auto flex w-full max-w-sm flex-1 flex-col px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5">
        <p className="flex items-center gap-2 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-ink-2">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-white"><IconCheck size={14} /></span>
          <span><span className="tnum font-semibold">{me.phone}</span> is verified</span>
        </p>

        <div className="mt-6 space-y-4">
          <NameFields value={name} onChange={setName} idPrefix="reg" autoFocus />
          <div>
            <label htmlFor="reg-birth" className="label">Birthdate</label>
            <input id="reg-birth" type="date" className="field" autoComplete="bday" value={birthdate} max={maxBirthdate()} min="1900-01-01" onChange={(e) => setBirthdate(e.target.value)} required />
            <p className="mt-1.5 text-xs text-ink-3">You must be 13 or older. Senior citizens and students can ask for their fare discount on each ride.</p>
          </div>
          <div>
            <label htmlFor="reg-email" className="label">Email <span className="font-normal text-ink-3">(to verify your account)</span></label>
            <input id="reg-email" type="email" className="field" autoComplete="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} />
            <p className="mt-1.5 text-xs text-ink-3">We'll email you a link to confirm it; that makes your account Verified. Also used for receipts. You can skip it and add it later in Account. You always sign in with your mobile number.</p>
          </div>

          <div className="rounded-2xl border border-line">
            <button type="button" onClick={() => setEcOpen(!ecOpen)} className="flex w-full items-center gap-3 px-4 py-3 text-left" aria-expanded={ecOpen}>
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Emergency contact <span className="font-normal text-ink-3">(recommended)</span></span>
                <span className="block text-xs text-ink-3">Shared with responders only if you press SOS</span></span>
              <IconChevronRight size={18} className={`text-ink-4 transition-transform ${ecOpen ? 'rotate-90' : ''}`} />
            </button>
            {ecOpen && (
              <div className="space-y-3 px-4 pb-4">
                <input aria-label="Contact name" className="field" placeholder="Contact name" autoComplete="off" value={ecName} onChange={(e) => setEcName(e.target.value)} maxLength={80} />
                <input aria-label="Contact number" className="field tnum" placeholder="Mobile number" inputMode="tel" autoComplete="off" value={ecPhone} onChange={(e) => setEcPhone(e.target.value)} required={!!ecName} maxLength={20} />
              </div>
            )}
          </div>

          <label className="flex items-start gap-3 text-sm text-ink-2">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--brand))]" checked={terms} onChange={(e) => setTerms(e.target.checked)} required />
            <span>I agree to the {app} <button type="button" className="font-semibold text-brand underline-offset-2 hover:underline" onClick={() => setDoc('terms')}>Terms of Use</button> and <button type="button" className="font-semibold text-brand underline-offset-2 hover:underline" onClick={() => setDoc('privacy')}>Privacy Notice</button>.</span>
          </label>
          <label className="flex items-start gap-3 text-sm text-ink-2">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--brand))]" checked={deals} onChange={(e) => setDeals(e.target.checked)} />
            <span>Send me deals from stores near me. <span className="text-ink-3">You can turn this off any time.</span></span>
          </label>
        </div>

        {err && <div className="mt-4"><Banner tone="error">{err}</Banner></div>}
        <div className="flex-1" />
        <button className="btn-brand mt-7 w-full" disabled={busy || !ready}>{busy ? <Spinner /> : 'Create account'}</button>
      </form>

      <Modal open={doc !== null} onClose={() => setDoc(null)} title={doc === 'privacy' ? 'Privacy Notice' : 'Terms of Use'}>
        <div className="space-y-3 text-sm leading-relaxed text-ink-2">
          {doc === 'privacy' ? <>
            <p>{app} follows the Data Privacy Act of 2012 (RA 10173). We collect your mobile number, name, birthdate, optional email and emergency contact, and your location while you use a service.</p>
            <p><b>Why:</b> to match you with a driver, rider or store, to keep a record of every trip and order for your safety, and to reach help when you press SOS.</p>
            <p><b>Who sees it:</b> your driver or rider sees your first name and pickup point during a trip. The city office ({city.office.short_name}) keeps trip records. Your emergency contact is shared only with responders during an SOS.</p>
            <p><b>Your rights:</b> you can see, correct or delete your data. Ask the city office, or change your details in Account.</p>
          </> : <>
            <p>Use {app} only for real bookings and orders. Pay your driver, rider or store directly in cash; {app} does not hold your money.</p>
            <p>Be respectful to drivers, riders and store staff. Follow {city.name} rules for passengers.</p>
            <p>SOS alerts go to the city emergency team. False alarms are recorded and may lead to your account being suspended.</p>
            <p>Promo codes are offered and paid for by the store or rider group that runs them.</p>
          </>}
        </div>
        <button className="btn-brand mt-5 w-full" onClick={() => setDoc(null)}>Close</button>
      </Modal>
    </div>
  )
}
