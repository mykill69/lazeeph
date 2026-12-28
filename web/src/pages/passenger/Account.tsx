import ThemeToggle from '../../components/ThemeToggle'
import QuickLoginToggle from '../../components/QuickLoginToggle'
import { useEffect, useState } from 'react'
import { Banner, Modal, PushStatus, Spinner } from '../../components/ui'
import { IconBack, IconCheck, IconChevronRight, IconGift, IconHistory, IconLogout, IconPhone, IconSettings, IconShield, IconTag, IconUser, IconUsers } from '../../components/icons'
import type { Promo } from '../../lib/food'
import { api, auth } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { BOOKING_LABEL, dateTime, initials, km, peso } from '../../lib/format'
import type { usePush } from '../../lib/push'
import type { Booking } from './PassengerApp'
import GoogleButton from '../../components/GoogleButton'
import NativeSocialButtons from '../../components/NativeSocialButtons'
import { isNative, nativeProviders, type SocialProvider } from '../../lib/native'
import NameFields, { nameBody, nameFrom, nameReady } from '../../components/NameFields'
import { TrustedContactsPanel } from './TrustedContacts'

export type Me = { id: number; name: string | null; first_name?: string | null; middle_initial?: string | null; last_name?: string | null; google_linked?: boolean; email_verified?: boolean; phone: string; email?: string | null; birthdate?: string | null; marketing_opt_in?: boolean; is_guest: boolean; emergency_contact: { name: string; phone: string } | null; profile_complete: boolean }

/** Full-screen account page: profile, safety, trips, notifications, sign out. */
export function AccountScreen({ me, onChange, onClose, onLogout, push }: { me: Me; onChange: (m: Me) => void; onClose: () => void; onLogout: () => void; push: ReturnType<typeof usePush> }) {
  const { city, platform } = useConfig()
  // Opened from the Deals tile on Home (?deals=1): show the deals sheet straight away.
  const [changingEmail, setChangingEmail] = useState(false)
  const [sheet, setSheet] = useState<null | 'name' | 'contact' | 'trusted' | 'history' | 'hotlines' | 'deals'>(() => new URLSearchParams(window.location.search).has('deals') ? 'deals' : null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !sheet && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [sheet, onClose])
  const save = async (body: object) => { const m = await api<Me>('/me', { method: 'PATCH', scope: 'passenger', body }); onChange(m); setSheet(null) }
  const Row = ({ icon, title, sub, onClick, tone }: { icon: React.ReactNode; title: string; sub?: string; onClick: () => void; tone?: string }) => (
    <button className="row-btn" onClick={onClick}>
      <span className={`icon-tile ${tone ?? 'bg-paper text-ink-2'}`}>{icon}</span>
      <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span>{sub && <span className="block truncate text-sm text-ink-3">{sub}</span>}</span>
      <IconChevronRight size={18} className="text-ink-4" />
    </button>
  )
  return (
    <div className="screen-in fixed inset-0 z-40 overflow-y-auto bg-paper" role="dialog" aria-modal="true" aria-label="Account">
      <div className="sticky top-0 z-10 flex items-center gap-2 bg-paper/90 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <button className="grid h-11 w-11 place-items-center rounded-full hover:bg-line" onClick={onClose} aria-label="Back to map"><IconBack size={22} /></button>
        <h1 className="flex-1 text-lg font-semibold">Account</h1>
        <button className="grid h-11 w-11 place-items-center rounded-full hover:bg-line" aria-label="Settings"
          onClick={() => document.getElementById('settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}><IconSettings size={22} /></button>
      </div>
      <div className="mx-auto max-w-lg space-y-4 px-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <section className="card flex items-center gap-4 p-4">
          <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-brand text-xl font-bold text-white">{initials(me.name)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xl font-bold tracking-tightish">{me.name}</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink-3"><span className="tnum">{me.phone}</span>{me.email_verified
              ? <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700"><IconCheck size={12} />Verified</span>
              : <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Not verified</span>}</p>
            {me.email_verified && me.email && <p className="flex items-center gap-2 text-xs text-ink-3"><span className="truncate">{me.email}</span>
              <button type="button" className="shrink-0 font-semibold text-brand-700 underline" onClick={() => { setChangingEmail(true); requestAnimationFrame(() => document.getElementById('verify-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' })) }}>Change</button></p>}
          </div>
          <button className="btn-quiet btn-sm" onClick={() => setSheet('name')}>Edit</button>
        </section>

        {(!me.email_verified || changingEmail) && <VerifyEmail email={me.email ?? null} verified={!!me.email_verified} changing={changingEmail}
          googleId={platform.google_client_id ?? null} onChange={onChange} onCancel={() => setChangingEmail(false)} />}

        <section className="card overflow-hidden">
          <h2 className="px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-eyebrow text-ink-3">Safety</h2>
          <Row icon={<IconUser size={20} />} title="Emergency contact" sub={me.emergency_contact ? `${me.emergency_contact.name} · ${me.emergency_contact.phone}` : 'Not set. Add someone responders can call'}
            onClick={() => setSheet('contact')} tone={me.emergency_contact ? undefined : 'bg-amber-100 text-amber-800'} />
          <div className="mx-4 border-t border-line" />
          <Row icon={<IconUsers size={20} />} title="Trusted contacts" sub="Family or friends who can follow rides you share" onClick={() => setSheet('trusted')} tone="bg-brand-50 text-brand-700" />
          <div className="mx-4 border-t border-line" />
          <Row icon={<IconPhone size={20} />} title="Emergency hotlines" sub={city.emergency_contacts.map((c) => c.label).join(' · ') || 'City numbers'} onClick={() => setSheet('hotlines')} tone="bg-sos-soft text-sos" />
          <p className="flex items-start gap-3 border-t border-line px-4 py-3.5 text-sm text-ink-3"><IconShield size={18} className="mt-0.5 shrink-0 text-brand" />To check a driver, scan the QR code on their {city.office.short_name} ID card with your phone camera.</p>
        </section>

        <section className="card overflow-hidden">
          <h2 className="px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-eyebrow text-ink-3">Activity</h2>
          <Row icon={<IconHistory size={20} />} title="Your trips" sub="Past bookings and receipts" onClick={() => setSheet('history')} />
          <div className="mx-4 border-t border-line" />
          <Row icon={<IconGift size={20} />} title="Deals and referrals" sub="Your vouchers and your code to share" onClick={() => setSheet('deals')} tone="bg-orange-50 text-orange-700" />
        </section>

        <section id="settings" className="card scroll-mt-20 space-y-3 p-4">
          <h2 className="text-xs font-semibold uppercase tracking-eyebrow text-ink-3">Settings</h2>
          <div className="-mx-2"><PushStatus push={push} /></div>
          <QuickLoginToggle role="passenger" />
          <div className="rounded-2xl border border-line p-4"><ThemeToggle /></div>
        </section>

        <button className="card flex w-full items-center gap-3.5 px-4 py-3.5 text-left font-semibold text-sos hover:bg-sos-soft" onClick={onLogout}>
          <span className="icon-tile bg-sos-soft"><IconLogout size={20} /></span>Sign out
        </button>
        <DeleteAccount scope="passenger" onDeleted={() => window.location.reload()} />
        <p className="pt-2 text-center text-xs text-ink-4">{city.app_name} · Rides by {city.office.short_name}-accredited drivers · {city.name}</p>
      </div>

      <Modal open={sheet === 'name'} onClose={() => setSheet(null)} title="Your name"><NameForm me={me} onSave={save} /></Modal>
      <Modal open={sheet === 'contact'} onClose={() => setSheet(null)} title="Emergency contact"><ContactForm me={me} onSave={save} /></Modal>
      <Modal open={sheet === 'trusted'} onClose={() => setSheet(null)} title="Trusted contacts"><TrustedContactsPanel /></Modal>
      <Modal open={sheet === 'hotlines'} onClose={() => setSheet(null)} title="Emergency hotlines">
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
          {city.emergency_contacts.map((c) => <a key={c.number} href={`tel:${c.number}`} className="flex items-center justify-between px-4 py-3.5 font-medium hover:bg-paper"><span>{c.label}</span><span className="font-semibold text-sos tnum">{c.number}</span></a>)}
          {city.office.phone && <a href={`tel:${city.office.phone}`} className="flex items-center justify-between px-4 py-3.5 font-medium hover:bg-paper"><span>{city.office.short_name} office</span><span className="font-semibold tnum">{city.office.phone}</span></a>}
        </div>
      </Modal>
      {sheet === 'history' && <History onClose={() => setSheet(null)} />}
      <Modal open={sheet === 'deals'} onClose={() => setSheet(null)} title="Deals and referrals"><Deals /></Modal>
    </div>
  )
}

type DealsData = { referral_code: string; vouchers: Promo[]; programmes: { owner: string | null; friend_gets: string; you_get: string }[] }

/**
 * Promos are paid for by the store or rider group that runs them (the platform holds no money).
 * A friend uses your code at a store or group with a referral reward; when their order is delivered you get a voucher there.
 */
function Deals() {
  const { city } = useConfig()
  const [d, setD] = useState<DealsData | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => { api<DealsData>('/passenger/food/vouchers', { scope: 'passenger' }).then(setD).catch((e) => setErr(e.message)) }, [])
  if (err) return <Banner tone="error">{err}</Banner>
  if (!d) return <div className="grid place-items-center py-8"><Spinner className="h-5 w-5 text-ink-3" /></div>
  const share = async () => {
    const text = `Use my code ${d.referral_code} on ${city.app_name} for a discount on your first order.`
    try {
      if (navigator.share) await navigator.share({ text })
      else { await navigator.clipboard.writeText(d.referral_code); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    } catch { /* cancelled */ }
  }
  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-orange-50 p-4 text-orange-950">
        <p className="text-sm font-semibold">Your referral code</p>
        <div className="mt-2 flex items-center gap-3">
          <span className="flex-1 rounded-xl border border-dashed border-orange-400 bg-white px-4 py-2.5 text-center font-mono text-2xl font-bold tracking-widest">{d.referral_code}</span>
          <button className="btn-ink shrink-0" onClick={share}>{copied ? 'Copied' : 'Share'}</button>
        </div>
        <p className="mt-2 text-xs">A friend enters it at checkout at a store or rider group below. When their order is delivered, you get a voucher there.</p>
      </section>

      <section>
        <h3 className="section-title mb-2">Your vouchers</h3>
        {!d.vouchers.length ? <p className="rounded-xl bg-paper px-4 py-3 text-sm text-ink-3">No vouchers yet. Share your code to earn some.</p> : (
          <ul className="space-y-2">{d.vouchers.map((v) => (
            <li key={v.id} className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-3">
              <IconTag size={18} className="shrink-0 text-orange-700" />
              <span className="min-w-0 flex-1"><span className="block font-semibold">{v.summary}</span><span className="block text-xs text-ink-3">At {v.owner}{v.ends_at ? ` · until ${dateTime(v.ends_at)}` : ''}</span></span>
              <span className="shrink-0 font-mono text-sm font-bold">{v.code}</span>
            </li>
          ))}</ul>
        )}
      </section>

      <section>
        <h3 className="section-title mb-2">Where referrals work</h3>
        {!d.programmes.length ? <p className="rounded-xl bg-paper px-4 py-3 text-sm text-ink-3">No store or rider group runs a referral reward right now.</p> : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">{d.programmes.map((p, i) => (
            <li key={i} className="px-3.5 py-3"><p className="font-semibold">{p.owner}</p><p className="text-sm text-ink-3">Your friend gets {p.friend_gets} · you get {p.you_get} off</p></li>
          ))}</ul>
        )}
      </section>
      <p className="text-xs text-ink-4">Deals are offered and paid for by the stores and rider groups themselves.</p>
    </div>
  )
}

/**
 * The account becomes "Verified" once the passenger confirms their email: by a link we email them, or by signing in
 * with Google (or Apple on iPhone), whose emails are already confirmed.
 */
function VerifyEmail({ email, verified = false, changing = false, googleId, onChange, onCancel }: { email: string | null; verified?: boolean; changing?: boolean; googleId: string | null; onChange: (m: Me) => void; onCancel?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [editing, setEditing] = useState(!email || changing)
  const [value, setValue] = useState(changing ? '' : email ?? '')
  const [devLink, setDevLink] = useState<string | null>(null)
  const providers = (isNative ? nativeProviders() : []).filter((p) => p !== 'facebook')   // Facebook emails still need our link
  const refresh = () => api<Me>('/me', { scope: 'passenger' }).then(onChange).catch(() => {})
  // While a link is out: notice the confirmation as soon as they come back to the app.
  useEffect(() => {
    if (!sent) return
    const t = setInterval(refresh, 6000)
    const v = () => document.visibilityState === 'visible' && refresh()
    document.addEventListener('visibilitychange', v)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v) }
  }, [sent])   // eslint-disable-line react-hooks/exhaustive-deps
  const sendLink = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setBusy(true); setErr(null)
    try {
      const r = await api<{ sent: boolean; verified?: boolean; dev_link?: string }>('/me/email/verify', { method: 'POST', scope: 'passenger', body: editing ? { email: value.trim() } : {} })
      setSent(!r.verified); setEditing(false); setDevLink(r.dev_link ?? null)
      await refresh()
      onCancel?.()   // a changed email is unverified now, so this card stays until it is confirmed
    } catch (x) { setErr((x as Error).message) }
    finally { setBusy(false) }
  }
  // Test mode only: open the link here, as tapping it in the email would.
  const confirmHere = async () => {
    if (!devLink) return
    setBusy(true); setErr(null)
    try { await fetch(devLink, { mode: 'no-cors' }); await refresh() }
    catch { setErr('Could not open the link. Check the phone can reach the laptop.') }
    finally { setBusy(false) }
  }
  const link = async (provider: SocialProvider, credential: string) => {
    setBusy(true); setErr(null)
    try { onChange(await api<Me>(`/me/${provider}`, { method: 'POST', scope: 'passenger', body: { credential } })) }
    catch (x) { setErr((x as Error).message) }
    finally { setBusy(false) }
  }
  const webGoogle = !isNative && googleId
  return (
    <section id="verify-card" className="card scroll-mt-20 space-y-3 p-4">
      <div className="flex items-start gap-3">
        <span className="icon-tile bg-amber-100 text-amber-800"><IconShield size={20} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{verified ? 'Change your email' : 'Verify your account'}</h2>
          <p className="text-sm text-ink-3">{verified
            ? `Enter your new email. You'll confirm it with a link, and we'll let ${email} know it was changed.`
            : 'Confirm your email with a link we send you. Your mobile number is already confirmed by the code we texted.'}</p>
        </div>
      </div>
      {busy ? <div className="grid h-11 place-items-center"><Spinner className="h-5 w-5 text-ink-3" /></div> : editing ? (
        <form className="space-y-3" onSubmit={sendLink}>
          <div>
            <label htmlFor="verify-email" className="label">{changing ? 'New email' : 'Your email'}</label>
            <input id="verify-email" className="field" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
              placeholder="you@example.com" value={value} onChange={(e) => setValue(e.target.value)} required maxLength={120} />
          </div>
          <button className="btn-brand w-full" disabled={!/^\S+@\S+\.\S+$/.test(value.trim()) || value.trim().toLowerCase() === email}>Send confirmation link</button>
          {email && <button type="button" className="btn-quiet w-full" onClick={() => { setEditing(false); setValue(email); onCancel?.() }}>Cancel</button>}
        </form>
      ) : <>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-paper px-3.5 py-2.5">
          <span className="min-w-0 truncate text-sm font-semibold text-ink-2">{email}</span>
          <button type="button" className="shrink-0 text-sm font-semibold text-brand-700 underline" onClick={() => { setEditing(true); setSent(false); setDevLink(null) }}>Change</button>
        </div>
        {sent
          ? <Banner tone="ok">Link sent to {email}. Open it on any device; it works for 24 hours. Not there? Check spam, or <button type="button" className="font-semibold underline" onClick={() => sendLink()}>send again</button>.</Banner>
          : <button type="button" className="btn-brand w-full" onClick={() => sendLink()}>Email me a confirmation link</button>}
        {devLink && (
          <div className="space-y-2 rounded-xl border border-dashed border-amber-400 bg-amber-50 p-3 text-amber-900">
            <p className="text-xs"><b>Test mode:</b> email isn't connected yet, so the link is shown here instead of your inbox.</p>
            <button type="button" className="btn-ink btn-sm w-full" onClick={confirmHere}>Open the confirmation link</button>
          </div>
        )}
      </>}
      {!busy && (webGoogle ? <GoogleButton clientId={googleId} onCredential={(c) => link('google', c)} />
        : providers.length ? <NativeSocialButtons providers={providers} onToken={link} onError={setErr} /> : null)}
      {err && <Banner tone="error">{err}</Banner>}
    </section>
  )
}

/**
 * Delete my account. Required in the app by the App Store and Google Play, and a right under the Data Privacy Act.
 * Personal details are erased at once; trip and order records stay without name or number.
 */
export function DeleteAccount({ scope, onDeleted, dark = false }: { scope: 'passenger' | 'driver' | 'rider' | 'merchant'; onDeleted: () => void; dark?: boolean }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const go = async () => {
    setBusy(true); setErr(null)
    try {
      await api('/me', { method: 'DELETE', scope, body: { confirm: typed.trim().toUpperCase() } })
      auth.clear(scope)
      onDeleted()
    } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <>
      <button type="button" className={`w-full py-3 text-center text-sm font-semibold ${dark ? 'text-night-mute' : 'text-ink-3'} hover:text-sos hover:underline`} onClick={() => setOpen(true)}>Delete account</button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} title="Delete your account?">
        <div className="space-y-4">
          <p className="text-sm text-ink-2">This erases your name, mobile number, email, birthdate, saved places and emergency contact, and signs you out on every phone. It cannot be undone.</p>
          <p className="text-sm text-ink-3">Records of past trips and orders are kept without your name or number, because the city and the rider groups must keep transaction records.</p>
          <div><label htmlFor="del-confirm" className="label">Type DELETE to confirm</label><input id="del-confirm" className="field font-mono uppercase" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
          {err && <Banner tone="error">{err}</Banner>}
          <button className="btn w-full bg-sos text-white disabled:opacity-50" disabled={busy || typed.trim().toUpperCase() !== 'DELETE'} onClick={go}>{busy ? <Spinner /> : 'Delete my account'}</button>
        </div>
      </Modal>
    </>
  )
}

function NameForm({ me, onSave }: { me: Me; onSave: (b: object) => Promise<void> }) {
  const [name, setName] = useState(() => nameFrom(me))
  const [err, setErr] = useState<string | null>(null)
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(nameBody(name)).catch((x) => setErr(x.message)) }}>
      <NameFields value={name} onChange={setName} idPrefix="acc" />
      <p className="text-xs text-ink-3">Use your real name. Drivers and riders see your first name during a trip.</p>
      {err && <Banner tone="error">{err}</Banner>}
      <button className="btn-brand w-full" disabled={!nameReady(name)}>Save</button>
    </form>
  )
}

function ContactForm({ me, onSave }: { me: Me; onSave: (b: object) => Promise<void> }) {
  const [n, setN] = useState(me.emergency_contact?.name ?? '')
  const [p, setP] = useState(me.emergency_contact?.phone ?? '')
  const [err, setErr] = useState<string | null>(null)
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ emergency_contact: n && p ? { name: n.trim(), phone: p.trim() } : null }).catch((x) => setErr(x.message)) }}>
      <p className="text-sm text-ink-3">Shown only to authorized responders if you press SOS during a trip.</p>
      <div><label htmlFor="ec-n" className="label">Contact name</label><input id="ec-n" className="field" value={n} onChange={(e) => setN(e.target.value)} /></div>
      <div><label htmlFor="ec-p" className="label">Mobile number</label><input id="ec-p" className="field tnum" inputMode="tel" value={p} onChange={(e) => setP(e.target.value)} required={!!n} /></div>
      {err && <Banner tone="error">{err}</Banner>}
      <button className="btn-brand w-full">Save</button>
      {me.emergency_contact && <button type="button" className="btn-quiet w-full" onClick={() => onSave({ emergency_contact: null }).catch((x) => setErr(x.message))}>Remove contact</button>}
    </form>
  )
}

export function History({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<{ data: Booking[] } | null>(null)
  useEffect(() => { api<{ data: Booking[] }>('/passenger/bookings', { scope: 'passenger' }).then(setData).catch(() => setData({ data: [] })) }, [])
  return (
    <Modal open onClose={onClose} title="Your trips">
      {!data ? <div className="py-8 text-center"><Spinner className="h-5 w-5 text-ink-3" /></div> : data.data.length === 0 ? <p className="py-8 text-center text-ink-3">No trips yet. Your rides will show up here.</p> : (
        <ul className="divide-y divide-line">{data.data.map((b) => (
          <li key={b.id} className="flex items-start gap-3 py-3.5">
            <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${b.status === 'completed' ? 'bg-brand' : 'bg-line-2'}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{b.destination.address ?? 'Trip'}</p>
              <p className="truncate text-sm text-ink-3">{dateTime(b.created_at)} · <span className="font-mono">{b.driver?.plate_no ?? '—'}</span> · {km(b.distance_m)}</p>
            </div>
            <div className="shrink-0 text-right">
              {b.fare_estimate != null && b.status === 'completed' && <p className="font-semibold tnum">{peso(b.fare_estimate)}</p>}
              <p className={`text-xs font-semibold ${b.status === 'completed' ? 'text-brand-700' : 'text-ink-3'}`}>{BOOKING_LABEL[b.status]}</p>
            </div>
          </li>
        ))}</ul>
      )}
    </Modal>
  )
}
