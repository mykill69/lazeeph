import ThemeToggle from '../../components/ThemeToggle'
import QuickLoginToggle from '../../components/QuickLoginToggle'
import { useEffect, useState } from 'react'
import { Banner, Modal, PushStatus, Spinner } from '../../components/ui'
import { IconBack, IconCamera, IconCheck, IconChevronRight, IconGift, IconHistory, IconLogout, IconMail, IconPhone, IconSettings, IconShield, IconTag, IconUser, IconUsers, IconWallet } from '../../components/icons'
import type { Promo } from '../../lib/food'
import { api, auth } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { BOOKING_LABEL, dateTime, km, peso } from '../../lib/format'
import type { usePush } from '../../lib/push'
import type { Booking } from './PassengerApp'
import GoogleButton from '../../components/GoogleButton'
import NativeSocialButtons from '../../components/NativeSocialButtons'
import { isNative, nativeProviders, type SocialProvider } from '../../lib/native'
import NameFields, { nameBody, nameFrom, nameReady } from '../../components/NameFields'
import { TrustedContactsPanel } from './TrustedContacts'
import WalletView from '../../components/WalletView'
import { LegalRows, LegalSheet, type LegalKey } from '../../components/LegalSheet'
import { useBackClose } from '../../lib/back'
import { Avatar, shrinkPhoto } from '../../components/Avatar'

export type Me = { id: number; name: string | null; first_name?: string | null; middle_initial?: string | null; last_name?: string | null; google_linked?: boolean; email_verified?: boolean; phone: string; email?: string | null; birthdate?: string | null; marketing_opt_in?: boolean; is_guest: boolean; emergency_contact: { name: string; phone: string } | null; profile_complete: boolean; avatar?: number | null }

/** Small status label used across Account and Settings. */
function Pill({ tone, children }: { tone: 'ok' | 'warn' | 'muted'; children: React.ReactNode }) {
  const look = tone === 'ok' ? 'bg-brand-50 text-brand-700' : tone === 'warn' ? 'bg-amber-100 text-amber-800' : 'bg-paper text-ink-3'
  return <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${look}`}>{tone === 'ok' && <IconCheck size={12} />}{children}</span>
}

/** One list row: icon, title, a line under it, and a pill or chevron at the end. Without onClick it is a plain row. */
function Row({ icon, title, sub, onClick, tone, end }: { icon: React.ReactNode; title: string; sub?: React.ReactNode; onClick?: () => void; tone?: string; end?: React.ReactNode }) {
  const body = <>
    <span className={`icon-tile ${tone ?? 'bg-paper text-ink-2'}`}>{icon}</span>
    <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span>{sub && <span className="block truncate text-sm text-ink-3">{sub}</span>}</span>
    {end}
    {onClick ? <IconChevronRight size={18} className="shrink-0 text-ink-4" /> : end ? <span className="w-[18px] shrink-0" aria-hidden /> : null}
  </>
  return onClick ? <button className="row-btn" onClick={onClick}>{body}</button> : <div className="flex w-full items-center gap-3.5 px-4 py-3.5">{body}</div>
}

const Divider = () => <div className="mx-4 border-t border-line" />
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="card overflow-hidden">
    <h2 className="px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-eyebrow text-ink-3">{title}</h2>
    {children}
  </section>
)

function ScreenHeader({ title, onBack, backLabel, action }: { title: string; onBack: () => void; backLabel: string; action?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 flex items-center gap-2 bg-paper/90 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
      <button className="grid h-11 w-11 place-items-center rounded-full hover:bg-line" onClick={onBack} aria-label={backLabel}><IconBack size={22} /></button>
      <h1 className="flex-1 text-lg font-semibold">{title}</h1>
      {action}
    </div>
  )
}

/** Full-screen account page: profile, safety, activity, sign out. Settings has its own screen (the gear). */
export function AccountScreen({ me, onChange, onClose, onLogout, push }: { me: Me; onChange: (m: Me) => void; onClose: () => void; onLogout: () => void; push: ReturnType<typeof usePush> }) {
  useBackClose(true, onClose)
  const { city, platform } = useConfig()
  // ?deals=1 (the Deals tile) and ?verify=1 (the reminder on Home) open their sheet straight away.
  const [sheet, setSheet] = useState<null | 'name' | 'email' | 'contact' | 'trusted' | 'history' | 'hotlines' | 'deals' | 'settings' | 'wallet' | 'photo'>(() => {
    const q = new URLSearchParams(window.location.search)
    return q.has('deals') ? 'deals' : q.has('verify') ? 'email' : null
  })
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !sheet && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [sheet, onClose])
  // The wallet is built but hidden from passengers until LazeePH turns it on (the server answers 404 until then).
  const [walletOn, setWalletOn] = useState(false)
  useEffect(() => { api('/passenger/wallet', { scope: 'passenger' }).then(() => setWalletOn(true)).catch(() => setWalletOn(false)) }, [])
  const save = async (body: object) => { const m = await api<Me>('/me', { method: 'PATCH', scope: 'passenger', body }); onChange(m); setSheet(null) }
  const verified = !!me.email_verified
  // Profile picture: the picked photo shows at once (optimistic) while it uploads; a failure puts the old one back.
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoErr, setPhotoErr] = useState<string | null>(null)
  const [photoDone, setPhotoDone] = useState<string | null>(null)
  const pickPhoto = async (file: File | undefined) => {
    if (!file) return
    setPhotoErr(null); setSheet(null)
    const preview = URL.createObjectURL(file)
    setPhotoPreview(preview); setPhotoBusy(true)
    try {
      const fd = new FormData(); fd.append('photo', await shrinkPhoto(file), 'photo.jpg')
      onChange(await api<Me>('/me/avatar', { method: 'POST', scope: 'passenger', body: fd }))
      setPhotoDone('Profile picture updated')
    } catch (e: any) { setPhotoErr(e.message ?? 'Could not save the picture. Try again.'); setSheet('photo') }
    finally { setPhotoBusy(false); setPhotoPreview(null); URL.revokeObjectURL(preview) }
  }
  const removePhoto = async () => {
    setPhotoErr(null); setPhotoBusy(true); setSheet(null)
    try { onChange(await api<Me>('/me/avatar', { method: 'DELETE', scope: 'passenger' })); setPhotoDone('Profile picture removed') }
    catch (e: any) { setPhotoErr(e.message); setSheet('photo') }
    finally { setPhotoBusy(false) }
  }
  useEffect(() => { if (!photoDone) return; const t = setTimeout(() => setPhotoDone(null), 2500); return () => clearTimeout(t) }, [photoDone])
  const [legal, setLegal] = useState<LegalKey | null>(null)
  return (
    <div className="screen-in fixed inset-0 z-40 overflow-y-auto bg-paper" role="dialog" aria-modal="true" aria-label="Account">
      <ScreenHeader title="Account" onBack={onClose} backLabel="Back to map"
        action={<button className="grid h-11 w-11 place-items-center rounded-full hover:bg-line" aria-label="Settings" onClick={() => setSheet('settings')}><IconSettings size={22} /></button>} />
      <div className="mx-auto max-w-lg space-y-4 px-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <section className="card flex items-center gap-4 p-4">
          <button onClick={() => setSheet('photo')} className="relative shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand/40" aria-label={me.avatar ? 'Change profile picture' : 'Add a profile picture'}>
            <Avatar name={me.name} version={me.avatar} scope="passenger" preview={photoPreview} className="h-16 w-16 bg-brand text-xl text-white" />
            <span className="absolute -bottom-0.5 -right-0.5 grid h-7 w-7 place-items-center rounded-full bg-white text-brand-700 shadow-card ring-2 ring-white"><IconCamera size={15} /></span>
            {photoBusy && <span className="absolute inset-0 grid place-items-center rounded-full bg-black/35"><Spinner className="h-5 w-5 text-white" /></span>}
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xl font-bold tracking-tightish">{me.name}</p>
            <div className="mt-1">{verified ? <Pill tone="ok">Verified account</Pill> : <Pill tone="warn">Not verified</Pill>}</div>
          </div>
        </section>

        {!verified && (
          <button onClick={() => setSheet('email')} className="flex w-full items-center gap-3.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-left">
            <span className="icon-tile bg-amber-100 text-amber-800"><IconShield size={20} /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-amber-900">Verify your account</span>
              <span className="block text-sm text-amber-800">{me.email ? `Confirm ${me.email}` : 'Add your email and confirm it'}</span>
            </span>
            <IconChevronRight size={18} className="shrink-0 text-amber-700" />
          </button>
        )}

        <Section title="Profile">
          <Row icon={<IconUser size={20} />} title="Name" sub={me.name} onClick={() => setSheet('name')} />
          <Divider />
          <Row icon={<IconPhone size={20} />} title="Mobile number" sub={<span className="tnum">{me.phone}</span>} end={<Pill tone="ok">Confirmed</Pill>} />
          <Divider />
          <Row icon={<IconMail size={20} />} title="Email" sub={me.email ?? 'Not added yet'} onClick={() => setSheet('email')}
            end={me.email ? (verified ? <Pill tone="ok">Confirmed</Pill> : <Pill tone="warn">Not confirmed</Pill>) : undefined} />
        </Section>

        <Section title="Safety">
          <Row icon={<IconUser size={20} />} title="Emergency contact" sub={me.emergency_contact ? `${me.emergency_contact.name} · ${me.emergency_contact.phone}` : 'Not set. Add someone responders can call'}
            onClick={() => setSheet('contact')} tone={me.emergency_contact ? undefined : 'bg-amber-100 text-amber-800'} />
          <Divider />
          <Row icon={<IconUsers size={20} />} title="Trusted contacts" sub="Family or friends who can follow rides you share" onClick={() => setSheet('trusted')} tone="bg-brand-50 text-brand-700" />
          <Divider />
          <Row icon={<IconPhone size={20} />} title="Emergency hotlines" sub={city.emergency_contacts.map((c) => c.label).join(' · ') || 'City numbers'} onClick={() => setSheet('hotlines')} tone="bg-sos-soft text-sos" />
          <p className="flex items-start gap-3 border-t border-line px-4 py-3.5 text-sm text-ink-3"><IconShield size={18} className="mt-0.5 shrink-0 text-brand" />To check a driver, scan the QR code on their LazeePH driver ID with your phone camera.</p>
        </Section>

        <Section title="Activity">
          <Row icon={<IconHistory size={20} />} title="Your trips" sub="Past bookings and receipts" onClick={() => setSheet('history')} />
          <Divider />
          <Row icon={<IconGift size={20} />} title="Deals and referrals" sub="Your vouchers and your code to share" onClick={() => setSheet('deals')} tone="bg-orange-50 text-orange-700" />
          {walletOn && <><Divider /><Row icon={<IconWallet size={20} />} title="Wallet" sub="Balance, cash-in and history" onClick={() => setSheet('wallet')} /></>}
        </Section>

        <Section title="Legal"><LegalRows onOpen={setLegal} /></Section>

        <section className="card overflow-hidden">
          <Row icon={<IconSettings size={20} />} title="Settings" sub="Notifications, fingerprint sign-in, appearance" onClick={() => setSheet('settings')} />
          <Divider />
          <button className="row-btn font-semibold text-sos hover:bg-sos-soft" onClick={onLogout}>
            <span className="icon-tile bg-sos-soft"><IconLogout size={20} /></span><span className="flex-1">Sign out</span>
          </button>
        </section>
        <DeleteAccount scope="passenger" onDeleted={() => window.location.reload()} />
        <p className="pt-2 text-center text-xs text-ink-4">{city.app_name} · Rides by drivers verified by LazeePH · {city.name}</p>
      </div>

      <LegalSheet doc={legal} onClose={() => setLegal(null)} />
      <Modal open={sheet === 'photo'} onClose={() => setSheet(null)} title="Profile picture">
        <div className="space-y-3">
          {photoErr && <Banner tone="error">{photoErr}</Banner>}
          <p className="text-sm text-ink-3">Only you see it for now. We keep it encrypted and remove the photo's location data.</p>
          <label className="btn-primary flex w-full cursor-pointer items-center justify-center gap-2"><IconCamera size={18} />Take a photo
            <input type="file" accept="image/*" capture="user" className="sr-only" onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = '' }} /></label>
          <label className="btn-ghost flex w-full cursor-pointer items-center justify-center">Choose from gallery
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = '' }} /></label>
          {!!me.avatar && <button className="w-full py-2 text-sm font-semibold text-sos" onClick={removePhoto}>Remove picture</button>}
        </div>
      </Modal>
      {photoDone && <div role="status" className="fixed inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-50 mx-auto w-fit rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-white shadow-lg">{photoDone}</div>}
      <Modal open={sheet === 'name'} onClose={() => setSheet(null)} title="Your name"><NameForm me={me} onSave={save} /></Modal>
      <Modal open={sheet === 'email'} onClose={() => setSheet(null)} title={verified ? 'Email' : 'Verify your account'}>
        <EmailPanel email={me.email ?? null} verified={verified} googleId={platform.google_client_id ?? null} onChange={onChange} />
      </Modal>
      <Modal open={sheet === 'contact'} onClose={() => setSheet(null)} title="Emergency contact"><ContactForm me={me} onSave={save} /></Modal>
      <Modal open={sheet === 'trusted'} onClose={() => setSheet(null)} title="Trusted contacts"><TrustedContactsPanel /></Modal>
      {sheet === 'wallet' && <Modal open onClose={() => setSheet(null)} title="Wallet"><WalletView path="/passenger/wallet" scope="passenger" who="passenger" /></Modal>}
      <Modal open={sheet === 'hotlines'} onClose={() => setSheet(null)} title="Emergency hotlines">
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
          {city.emergency_contacts.map((c) => <a key={c.number} href={`tel:${c.number}`} className="flex items-center justify-between px-4 py-3.5 font-medium hover:bg-paper"><span>{c.label}</span><span className="font-semibold text-sos tnum">{c.number}</span></a>)}
        </div>
      </Modal>
      {sheet === 'history' && <History onClose={() => setSheet(null)} />}
      <Modal open={sheet === 'deals'} onClose={() => setSheet(null)} title="Deals and referrals"><Deals /></Modal>
      {sheet === 'settings' && <SettingsScreen push={push} onClose={() => setSheet(null)} />}
    </div>
  )
}

/** Settings: its own screen, opened from the gear in Account. */
function SettingsScreen({ push, onClose }: { push: ReturnType<typeof usePush>; onClose: () => void }) {
  useBackClose(true, onClose)
  const { city } = useConfig()
  return (
    <div className="screen-in fixed inset-0 z-50 overflow-y-auto bg-paper" role="dialog" aria-modal="true" aria-label="Settings">
      <ScreenHeader title="Settings" onBack={onClose} backLabel="Back to account" />
      <div className="mx-auto max-w-lg space-y-4 px-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <Section title="Notifications"><div className="px-4 pb-4 pt-2"><PushStatus push={push} bare /></div></Section>
        {isNative && <Section title="Sign-in"><div className="px-4 pb-4 pt-2"><QuickLoginToggle role="passenger" bare /></div></Section>}
        <Section title="Appearance"><div className="px-4 pb-4 pt-2"><ThemeToggle hideLabel /></div></Section>
        <p className="pt-2 text-center text-xs text-ink-4">{city.app_name} · {city.name}</p>
      </div>
    </div>
  )
}

type DealsData = { referral_code: string; vouchers: Promo[]; programmes: { owner: string | null; friend_gets: string; you_get: string }[] }

/**
 * Promos are paid for by the store that runs them, or by LazeePH for its own promos.
 * A friend uses your code at a store with a referral reward; when their order is delivered you get a voucher there.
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
    <div className="space-y-6">
      {/* The one action here: share the code. */}
      <section className="rounded-[20px] bg-white p-4 shadow-card">
        <p className="t-caption font-semibold uppercase tracking-eyebrow text-ink-3">Your referral code</p>
        <p className="mt-2 font-mono text-[28px] font-semibold leading-tight tracking-widest text-ink">{d.referral_code}</p>
        <p className="mt-2 t-body text-ink-3">A friend enters it at checkout at a store below. When their order is delivered, you get a voucher there.</p>
        <button className="btn-brand mt-4 w-full" onClick={share}>{copied ? <><IconCheck size={18} />Copied</> : 'Share my code'}</button>
      </section>

      <section>
        <h3 className="t-headline mb-2">Your vouchers</h3>
        {!d.vouchers.length ? <p className="rounded-[20px] bg-white px-4 py-4 t-body text-ink-3 shadow-card">No vouchers yet. Share your code to earn some.</p> : (
          <ul className="divide-y divide-line overflow-hidden rounded-[20px] bg-white shadow-card">{d.vouchers.map((v) => (
            <li key={v.id} className="flex min-h-[56px] items-center gap-4 px-4 py-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-brand-50 text-brand-700"><IconTag size={18} /></span>
              <span className="min-w-0 flex-1"><span className="block t-body font-semibold">{v.summary}</span><span className="block t-caption text-ink-3">At {v.owner}{v.ends_at ? ` · until ${dateTime(v.ends_at)}` : ''}</span></span>
              <span className="shrink-0 font-mono t-body font-semibold">{v.code}</span>
            </li>
          ))}</ul>
        )}
      </section>

      <section>
        <h3 className="t-headline mb-2">Where referrals work</h3>
        {!d.programmes.length ? <p className="rounded-[20px] bg-white px-4 py-4 t-body text-ink-3 shadow-card">No store runs a referral reward right now.</p> : (
          <ul className="divide-y divide-line overflow-hidden rounded-[20px] bg-white shadow-card">{d.programmes.map((p, i) => (
            <li key={i} className="px-4 py-2 min-h-[56px]"><p className="t-body font-semibold">{p.owner}</p><p className="t-caption text-ink-3">Your friend gets {p.friend_gets} · you get {p.you_get} off</p></li>
          ))}</ul>
        )}
      </section>
      <p className="t-caption text-ink-3">Deals are offered and paid for by the stores themselves, or by LazeePH.</p>
    </div>
  )
}

/**
 * The email sheet: add, confirm or change the email. The account becomes "Verified" once the email is confirmed,
 * by a link we email or by signing in with Google (or Apple on iPhone), whose emails are already confirmed.
 */
function EmailPanel({ email, verified, googleId, onChange }: { email: string | null; verified: boolean; googleId: string | null; onChange: (m: Me) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [editing, setEditing] = useState(!email)
  const [value, setValue] = useState('')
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
  useEffect(() => { if (verified) { setSent(false); setDevLink(null) } }, [verified])
  const send = async (newEmail?: string) => {
    setBusy(true); setErr(null)
    try {
      const r = await api<{ sent: boolean; verified?: boolean; dev_link?: string }>('/me/email/verify', { method: 'POST', scope: 'passenger', body: newEmail ? { email: newEmail } : {} })
      setSent(!r.verified); setEditing(false); setValue(''); setDevLink(r.dev_link ?? null)
      await refresh()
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
  const valid = /^\S+@\S+\.\S+$/.test(value.trim()) && value.trim().toLowerCase() !== email
  const webGoogle = !isNative && googleId

  if (busy) return <div className="grid h-32 place-items-center"><Spinner className="h-6 w-6 text-ink-3" /></div>
  return (
    <div className="space-y-4">
      {editing ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid) send(value.trim()) }}>
          <p className="text-sm text-ink-3">{email
            ? <>We'll send a link to the new email to confirm it{verified ? <>, and let {email} know it was changed</> : null}.</>
            : 'Add your email and confirm it with the link we send. That makes your account Verified. Your mobile number is already confirmed.'}</p>
          <div>
            <label htmlFor="acc-email" className="label">{email ? 'New email' : 'Your email'}</label>
            <input id="acc-email" className="field" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
              placeholder="you@example.com" value={value} onChange={(e) => setValue(e.target.value)} required maxLength={120} autoFocus />
          </div>
          <button className="btn-brand w-full" disabled={!valid}>Send confirmation link</button>
          {email && <button type="button" className="btn-quiet w-full" onClick={() => { setEditing(false); setValue(''); setErr(null) }}>Cancel</button>}
        </form>
      ) : <>
        <div className="flex items-center gap-3 rounded-2xl border border-line px-4 py-3.5">
          <IconMail size={20} className="shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 truncate font-semibold">{email}</span>
          {verified ? <Pill tone="ok">Confirmed</Pill> : <Pill tone="warn">Not confirmed</Pill>}
        </div>
        {!verified && (sent
          ? <Banner tone="ok">Link sent. Open it from your inbox on any device; it works for 24 hours. Not there? Check your spam folder.</Banner>
          : <p className="text-sm text-ink-3">Confirm this email with the link we send. That makes your account Verified.</p>)}
        {devLink && !verified && (
          <div className="space-y-2.5 rounded-2xl border border-dashed border-amber-400 bg-amber-50 p-4 text-amber-900">
            <p className="text-sm"><b>Test mode.</b> Email isn't connected yet, so the link is here instead of your inbox.</p>
            <button type="button" className="btn-ink w-full" onClick={confirmHere}>Open the confirmation link</button>
          </div>
        )}
        {!verified && <button type="button" className="btn-brand w-full" onClick={() => send()}>{sent ? 'Send the link again' : 'Send confirmation link'}</button>}
        <button type="button" className="btn-quiet w-full" onClick={() => setEditing(true)}>{verified ? 'Change email' : 'Use a different email'}</button>
      </>}
      {!verified && (webGoogle ? <GoogleButton clientId={googleId} onCredential={(c) => link('google', c)} />
        : providers.length ? <NativeSocialButtons providers={providers} onToken={link} onError={setErr} /> : null)}
      {err && <Banner tone="error">{err}</Banner>}
    </div>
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
          <p className="text-sm text-ink-3">Records of past trips and orders are kept without your name or number, because LazeePH must keep transaction records by law.</p>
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
