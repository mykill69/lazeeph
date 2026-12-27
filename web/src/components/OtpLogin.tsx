import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, auth, type Scope } from '../lib/api'
import { useConfig } from '../lib/config'
import { TrikeIcon } from './icons'
import { BrandLockup } from './Brand'
import { Banner, Spinner } from './ui'
import LogoLoader from './LogoLoader'
import GoogleButton from './GoogleButton'
import NativeSocialButtons from './NativeSocialButtons'
import { isNative, nativeProviders, type SocialProvider } from '../lib/native'
import { cancelled, enableQuick, forgetQuickHere, quickAvailable, quickOn, quickOwner, quickSignIn } from '../lib/quickLogin'

/** "917 123 4567" typed after the fixed +63 prefix → "+63 917 123 4567"; numbers already starting with 0 or + are kept. */
const withCountryCode = (raw: string) => (/^\s*(\+|0)/.test(raw) ? raw.trim() : `+63 ${raw.trim()}`)

/** Phone + one-time code sign-in shared by the passenger and driver apps. */
export default function OtpLogin({ role, dark = false, onDone, title, subtitle }: { role: 'passenger' | 'driver' | 'merchant' | 'rider'; dark?: boolean; onDone: (user: any) => void; title: string; subtitle: string }) {
  const { city, platform } = useConfig()
  // Continue with Google / Sign in with Apple (passengers only). The first time, that account is linked to a phone verified below.
  // Browser: Google's own button. Store apps: the phone's Google and Apple sign-in sheets (Apple only on iPhone).
  const googleId = role === 'passenger' && !isNative ? platform.google_client_id : null
  const providers = role === 'passenger' && isNative ? nativeProviders() : []
  const [google, setGoogle] = useState<{ link: string; email: string; provider: SocialProvider } | null>(null)
  const [gBusy, setGBusy] = useState(false)
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'phone' | 'code' | 'offer'>('phone')
  const [quick, setQuick] = useState(() => quickOn(role))
  const signedIn = useRef<any>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [devCode, setDevCode] = useState<string | null>(null)
  const full = withCountryCode(phone)

  // Resend: allowed again after a short wait, so people don't tap it ten times (each text costs money).
  const [resendIn, setResendIn] = useState(0)
  useEffect(() => {
    if (resendIn <= 0) return
    const t = window.setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => window.clearTimeout(t)
  }, [resendIn])
  const [resent, setResent] = useState(false)
  const send = async (again = false) => {
    setBusy(true); setErr(null)
    try {
      const r = await api<{ dev_code?: string; dev_hint?: string }>('/auth/otp/request', { body: { phone: full, role } })
      if (r.dev_hint) { setErr(`Development mode: ${r.dev_hint}`); return } // stay on the number step
      setDevCode(r.dev_code ?? null); setStep('code'); setResendIn(45); setResent(again)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const request = (e: React.FormEvent) => { e.preventDefault(); send() }
  const verify = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      const r = await api<{ token: string; user: any }>('/auth/otp/verify', { body: { phone: full, code, role, city: city.slug, device_name: `${role}-web`, social_link: google?.link } })
      auth.set(role as Scope, r.token)
      // Another account signed in on this phone: the saved fingerprint sign-in was theirs, forget it here.
      if (quickOn(role) && quickOwner(role) !== r.user?.id) await forgetQuickHere(role)
      // First OTP on this phone: offer the phone's fingerprint / face unlock so the next sign-in needs no SMS.
      if (!quickOn(role) && await quickAvailable()) { signedIn.current = r.user; setStep('offer') } else onDone(r.user)
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const finger = async () => {
    setBusy(true); setErr(null)
    try { onDone(await quickSignIn(role)) } catch (e: any) { if (!cancelled(e)) setErr(e.message); setQuick(quickOn(role)) } finally { setBusy(false) }
  }
  // Turned on here: ask for the fingerprint as soon as the screen opens, like banking apps.
  const asked = useRef(false)
  // Not right after pressing Sign out (the person may be handing the phone to someone else).
  useEffect(() => {
    const justOut = sessionStorage.getItem('klik.signedOut') === role
    sessionStorage.removeItem('klik.signedOut')
    if (quick && !asked.current && !justOut) { asked.current = true; finger() }
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const turnOn = async () => {
    setBusy(true); setErr(null)
    try { await enableQuick(role); onDone(signedIn.current) } catch (e: any) { if (cancelled(e)) onDone(signedIn.current); else setErr(e.message) } finally { setBusy(false) }
  }

  const withSocial = async (provider: SocialProvider, credential: string) => {
    setGBusy(true); setErr(null)
    try {
      const r = await api<{ token?: string; user?: any; needs_phone?: boolean; link?: string; email?: string }>(`/auth/${provider}`, { body: { credential, device_name: `${role}-${isNative ? 'app' : 'web'}` } })
      if (r.token) { auth.set(role as Scope, r.token); onDone(r.user) }
      else if (r.link) setGoogle({ link: r.link, email: r.email ?? '', provider })
    } catch (e: any) { setErr(e.message) } finally { setGBusy(false) }
  }

  const muted = dark ? 'text-night-mute' : 'text-ink-3'
  const field = dark ? 'field border-night-line bg-night-2 text-night-text placeholder:text-night-mute focus:border-night-mute focus:ring-white/10' : 'field'

  const fingerIcon = <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 11v4M8.5 7.5A5 5 0 0 1 17 11v1.5M7 11a5 5 0 0 1 .3-1.7M7 14v-3M10 20c-1-1.5-1.5-3.2-1.5-5V11a3.5 3.5 0 0 1 7 0v2M15.5 16.5c-.2 1.3-.6 2.5-1.2 3.5M4.5 9A8 8 0 0 1 19.5 9M4 13v-1" /></svg>
  const offerStep = (
    <div className="space-y-4 text-center">
      <span className={`mx-auto grid h-16 w-16 place-items-center rounded-2xl ${dark ? 'bg-night-2 text-amber-300' : 'bg-brand/10 text-brand'}`}><span className="scale-150">{fingerIcon}</span></span>
      <h2 className="text-xl font-semibold">Sign in faster next time?</h2>
      <p className={`text-sm ${muted}`}>Use this phone's fingerprint or face unlock instead of waiting for a text. Your fingerprint and face stay on your phone; {city.app_name} never sees them. You can turn it off any time in your account.</p>
      {err && <Banner tone="error" dark={dark}>{err}</Banner>}
      <button type="button" className={`${dark ? 'btn-light' : 'btn-brand'} w-full`} disabled={busy} onClick={turnOn}>{busy ? <Spinner /> : 'Use fingerprint or face unlock'}</button>
      <button type="button" className={`w-full py-2 text-sm font-semibold ${muted} hover:underline`} disabled={busy} onClick={() => onDone(signedIn.current)}>Not now</button>
    </div>
  )
  const phoneStep = (
    <form onSubmit={request} className="space-y-4">
      {quick && <>
        <button type="button" className={`${dark ? 'btn-light' : 'btn-brand'} flex w-full items-center justify-center gap-2`} disabled={busy} onClick={finger}>{busy ? <Spinner /> : <>{fingerIcon}Sign in with fingerprint or face</>}</button>
        <div className={`flex items-center gap-3 text-xs font-semibold uppercase tracking-wider ${muted}`} aria-hidden><span className="h-px flex-1 bg-current opacity-20" />or use your number<span className="h-px flex-1 bg-current opacity-20" /></div>
      </>}
      {google && <Banner tone="ok">{google.provider === 'apple' ? 'Apple ID' : google.provider === 'facebook' ? 'Facebook account' : 'Google account'} {google.email && <b>{google.email}</b>} is ready. Add your mobile number once to finish: drivers and riders need it to reach you. <button type="button" className="font-semibold underline" onClick={() => setGoogle(null)}>Cancel</button></Banner>}
      <div>
        <label htmlFor="phone" className={`label ${dark ? 'text-night-mute' : ''}`}>Mobile number</label>
        <div className="relative">
          <span className={`pointer-events-none absolute inset-y-0 left-0 flex items-center gap-3 pl-4 font-semibold tnum ${dark ? 'text-night-text' : 'text-ink'}`}>
            +63<span className={`h-6 w-px ${dark ? 'bg-night-line' : 'bg-line-2'}`} aria-hidden />
          </span>
          <input id="phone" className={`${field} pl-[4.6rem] text-[17px] tnum`} inputMode="tel" autoComplete="tel-national" placeholder="917 123 4567"
            value={phone} onChange={(e) => setPhone(e.target.value)} required autoFocus={!quick} />
        </div>
      </div>
      {err && <Banner tone="error" dark={dark}>{err}</Banner>}
      <button className={`${quick ? (dark ? 'btn-night' : 'btn-ghost') : dark ? 'btn-light' : 'btn-brand'} w-full`} disabled={busy || phone.replace(/\D/g, '').length < 10}>{busy && !quick ? <Spinner /> : 'Continue'}</button>
      <p className={`text-xs leading-relaxed ${muted}`}>
        We'll text you a 6-digit code. {google ? `After this, ${google.provider === 'apple' ? 'Apple' : google.provider === 'facebook' ? 'Facebook' : 'Google'} alone signs you in.` : role === 'passenger' ? `Your number is verified so drivers, riders and stores know every booking is real.` : role === 'rider' ? 'New riders apply with a valid ID after signing in.' : 'Use the number registered with your accreditation.'}
      </p>
      {(googleId || providers.length > 0) && !google && (
        <>
          <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-ink-4" aria-hidden><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
          {googleId && <GoogleButton clientId={googleId} onCredential={(c) => withSocial('google', c)} />}
          {providers.length > 0 && <NativeSocialButtons providers={providers} onToken={withSocial} onError={setErr} />}
        </>
      )}
      {gBusy && <LogoLoader />}
    </form>
  )
  const codeStep = (
    <form onSubmit={verify} className="space-y-4">
      <div>
        <label htmlFor="code" className={`label ${dark ? 'text-night-mute' : ''}`}>Enter the code sent to <span className="tnum font-semibold">{full}</span></label>
        <input id="code" className={`${field} h-16 text-center text-[28px] font-semibold tracking-[0.6em] tnum`} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus placeholder="······" />
      </div>
      {devCode && <Banner tone="warn" dark={dark}>Development mode, SMS is not connected. Your code is <b className="font-mono">{devCode}</b>.</Banner>}
      {err && <Banner tone="error" dark={dark}>{err}</Banner>}
      <button className={`${dark ? 'btn-light' : 'btn-brand'} w-full`} disabled={busy || code.length < 6}>{busy ? <Spinner /> : 'Verify'}</button>
      <p className={`text-center text-sm ${muted}`} aria-live="polite">
        {resent && resendIn > 0 ? 'New code sent. ' : 'Didn’t get the code? '}
        {resendIn > 0
          ? <span className="tnum">Resend in {resendIn}s</span>
          : <button type="button" className={`font-semibold underline ${dark ? 'text-night-text' : 'text-brand'}`} disabled={busy} onClick={() => { setCode(''); send(true) }}>Resend code</button>}
      </p>
      {busy && <LogoLoader tone={dark ? 'night' : 'brand'} />}
      <button type="button" className={`w-full py-2 text-sm font-semibold ${muted} hover:underline`} onClick={() => { setStep('phone'); setCode(''); setErr(null) }}>Change number</button>
    </form>
  )

  if (dark) return (
    <div className="flex min-h-full flex-col bg-night px-6 pb-8 pt-[max(1.5rem,env(safe-area-inset-top))] text-night-text">
      <Link to="/" className="self-start" aria-label={city.app_name}><BrandLockup tone="night" size={34} title={city.app_name} /></Link>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-night-text text-night"><TrikeIcon size={32} /></div>
        <h1 className="mt-6 text-[28px] font-semibold leading-tight">{title}</h1>
        <p className="mb-8 mt-1.5 text-night-mute">{subtitle}</p>
        {step === 'phone' ? phoneStep : step === 'offer' ? offerStep : codeStep}
      </div>
    </div>
  )

  return (
    <div className="flex min-h-full flex-col bg-white text-ink">
      <header className="rounded-b-[32px] bg-gradient-to-br from-brand-600 to-brand-800 px-6 pb-9 pt-[max(1.25rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto max-w-sm">
          <Link to="/" className="inline-flex items-center gap-2.5" aria-label={city.app_name}>
            <BrandLockup tone="white" size={40} title={city.app_name} />
          </Link>
          {role === 'passenger' && <p className="mt-8 text-[13px] font-semibold text-white/75">{step === 'phone' ? 'Step 1 of 3 · Mobile number' : step === 'offer' ? 'Almost done' : 'Step 2 of 3 · Verify'}</p>}
          <h1 className={`${role === 'passenger' ? 'mt-1' : 'mt-10'} text-[30px] font-bold leading-[1.1] tracking-tightish`}>{step === 'phone' ? title : step === 'offer' ? 'You’re signed in' : 'Check your messages'}</h1>
          <p className="mt-2 text-white/85">{step === 'phone' ? subtitle : step === 'offer' ? 'One more choice.' : 'The code expires in 5 minutes.'}</p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-sm flex-1 px-6 pb-10 pt-8">{step === 'phone' ? phoneStep : step === 'offer' ? offerStep : codeStep}</main>
      <p className="px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center text-xs text-ink-4">{city.app_name} · Rides, food and pabakal in {city.name}</p>
    </div>
  )
}
