import ThemeToggle from '../../components/ThemeToggle'
import { ActionButtons, tripAction } from '../../components/ActionButtons'
import ShoppingList from '../../components/ShoppingList'
import { BulletLines } from '../../components/ItemRows'
import { useNativeBanners } from '../../lib/banners'
import { useKeepAlive } from '../../lib/keepAlive'
import LogoLoader from '../../components/LogoLoader'
import WaitingRide from '../../components/WaitingRide'
import FaceCheck from '../../components/FaceCheck'
import { DocPhoto } from '../../components/DocCamera'
import { DocumentsPrivacyNotice } from '../../components/PrivacyNotice'
import QuickLoginToggle from '../../components/QuickLoginToggle'
import { useCallback, useEffect, useRef, useState } from 'react'
import OtpLogin from '../../components/OtpLogin'
import Splash from '../../components/Splash'
import Chat from '../../components/Chat'
import LedgerView from '../../components/LedgerView'
import { php } from '../../lib/billing'
import WalletView from '../../components/WalletView'
import { Banner, DemoBadge, Modal, PrivateImage, PushPrompt, PushStatus, Spinner, Toast } from '../../components/ui'
import { IconBowl, IconCheck, IconFile, IconParcel, IconReceipt, IconStar, IconStore, vehicleOf } from '../../components/icons'
import { locationSignals } from '../../lib/native'
import { api, ApiError, auth } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { useGeolocation, usePoll, type Fix } from '../../lib/hooks'
import { useUnreadMessages } from '../../lib/inbox'
import { DeleteAccount } from '../passenger/Account'
import { LegalLink } from '../../components/LegalSheet'
import { ago, dateTime, km, peso } from '../../lib/format'
import { unlinkPush, useAppManifest, usePush, useServiceWorkerMessages } from '../../lib/push'
import type { FoodOrder } from '../../lib/food'
import { useSearchParams } from 'react-router-dom'
import { ActiveJobMap, JobsMap } from './RiderMap'

type RiderCard = {
  name: string | null; code: string | null; vehicle: string; plate_no: string | null
  rating_avg: number; rating_count: number; jobs_count: number
  status: 'pending' | 'active' | 'rejected' | 'suspended'; review_note: string | null; face_status?: 'needed' | 'passed' | 'failed' | null; vehicle_type: string; is_online: boolean; billing_hold?: boolean; probation_max?: number | null
  verified?: boolean; device_ok?: boolean; verified_at?: string | null; licence_class?: string | null; licence_expires_on?: string | null; licence_last4?: string | null
  registration_expires_on?: string | null; has_orcr?: boolean; approve_at?: string | null
}
type Me = {
  user: { name: string | null; phone: string; emergency_contact?: { name: string; phone: string } | null }
  rider: RiderCard | null
  today: { jobs: number; earned: number } | null
  vehicles: Record<string, string>
  id_types: string[]
  licence_classes: Record<string, string>
  reads_documents?: boolean
}
type Job = {
  id: number; reference: string; type: 'store' | 'pabakal' | 'padala'; status: string
  parcel: { size: string; kg?: number | null; fee_payer: 'sender' | 'receiver'; declared_value: number | null } | null; discount: number
  pickup: { name: string; address: string | null; lat: number; lng: number }
  drop: { area: string | null; lat: number; lng: number }
  to_pickup_m: number; distance_m: number | null; delivery_fee: number; lazeeph_fee?: number | null
  request_text: string | null; budget: number | null; items_count: number; subtotal: number; total: number
  /** Pabakal at more than one store: the other stores' names and places. */ extra_stores?: string[]; stops?: { name: string; lat: number; lng: number; items?: string | null }[]
  ready_in_min: number | null; posted_at: string
}

const field = 'field border-night-line bg-night-2 text-night-text placeholder:text-night-mute focus:border-night-mute focus:ring-white/10'

function beep() {
  try {
    const c = new AudioContext()
    ;[0, 0.2].forEach((t, i) => { const o = c.createOscillator(); o.frequency.value = [988, 1319][i]; o.connect(c.destination); o.start(c.currentTime + t); o.stop(c.currentTime + t + 0.15) })
  } catch { /* ignore */ }
  navigator.vibrate?.([250, 120, 250])
}

/** Rider app: freelance delivery riders take Kaon deliveries and Pabakal ("buy it for me") jobs. */
export default function RiderApp() {
  const [authed, setAuthed] = useState(!!auth.get('rider'))
  const [me, setMe] = useState<Me | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useAppManifest('rider')
  const load = useCallback(() => api<Me>('/rider/me', { scope: 'rider' }).then((m) => { setMe(m); setErr(null) }).catch((e: ApiError) => setErr(e.message)), [])
  useEffect(() => { if (authed) load() }, [authed, load])
  useEffect(() => {
    const h = (e: Event) => (e as CustomEvent).detail === 'rider' && (setAuthed(false), setMe(null))
    window.addEventListener('trisakay:logout', h)
    return () => window.removeEventListener('trisakay:logout', h)
  }, [])
  const logout = async () => { await unlinkPush('rider'); api('/auth/logout', { method: 'POST', scope: 'rider' }).catch(() => {}); auth.clear('rider'); setMe(null); setAuthed(false) }

  return (
    <div className="h-full bg-night text-night-text">
      <Splash app="rider" tone="night" />
      {!authed ? <OtpLogin role="rider" dark title="Deliver with us." subtitle="Deliver Kaon orders, Pabakal and Padala on your own time. Sign in with your mobile number." onDone={() => setAuthed(true)} />
        : !me ? <div className="grid h-full place-items-center px-8 text-center">{err ? <div><p className="text-night-mute">{err}</p><button className="btn-night mt-4" onClick={logout}>Sign out</button></div> : <LogoLoader tone="night" label="Getting your jobs ready" />}</div>
        : !me.rider || me.rider.status === 'rejected' ? <ApplyForm me={me} onDone={load} onLogout={logout} />
        : me.rider.status === 'pending' && (me.rider.face_status === 'needed' || me.rider.face_status === 'failed') ? <FaceCheck onPassed={load} />
        : me.rider.status !== 'active' ? <Waiting me={me} onRefresh={load} onLogout={logout} />
        : me.rider.device_ok === false ? <MoveDevice onMoved={load} onLogout={logout} />
        : <Work me={me} reload={load} onLogout={logout} />}
    </div>
  )
}

// ---------------------------------------------------------------- Application

function ApplyForm({ me, onDone, onLogout }: { me: Me; onDone: () => void; onLogout: () => void }) {
  const [name, setName] = useState(me.user.name ?? '')
  const [vehicle, setVehicle] = useState(me.rider?.vehicle_type ?? 'motorcycle')
  const [plate, setPlate] = useState('')
  const [idType, setIdType] = useState(me.id_types[0])
  const [idNo, setIdNo] = useState('')
  const [idPhoto, setIdPhoto] = useState<File | null>(null)
  const [licClass, setLicClass] = useState('non_professional')
  const [licExp, setLicExp] = useState('')
  const [orPhoto, setOrPhoto] = useState<File | null>(null)
  const [crPhoto, setCrPhoto] = useState<File | null>(null)
  const [regExp, setRegExp] = useState('')
  const today = new Date().toLocaleDateString('en-CA')   // yyyy-mm-dd, local time
  const [agree, setAgree] = useState(false)
  const [privacy, setPrivacy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const needsPlate = vehicle === 'motorcycle' || vehicle === 'tricycle'
  const reads = needsPlate && !!me.reads_documents   // the server reads the licence number and dates from the photos

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null)
    if (!idPhoto) { setErr(needsPlate ? "Add a clear photo of your driver's licence. Your face on it must be easy to see." : 'Add a clear photo of your ID. Your face on it must be easy to see.'); return }
    if (needsPlate && (!orPhoto || !crPhoto)) { setErr('Add a photo of your OR (Official Receipt) and your CR (Certificate of Registration).'); return }
    const fd = new FormData()
    fd.append('privacy_consent', privacy ? '1' : '0')
    fd.append('name', name.trim())
    fd.append('vehicle_type', vehicle); if (needsPlate) fd.append('plate_no', plate)
    fd.append('id_type', needsPlate ? "Driver's license" : idType); if (!reads) fd.append('id_number', idNo); fd.append('id_photo', idPhoto)
    if (needsPlate) {
      fd.append('licence_class', licClass); if (!reads) fd.append('licence_expires_on', licExp)
      fd.append('or_photo', orPhoto!); fd.append('cr_photo', crPhoto!); if (!reads) fd.append('registration_expires_on', regExp)
    }
    setBusy(true)
    try { await api('/rider/apply', { scope: 'rider', body: fd }); onDone() } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-md px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between"><p className="eyebrow text-amber-300">Rider application</p><button className="text-sm font-semibold text-night-mute hover:underline" onClick={onLogout}>Sign out</button></div>
        <h1 className="t-title mt-2">Tell us who you are</h1>
        <p className="mt-1 text-night-mute">After a short live face check that matches you with your ID, you can start taking jobs. Customers only see your first name and plate.</p>
        {me.rider?.status === 'rejected' && <div className="mt-4"><Banner tone="error" dark>Your last application was not approved{me.rider.review_note ? `: ${me.rider.review_note}` : '.'} You can fix it and apply again.</Banner></div>}

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div><label className="label text-night-mute" htmlFor="rn">Full name (exactly as on your {needsPlate ? "driver's licence" : 'ID'})</label><input id="rn" className={field} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} autoComplete="name" /></div>
          <fieldset>
            <legend className="label text-night-mute">Vehicle</legend>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(me.vehicles).map(([k, v]) => (
                <label key={k} className={`flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold ${vehicle === k ? 'border-night-text bg-night-2' : 'border-night-line text-night-mute'}`}>
                  <input type="radio" name="veh" className="sr-only" checked={vehicle === k} onChange={() => setVehicle(k)} />{v}
                </label>
              ))}
            </div>
          </fieldset>
          {needsPlate && <div><label className="label text-night-mute" htmlFor="pl">Plate number</label><input id="pl" className={`${field} uppercase`} value={plate} onChange={(e) => setPlate(e.target.value)} required maxLength={20} placeholder="e.g. 123 ABC" /></div>}
          {needsPlate ? <>
            <h2 className="t-headline pt-2">Driver's licence</h2>
            {reads && <p className="text-sm text-night-mute">Take clear photos of your licence, OR and CR. We read the licence number and dates from them and check that they are not expired.</p>}
            {!reads && <div><label className="label text-night-mute" htmlFor="ln">Licence number</label><input id="ln" className={`${field} uppercase font-mono`} value={idNo} onChange={(e) => setIdNo(e.target.value)} required pattern="[A-Za-z]\d{2}[\s\-]?\d{2}[\s\-]?\d{6}" title="As printed on the licence, e.g. N01-23-456789" placeholder="N01-23-456789" /></div>}
            <div className="grid grid-cols-[1fr_1fr] gap-2">
              <div><label className="label text-night-mute" htmlFor="lc">Licence type</label><select id="lc" className={field} value={licClass} onChange={(e) => setLicClass(e.target.value)}>{Object.entries(me.licence_classes ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              {!reads && <div><label className="label text-night-mute" htmlFor="le">Expiry date</label><input id="le" type="date" className={field} value={licExp} min={today} onChange={(e) => setLicExp(e.target.value)} required /></div>}
            </div>
            <DocPhoto label="Front of your driver's licence" hint="Fit the whole card in the frame, no glare on your face" shape="card" file={idPhoto} onPick={setIdPhoto} />
            <h2 className="t-headline pt-2">OR/CR of your {vehicle}</h2>
            <p className="-mt-2 text-xs text-night-mute">It can be registered to a family member or friend. Only your driver's licence must be yours.</p>
            <div className="grid grid-cols-2 gap-2">
              <DocPhoto label="OR (Official Receipt)" hint="Lay it flat; the whole page and the &quot;valid until&quot; date must show" shape="page" file={orPhoto} onPick={setOrPhoto} />
              <DocPhoto label="CR (Certificate of Reg.)" hint="Lay it flat; the whole page must show" shape="page" file={crPhoto} onPick={setCrPhoto} />
            </div>
            {!reads && <div><label className="label text-night-mute" htmlFor="re">Registration valid until (on the OR)</label><input id="re" type="date" className={field} value={regExp} min={today} onChange={(e) => setRegExp(e.target.value)} required /></div>}
          </> : <>
          <div className="grid grid-cols-[1fr_1fr] gap-2">
            <div><label className="label text-night-mute" htmlFor="it">Valid ID</label><select id="it" className={field} value={idType} onChange={(e) => setIdType(e.target.value)}>{me.id_types.map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><label className="label text-night-mute" htmlFor="in">ID number</label><input id="in" className={field} value={idNo} onChange={(e) => setIdNo(e.target.value)} required minLength={4} maxLength={60} /></div>
          </div>
          <DocPhoto label="Front of your ID (face clearly visible)" hint="Fit the whole card in the frame, no glare on your face" shape="card" file={idPhoto} onPick={setIdPhoto} />
          </>}
          <p className="text-xs text-night-mute">Next, a short live face check compares you with this photo.</p>
          <label className="flex items-start gap-3 text-sm text-night-mute">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
            <span>I will buy only what the customer asked for, give them the real receipt amount, and keep their address and number private.</span>
          </label>
          <div className="rounded-2xl bg-night-2 p-3">
            <p className="mb-2 text-sm font-semibold">Your personal data</p>
            <DocumentsPrivacyNotice />
            <label className="mt-3 flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} required />
              <span>I agree that LazeePH collects and processes my name, documents and photos for these purposes, under the Data Privacy Act of 2012 (RA 10173).</span>
            </label>
          </div>
          {err && <Banner tone="error" dark>{err}</Banner>}
          <button className="btn-light w-full text-base" disabled={busy || !agree || !privacy}>{busy ? <span className="inline-flex items-center gap-2"><Spinner />{reads ? 'Checking your documents…' : ''}</span> : 'Submit application'}</button>
        </form>
        <div className="mt-6"><DeleteAccount scope="rider" dark onDeleted={() => window.location.reload()} /></div>
      </div>
    </div>
  )
}

/**
 * The rider's account after approval: verified identity (from the licence and live face check, not editable here),
 * the emergency contact, and the vehicle, which can be changed with a new OR/CR (it may belong to family or a friend).
 */
function RiderAccount({ me, busy, onClose, onSaved }: { me: Me; busy: boolean; onClose: () => void; onSaved: () => void }) {
  const r = me.rider!
  const [ecName, setEcName] = useState(me.user.emergency_contact?.name ?? '')
  const [ecPhone, setEcPhone] = useState(me.user.emergency_contact?.phone ?? '')
  const [changing, setChanging] = useState(false)
  const [vehicle, setVehicle] = useState(r.vehicle_type === 'tricycle' ? 'tricycle' : 'motorcycle')
  const [plate, setPlate] = useState('')
  const [orPhoto, setOrPhoto] = useState<File | null>(null)
  const [crPhoto, setCrPhoto] = useState<File | null>(null)
  const [regExp, setRegExp] = useState('')
  const [saving, setSaving] = useState<null | 'contact' | 'vehicle'>(null)
  const [msg, setMsg] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)
  const date = (s?: string | null) => s ? new Date(s + (s.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'

  const saveContact = async (e: React.FormEvent) => {
    e.preventDefault(); setSaving('contact'); setMsg(null)
    try { await api('/me', { method: 'PATCH', scope: 'rider', body: { emergency_contact: { name: ecName.trim(), phone: ecPhone.trim() } } }); setMsg({ tone: 'ok', text: 'Emergency contact saved.' }); onSaved() }
    catch (e: any) { setMsg({ tone: 'error', text: e.message }) } finally { setSaving(null) }
  }
  const saveVehicle = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null)
    if (!orPhoto || !crPhoto) { setMsg({ tone: 'error', text: 'Add a photo of the OR and the CR.' }); return }
    const fd = new FormData()
    fd.append('vehicle_type', vehicle); fd.append('plate_no', plate); fd.append('or_photo', orPhoto); fd.append('cr_photo', crPhoto)
    if (!me.reads_documents) fd.append('registration_expires_on', regExp)
    setSaving('vehicle')
    try { await api('/rider/vehicle', { scope: 'rider', body: fd }); setChanging(false); setMsg({ tone: 'ok', text: 'Vehicle updated.' }); onSaved() }
    catch (e: any) { setMsg({ tone: 'error', text: e.message }) } finally { setSaving(null) }
  }
  const row = (k: string, v: React.ReactNode) => <div className="flex justify-between gap-3 py-2"><dt className="text-ink-3">{k}</dt><dd className="text-right font-medium">{v}</dd></div>

  return (
    <Modal open onClose={onClose} title="My account">
      <div className="space-y-6 text-sm">
        <section className="rounded-xl border border-line p-3">
          <div className="flex items-center gap-2">
            <p className="text-base font-semibold">{r.name ?? me.user.name}</p>
            {r.verified && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800"><IconCheck size={12} strokeWidth={2} />Verified</span>}
          </div>
          <dl className="mt-1 divide-y divide-line">
            {row('Rider code', <span className="font-mono">{r.code ?? '—'}</span>)}
            {row('Mobile', <span className="font-mono">{me.user.phone}</span>)}
            {r.verified_at && row('Verified', `${date(r.verified_at.slice(0, 10))} · live face matched your licence`)}
            {r.licence_last4 && row("Driver's licence", `••••${r.licence_last4}${r.licence_class ? ` · ${r.licence_class === 'professional' ? 'Professional' : 'Non-professional'}` : ''}`)}
            {r.licence_expires_on && row('Licence expires', date(r.licence_expires_on))}
          </dl>
          <p className="mt-2 text-xs text-ink-3">Your name comes from your verified licence. To change it, contact LazeePH support.</p>
        </section>

        <QuickLoginToggle role="rider" />
        <div className="rounded-2xl border border-line p-4"><ThemeToggle /></div>
        <section>
          <h3 className="font-semibold">Emergency contact {!me.user.emergency_contact?.name && <span className="ml-1 text-xs font-normal text-amber-700">To finish</span>}</h3>
          <p className="text-xs text-ink-3">Who we call if something happens to you on a job.</p>
          <form onSubmit={saveContact} className="mt-2 grid grid-cols-[1fr_1fr_auto] gap-2">
            <input className="field" placeholder="Name" value={ecName} onChange={(e) => setEcName(e.target.value)} required maxLength={80} aria-label="Emergency contact name" />
            <input className="field" placeholder="Mobile" inputMode="tel" value={ecPhone} onChange={(e) => setEcPhone(e.target.value)} required maxLength={20} aria-label="Emergency contact mobile" />
            <button className="btn-ink btn-sm" disabled={saving === 'contact'}>{saving === 'contact' ? <Spinner className="h-4 w-4" /> : 'Save'}</button>
          </form>
        </section>

        <section>
          <h3 className="font-semibold">Vehicle {!r.has_orcr && <span className="ml-1 text-xs font-normal text-amber-700">To finish: add the OR/CR</span>}</h3>
          <dl className="divide-y divide-line">
            {row('Vehicle', `${r.vehicle}${r.plate_no ? ` · ${r.plate_no}` : ''}`)}
            {r.registration_expires_on && row('Registration valid until', date(r.registration_expires_on))}
          </dl>
          {!changing ? (
            <button className="btn-ghost mt-2 w-full" disabled={busy} onClick={() => setChanging(true)}>{busy ? 'Finish your job to change vehicle' : r.has_orcr ? 'Change vehicle' : 'Add OR/CR'}</button>
          ) : (
            <form onSubmit={saveVehicle} className="mt-2 space-y-3 rounded-xl border border-line p-3">
              <p className="text-xs text-ink-3">The motorcycle can be registered to a family member or friend. Your driver's licence is what proves who you are.</p>
              <div className="grid grid-cols-2 gap-2">
                <select className="field" value={vehicle} onChange={(e) => setVehicle(e.target.value)} aria-label="Vehicle type"><option value="motorcycle">Motorcycle</option><option value="tricycle">Tricycle</option></select>
                <input className="field uppercase" placeholder="Plate number" value={plate} onChange={(e) => setPlate(e.target.value)} required maxLength={20} aria-label="Plate number" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <DocPhoto dark={false} label="OR (Official Receipt)" hint="Lay it flat; the whole page and the &quot;valid until&quot; date must show" shape="page" file={orPhoto} onPick={setOrPhoto} />
                <DocPhoto dark={false} label="CR (Certificate of Reg.)" hint="Lay it flat; the whole page must show" shape="page" file={crPhoto} onPick={setCrPhoto} />
              </div>
              {!me.reads_documents && <input type="date" className="field" value={regExp} onChange={(e) => setRegExp(e.target.value)} required aria-label="Registration valid until" />}
              <div className="flex gap-2">
                <button type="button" className="btn-ghost flex-1" onClick={() => setChanging(false)}>Cancel</button>
                <button className="btn-ink flex-1" disabled={saving === 'vehicle'}>{saving === 'vehicle' ? <span className="inline-flex items-center gap-2"><Spinner className="h-4 w-4" />Checking…</span> : 'Save vehicle'}</button>
              </div>
            </form>
          )}
        </section>
        {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
      </div>
    </Modal>
  )
}

/** A verified account opened on another phone: a face check moves it here (the old phone is signed out). */
function MoveDevice({ onMoved, onLogout }: { onMoved: () => void; onLogout: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1"><FaceCheck move onPassed={onMoved} /></div>
      <div className="px-6 pb-6 text-center">
        <p className="text-xs text-night-mute">Face check not working? Contact LazeePH support.</p>
        <button className="mt-2 py-2 text-sm font-semibold text-night-mute hover:underline" onClick={onLogout}>Sign out</button>
      </div>
    </div>
  )
}

function Waiting({ me, onRefresh, onLogout }: { me: Me; onRefresh: () => void; onLogout: () => void }) {
  const r = me.rider!
  const verifying = r.status === 'pending' && r.face_status === 'passed' && !!r.approve_at
  useEffect(() => { const t = setInterval(onRefresh, verifying ? 5000 : 30000); return () => clearInterval(t) }, [onRefresh, verifying])
  const suspended = r.status === 'suspended'
  if (verifying) return (
    <div className="mx-auto flex h-full max-w-sm flex-col justify-center overflow-y-auto px-6 py-8 text-center">
      <WaitingRide />
      <h1 className="t-title mt-6">Verifying your application</h1>
      <p className="mt-2 text-night-mute">This takes about a minute. You can close the app; we will notify you once you are approved.</p>
      <ol className="mx-auto mt-6 w-full space-y-3 text-left text-sm" aria-label="Verification steps">
        {[['Application received', true], ['Face matched your licence', true], ['Licence, OR and CR read', true], ['Final verification', false]].map(([label, done]) => (
          <li key={label as string} className="flex items-center gap-3">
            {done
              ? <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-300 text-night" aria-hidden="true"><IconCheck size={14} strokeWidth={2} /></span>
              : <span className="h-6 w-6 shrink-0 animate-pulse rounded-full border-2 border-amber-300" aria-hidden="true" />}
            <span className={done ? '' : 'font-semibold'}>{label}{done ? '' : '…'}</span>
          </li>
        ))}
      </ol>
      <button className="mt-8 py-2 text-sm font-semibold text-night-mute hover:underline" onClick={onLogout}>Sign out</button>
    </div>
  )
  return (
    <div className="mx-auto flex h-full max-w-sm flex-col justify-center overflow-y-auto px-6 py-8 text-center">
      {suspended
        ? <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-red-500/15 text-red-300"><IconReceipt size={30} /></span>
        : <WaitingRide />}
      <h1 className="t-title mt-6">{suspended ? 'Account suspended' : 'Application received'}</h1>
      <p className="mt-2 text-night-mute">{suspended ? (r.review_note ?? 'Contact LazeePH support.') : 'LazeePH staff are checking your documents. We will notify you here once you are approved.'}</p>
      <button className="btn-night mt-8 w-full" onClick={onRefresh}>Check again</button>
      <button className="mt-3 py-2 text-sm font-semibold text-night-mute hover:underline" onClick={onLogout}>Sign out</button>
      <DeleteAccount scope="rider" dark onDeleted={() => window.location.reload()} />
    </div>
  )
}

// ---------------------------------------------------------------- Working

function Work({ me, reload, onLogout }: { me: Me; reload: () => void; onLogout: () => void }) {
  const { city, platform } = useConfig()
  const push = usePush('rider')
  useNativeBanners('rider')
  const [simulate, setSimulate] = useState(false)
  const geo = useGeolocation(!simulate)
  const fix: Fix | null = simulate ? { lat: city.map.center[1], lng: city.map.center[0], accuracy: 10, heading: null, at: Date.now() } : geo.fix
  const r = me.rider!
  const [online, setOnline] = useState(r.is_online)
  const [toggling, setToggling] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [toast, setToast] = useState<{ text: React.ReactNode; action?: { label: string; onClick: () => void } } | null>(null)
  const [panel, setPanel] = useState<null | 'menu' | 'history' | 'earnings' | 'alerts' | 'account' | 'wallet'>(null)
  const setupLeft = [!me.user.emergency_contact?.name, !r.has_orcr].filter(Boolean).length   // "finish setting up" items
  const [chatOpen, setChatOpen] = useState(false)
  const [details, setDetails] = useState(false)          // the current job's full order
  const [selected, setSelected] = useState<number | null>(null)   // job highlighted on the map
  const [sheet, setSheet] = useState<number | null>(null)         // job open in the take-it sheet
  const [params, setParams] = useSearchParams()

  const board = usePoll<{ current: FoodOrder | null; jobs: Job[] }>('/rider/jobs', online ? 5000 : 15000, 'rider')
  const current = board.data?.current ?? null
  useKeepAlive(online || !!current, `${city.app_name} Rider is on`, current ? 'Job in progress. Updates keep coming.' : 'You are online and will get job alerts.')
  const jobs = board.data?.jobs ?? []

  // Chime when new jobs appear on the board.
  const seen = useRef<Set<number> | null>(null)
  useEffect(() => {
    if (!board.data) return
    const ids = new Set(jobs.map((j) => j.id))
    if (seen.current && !current && [...ids].some((id) => !seen.current!.has(id))) beep()
    seen.current = ids
  }, [board.data]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!current) { setChatOpen(false); setDetails(false) } }, [current])
  useEffect(() => { if (selected && board.data && !jobs.some((j) => j.id === selected)) { setSelected(null); setSheet(null) } }, [board.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const pick = useCallback((id: number) => { setSelected(id); setSheet(id) }, [])

  // A tapped job alert (banner or push) opens /rider?job=ID: that job's sheet, or the order if it is already ours.
  const wanted = Number(params.get('job')) || null
  useEffect(() => {
    if (!wanted || !board.data) return
    if (current?.id === wanted) setDetails(true)
    else if (jobs.some((j) => j.id === wanted)) pick(wanted)
    else setToast({ text: 'That job was already taken by another rider, or cancelled.' })
    setParams({}, { replace: true })
  }, [wanted, board.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const openChat = useCallback(() => setChatOpen(true), [])
  const unread = useUnreadMessages('rider', current?.id ?? null, chatOpen, useCallback((n) => {
    setToast({ text: <><b className="font-semibold">{n.title}</b><span className="block truncate text-white/75">{n.body}</span></>, action: { label: 'Reply', onClick: openChat } })
  }, [openChat]), 'order')
  useServiceWorkerMessages(useCallback((m) => { if (m.type === 'push') board.reload() }, [])) // eslint-disable-line react-hooks/exhaustive-deps

  // Location heartbeat while online or carrying a job: the customer follows the rider, and jobs are matched by distance.
  const fixRef = useRef(fix)
  fixRef.current = fix
  useEffect(() => {
    if (!(online || current)) return
    const send = () => {
      const f = fixRef.current
      if (f) locationSignals().then((sig) => api('/rider/location', { scope: 'rider', body: { lat: f.lat, lng: f.lng, accuracy: f.accuracy, heading: f.heading ?? undefined, ...sig } }))
        .catch((e) => { if (e?.code === 'location_rejected' || e?.code === 'location_blocked') setErr(e.message) })
    }
    send()
    // While delivering, the customer watches the rider move: report every 3 s.
    const t = setInterval(send, (current ? 3 : city.booking.location_interval_seconds) * 1000)
    return () => clearInterval(t)
  }, [online, !!current, city.booking.location_interval_seconds]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async () => {
    setErr(null)
    if (!online && !fix) { setErr('Waiting for GPS. Turn on location to go online.'); return }
    setToggling(true)
    try {
      const res = await api<{ is_online: boolean }>('/rider/availability', { scope: 'rider', body: online ? { online: false } : { online: true, lat: fix!.lat, lng: fix!.lng, accuracy: fix!.accuracy, ...(await locationSignals()) } })
      setOnline(res.is_online); board.reload(); reload()
    } catch (e: any) { setErr(e.message) } finally { setToggling(false) }
  }
  const gpsProblem = !simulate && ['denied', 'unavailable', 'insecure'].includes(geo.status)

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))]">
        <button onClick={() => setPanel('menu')} aria-label="Menu and profile" className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-night-2 t-body font-bold ring-2" style={{ ['--tw-ring-color' as any]: 'rgb(var(--night-line))' }}>
          {(r.name ?? 'R').split(/\s+/).filter((w) => !/^demo$/i.test(w)).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold leading-tight">{r.name ?? 'Rider'}</p>
          <p className="truncate text-xs text-night-mute"><span className="font-mono">{r.code}</span></p>
        </div>
        <DemoBadge env={platform.env} dark />
        <button onClick={() => setPanel('menu')} className="grid h-11 w-11 place-items-center rounded-full hover:bg-night-2" aria-label="Menu">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-lg space-y-4 px-4 pb-6 pt-1">
          {gpsProblem && (
            <Banner tone="warn" dark>
              {geo.status === 'insecure' ? 'Location needs a secure (https) link.' : `GPS ${geo.status === 'denied' ? 'permission denied' : 'unavailable'}.`} Enable location to go online.
              {platform.env !== 'production' && <button className="ml-2 font-semibold underline" onClick={() => setSimulate(true)}>Use city centre (dev)</button>}
            </Banner>
          )}
          {err && <Banner tone="error" dark>{err}</Banner>}
          {r.billing_hold && !current && <Banner tone="error" dark>You have an unpaid LazeePH bill, so you can't take new jobs. <button className="font-semibold underline" onClick={() => setPanel('earnings')}>Details</button></Banner>}
          {current && <ActiveJobMap fix={fix} o={current} vehicle={vehicleOf({ kind: 'rider', vehicle_type: r.vehicle_type })} onCustomer={() => setDetails(true)} />}
          {online && !current && <JobsMap fix={fix} jobs={jobs} selected={selected} onSelect={pick} tall={!jobs.length} vehicle={vehicleOf({ kind: 'rider', vehicle_type: r.vehicle_type })} />}
          {current
            ? <ActiveJob o={current} unread={unread} onChat={openChat} details={details} setDetails={setDetails} onChanged={(msg) => { if (msg) setToast({ text: msg }); setErr(null); board.reload(); reload() }} onError={setErr} />
            : <>
              {/* Today, at a glance */}
              <div className="flex items-end justify-between rounded-2xl bg-night-1 px-4 py-4">
                <div><p className="text-xs text-night-mute">Earned today</p><p className="text-[28px] font-semibold leading-none tnum text-emerald-300">{peso(me.today?.earned ?? 0)}</p></div>
                <p className="text-right text-sm text-night-mute tnum">{me.today?.jobs ?? 0} job{me.today?.jobs === 1 ? '' : 's'}{r.rating_count ? <> · <span className="inline-flex items-center gap-1 align-middle">{r.rating_avg.toFixed(1)}<IconStar filled size={12} className="text-amber-300" /></span></> : null}</p>
              </div>
              {setupLeft > 0 && (
                <button onClick={() => setPanel('account')} className="flex w-full items-center gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-left text-sm">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-400 text-night" aria-hidden><IconCheck size={14} strokeWidth={2} /></span>
                  <span className="flex-1">{r.verified ? 'Your account is verified.' : 'Your account is approved.'} <span className="text-night-mute">Finish setting up: {setupLeft} thing{setupLeft === 1 ? '' : 's'} left.</span></span>
                  <span className="font-semibold text-emerald-200">Open</span>
                </button>
              )}
              {!!r.probation_max && (
                <p className="rounded-2xl border border-night-line px-4 py-3 text-sm text-night-mute">
                  <span className="font-semibold text-night-text">New rider:</span> you can take parcels and Pabakal budgets up to {peso(r.probation_max)} until LazeePH staff finish checking your account, usually within 1–2 days. We'll notify you.
                </p>
              )}
              {push.state !== 'on' && push.state !== 'local' && !push.dismissed && (
                <button onClick={() => setPanel('alerts')} className="flex w-full items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-left text-sm">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" aria-hidden />
                  <span className="flex-1">Job alerts are off. <span className="text-night-mute">You may miss jobs when the app is closed.</span></span>
                  <span className="font-semibold text-amber-200">Fix</span>
                </button>
              )}
              {board.error && <p role="status" className="rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm">Connection lost. Retrying… <span className="text-night-mute">New jobs may not show until it's back.</span></p>}
              {online
                ? <JobBoard jobs={jobs} loading={!board.data} selected={selected} sheet={sheet} onOpen={pick} onCloseSheet={() => setSheet(null)}
                  onTaken={(msg) => { setSheet(null); setSelected(null); if (msg) setToast({ text: msg }); board.reload() }} onError={setErr} />
                : <div className="px-6 pt-10 text-center">
                  <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-night-1 text-night-mute"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M18.4 6.6a9 9 0 11-12.8 0M12 2v10" /></svg></span>
                  <p className="mt-4 text-lg font-semibold">You're offline</p>
                  <p className="mt-1 text-sm text-night-mute">Go online to get Kaon, Pabakal and Padala jobs.</p>
                  {platform.env !== 'production' && (
                    <button className="mt-6 text-xs font-semibold text-night-mute underline" onClick={() => setSimulate((s) => !s)}>
                      {simulate ? 'Testing: using the city centre as your location (tap to use GPS)' : 'Testing on a computer? Use the city centre as your location'}
                    </button>
                  )}
                </div>}
            </>}
        </div>
      </main>

      {!current && (
        <div className="border-t border-night-line bg-night px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3">
          <button onClick={toggle} disabled={toggling} role="switch" aria-checked={online}
            className={`mx-auto flex min-h-[56px] w-full max-w-lg items-center justify-center gap-2 rounded-2xl text-base font-semibold transition-colors ${online ? 'bg-night-2 text-night-text hover:bg-night-3' : 'bg-emerald-500 text-white hover:bg-emerald-600'}`}>
            {toggling ? <Spinner /> : online ? <><span className="h-2.5 w-2.5 rounded-full bg-emerald-400" aria-hidden />Online · tap to go offline</> : 'Go online'}
          </button>
        </div>
      )}
      <Modal open={panel === 'alerts'} onClose={() => setPanel(null)} title="Job alerts"><PushPrompt push={push} what="new jobs and customer messages" /><div className="mt-3"><PushStatus push={push} /></div></Modal>

      {current && <Chat path={`/rider/jobs/${current.id}/messages`} scope="rider" dark open={chatOpen} onClose={() => setChatOpen(false)}
        title={current.customer?.name ?? 'Customer'} subtitle={`${current.reference.split('-').pop()} · closes when the order ends`}
        quick={current.type === 'padala'
          ? (current.status === 'accepted' ? ["I'm on my way for the parcel", "I'm outside", 'Is the parcel ready?'] : ["I'm on my way to the receiver", 'Please send the code to the receiver', "I'm outside"])
          : current.type === 'pabakal' && current.status === 'accepted'
          ? ["I'm at the store now", 'This item is out of stock. Substitute?', 'Here is the total from the receipt.', 'Bought it, on my way']
          : ["I'm on my way", "I'm outside", 'Traffic, 5 minutes']} />}

      <Modal open={panel === 'menu'} onClose={() => setPanel(null)} title="Menu">
        <div className="mb-3 rounded-xl border border-line p-3 text-sm">
          <p className="font-semibold">{r.name}</p>
          <p className="text-ink-3">{r.vehicle}{r.plate_no && ` · ${r.plate_no}`} · {r.jobs_count} jobs done</p>
        </div>
        <nav className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          <button className="flex w-full justify-between px-4 py-4 text-left font-medium hover:bg-paper" onClick={() => setPanel('account')}>My account {setupLeft > 0 ? <span className="text-sm text-amber-700">{setupLeft} to finish ›</span> : <span className="text-ink-4" aria-hidden>›</span>}</button>
          <button className="flex w-full justify-between px-4 py-4 text-left font-medium hover:bg-paper" onClick={() => setPanel('history')}>Job history <span className="text-ink-4" aria-hidden>›</span></button>
          <button className="flex w-full justify-between px-4 py-4 text-left font-medium hover:bg-paper" onClick={() => setPanel('earnings')}>My earnings and LazeePH fees <span className="text-ink-4" aria-hidden>›</span></button>
          <button className="flex w-full justify-between px-4 py-4 text-left font-medium hover:bg-paper" onClick={() => setPanel('wallet')}>Wallet <span className="text-sm text-ink-3">Coming soon ›</span></button>
          <button className="block w-full px-4 py-4 text-left font-medium text-sos hover:bg-paper disabled:text-ink-4" onClick={onLogout} disabled={!!current}>Sign out{current ? ' (finish the job first)' : ''}</button>
        </nav>
        {!current && <DeleteAccount scope="rider" onDeleted={() => window.location.reload()} />}
        <div className="mt-3"><PushStatus push={push} /></div>
        <p className="flex flex-wrap justify-center gap-x-4 gap-y-2 py-2 text-xs text-ink-3"><LegalLink doc="terms" className="py-2 underline-offset-2 hover:underline" /><LegalLink doc="privacy" className="py-2 underline-offset-2 hover:underline" /><LegalLink doc="eula" className="py-2 underline-offset-2 hover:underline">EULA</LegalLink></p>
      </Modal>
      {panel === 'history' && <History onClose={() => setPanel(null)} />}
      {panel === 'account' && <RiderAccount me={me} busy={!!current} onClose={() => setPanel(null)} onSaved={reload} />}
      {panel === 'earnings' && <Modal open onClose={() => setPanel(null)} title="My earnings"><LedgerView path="/rider/earnings" scope="rider" who="rider" /></Modal>}
      {panel === 'wallet' && <Modal open onClose={() => setPanel(null)} title="Wallet"><WalletView path="/rider/wallet" scope="rider" who="rider" /></Modal>}
      <Toast message={toast?.text ?? null} action={toast?.action} onDone={useCallback(() => setToast(null), [])} />
    </div>
  )
}

function TypeBadge({ type }: { type: 'store' | 'pabakal' | 'padala' }) {
  if (type === 'padala') return <span className="inline-flex items-center gap-1 rounded-full bg-violet-400/15 px-2 py-0.5 t-caption font-semibold uppercase tracking-wide text-violet-300"><IconParcel size={12} />Padala</span>
  return type === 'pabakal'
    ? <span className="inline-flex items-center gap-1 rounded-full bg-sky-400/15 px-2 py-0.5 t-caption font-semibold uppercase tracking-wide text-sky-300"><IconReceipt size={12} />Pabakal</span>
    : <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 t-caption font-semibold uppercase tracking-wide text-amber-300"><IconBowl size={12} />Kaon</span>
}

function JobBoard({ jobs, loading, selected, sheet, onOpen, onCloseSheet, onTaken, onError }: {
  jobs: Job[]; loading: boolean; selected: number | null; sheet: number | null; onOpen: (id: number) => void; onCloseSheet: () => void
  onTaken: (msg?: string) => void; onError: (m: string) => void
}) {
  const [busy, setBusy] = useState<number | null>(null)
  const take = async (j: Job) => {
    setBusy(j.id)
    try { await api(`/rider/jobs/${j.id}/claim`, { scope: 'rider', method: 'POST' }); onTaken(j.type === 'padala' ? 'Job is yours. Head to the pickup point for the parcel.' : j.type === 'pabakal' ? 'Job is yours. Chat the customer to confirm the items.' : 'Job is yours. Head to the store.') }
    catch (e: any) { onError(e.message); onTaken() } finally { setBusy(null) }
  }
  const sheetJob = jobs.find((j) => j.id === sheet) ?? null
  if (loading) return <div className="grid place-items-center py-10"><Spinner className="h-5 w-5 text-night-mute" /></div>
  return (
    <section>
      {!!jobs.length && <h3 className="mb-2 t-body font-semibold">{jobs.length} job{jobs.length > 1 ? 's' : ''} near you <span className="font-normal text-night-mute">· first to take it gets it</span></h3>}
      {!jobs.length && (
        <div className="px-6 pt-8 text-center">
          <span className="relative mx-auto flex h-20 w-20 items-center justify-center" aria-hidden>
            <span className="sos-ping absolute inset-0 rounded-full bg-emerald-400/25" />
            <span className="sos-ping absolute inset-0 rounded-full bg-emerald-400/20 [animation-delay:.7s]" />
            <span className="relative h-5 w-5 rounded-full bg-emerald-400" />
          </span>
          <p className="mt-6 text-lg font-semibold">Looking for jobs</p>
          <p className="mt-1 text-sm text-night-mute">You'll hear a chime when an order comes in nearby. New jobs appear on the map above.</p>
        </div>
      )}
      <ul className="space-y-2">
        {jobs.map((j) => (
          <li key={j.id} className={`rounded-2xl border bg-night-1 p-4 ${selected === j.id ? 'border-brand-400' : 'border-night-line'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2"><TypeBadge type={j.type} /><span className="text-xs text-night-mute">{ago(j.posted_at)}</span></div>
                <p className="mt-2 truncate t-headline font-semibold">{j.pickup.name}</p>
                <p className="truncate text-xs text-night-mute">{km(j.to_pickup_m)} from you · {j.distance_m ? km(j.distance_m) : '—'} to {j.drop.area || 'customer'}</p>
              </div>
              <div className="shrink-0 text-right"><p className="text-xl font-semibold text-emerald-300 tnum">{peso(j.delivery_fee)}</p><p className="t-caption text-night-mute">your fee</p></div>
            </div>
            {j.type === 'padala'
              ? <div className="mt-3 rounded-xl bg-night-2 px-3 py-2.5 text-sm"><p className="line-clamp-2">{j.request_text}</p><p className="mt-2 text-xs text-night-mute"><span className="capitalize">{j.parcel?.size}</span> parcel{j.parcel?.declared_value ? ` · worth ${peso(j.parcel.declared_value)}` : ''} · fee paid by the {j.parcel?.fee_payer === 'receiver' ? 'receiver on delivery' : 'sender at pickup'}</p></div>
              : j.type === 'pabakal'
              ? <div className="mt-3 rounded-xl bg-night-2 px-3 py-2.5 text-sm">{j.stops?.length
                ? <><p className="mb-2 text-xs font-semibold text-amber-300">{j.stops.length + 1} stores</p>
                  {[{ name: j.pickup.name, items: j.request_text }, ...j.stops].map((x, k) => <p key={k} className="line-clamp-3 whitespace-pre-line"><b className="font-semibold">{x.name}:</b> {x.items || '—'}</p>)}</>
                : <p className="line-clamp-4 whitespace-pre-line">{j.request_text}</p>}<p className="mt-2 text-xs text-night-mute">{j.budget != null ? <>You pay up to <b className="font-semibold text-night-text">{peso(j.budget)}</b> first</> : 'You pay for the items first'}; the customer pays you back the receipt amount on delivery.</p></div>
              : <p className="mt-2 text-xs text-night-mute">{j.items_count} item{j.items_count > 1 ? 's' : ''} · pay store {peso(j.subtotal)} · {j.ready_in_min === 0 ? <span className="font-semibold text-emerald-300">ready now</span> : `ready in ~${j.ready_in_min} min`}</p>}
            <div className="mt-3 grid grid-cols-[auto_1fr] gap-2">
              <button className="min-h-[46px] rounded-xl border border-night-line px-4 text-sm font-semibold text-night-text hover:bg-night-2" onClick={() => onOpen(j.id)}>Details</button>
              <button className="btn-light btn-sm min-h-[46px]" disabled={busy !== null} onClick={() => take(j)}>{busy === j.id ? <Spinner /> : 'Take this job'}</button>
            </div>
          </li>
        ))}
      </ul>
      {sheetJob && <JobSheet j={sheetJob} busy={busy === sheetJob.id} disabled={busy !== null} onTake={() => take(sheetJob)} onClose={onCloseSheet} />}
    </section>
  )
}

/** A job before taking it: everything the rider needs to decide. The customer's exact place, name and phone come after. */
function JobSheet({ j, busy, disabled, onTake, onClose }: { j: Job; busy: boolean; disabled: boolean; onTake: () => void; onClose: () => void }) {
  const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
    <div className="flex gap-3 border-b border-night-line py-2.5 last:border-0"><dt className="w-[96px] shrink-0 text-sm text-night-mute">{k}</dt><dd className="min-w-0 flex-1 break-words">{children}</dd></div>
  )
  return (
    <Modal open onClose={onClose} title={j.type === 'padala' ? 'Padala request' : j.type === 'pabakal' ? 'Pabakal request' : 'Kaon delivery'} dark>
      <div className="flex items-center gap-2"><TypeBadge type={j.type} /><span className="text-xs text-night-mute">{ago(j.posted_at)} · {j.reference.split('-').pop()}</span>
        <span className="ml-auto text-right"><span className="block text-xl font-semibold leading-none text-emerald-300 tnum">{peso(j.delivery_fee)}</span><span className="t-caption text-night-mute">your fee{j.lazeeph_fee ? ` · LazeePH ${php(j.lazeeph_fee)}` : ''}</span></span></div>
      <dl className="mt-2">
        <Row k={j.type === 'padala' ? 'Pick up at' : j.stops?.length ? 'Store 1' : 'Store'}>{j.pickup.name}{j.pickup.address && <span className="block text-sm text-night-mute">{j.pickup.address}</span>}<span className="block text-sm text-night-mute">{km(j.to_pickup_m)} from you</span></Row>
        {(j.stops ?? []).map((x, i) => <Row key={i} k={`Store ${i + 2}`}>{x.name}{x.items && <BulletLines text={x.items} dark className="mt-1" />}</Row>)}
        <Row k="Deliver to">{j.drop.area || 'Customer'}<span className="block text-sm text-night-mute">{j.distance_m ? `${km(j.distance_m)} from the store · ` : ''}exact spot shown after you take it</span></Row>
        {j.type === 'pabakal' && <>
          <Row k={j.stops?.length ? `Buy at ${j.pickup.name}` : 'What to buy'}><BulletLines text={j.request_text} dark /></Row>
          <Row k="Budget">{j.budget != null ? `Up to ${peso(j.budget)}` : 'Not set'}<span className="block text-sm text-night-mute">You pay first; the customer pays you back the receipt amount.</span></Row>
        </>}
        {j.type === 'padala' && <Row k="Parcel">{j.request_text}<span className="block text-sm capitalize text-night-mute">{j.parcel?.size}{j.parcel?.kg ? ` · ${j.parcel.kg} kg` : ''}{j.parcel?.declared_value ? ` · worth ${peso(j.parcel.declared_value)}` : ''} · fee paid by the {j.parcel?.fee_payer === 'receiver' ? 'receiver' : 'sender'}</span></Row>}
        {j.type === 'store' && <Row k="Order">{j.items_count} item{j.items_count > 1 ? 's' : ''} · pay the store {peso(j.subtotal)}<span className="block text-sm text-night-mute">{j.ready_in_min === 0 ? 'Ready now' : `Ready in ~${j.ready_in_min} min`}</span></Row>}
        {j.discount > 0 && <Row k="Promo">−{peso(j.discount)}</Row>}
      </dl>
      <button className="btn-light mt-4 w-full min-h-[52px] text-base" disabled={disabled} onClick={onTake}>{busy ? <Spinner /> : `Take this job · ${peso(j.delivery_fee)}`}</button>
    </Modal>
  )
}

function ActiveJob({ o, unread, onChat, onChanged, onError, details, setDetails }: { o: FoodOrder; unread: number; onChat: () => void; onChanged: (msg?: string) => void; onError: (m: string) => void; details: boolean; setDetails: (v: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  const [confirmRelease, setConfirmRelease] = useState(false)
  const [buying, setBuying] = useState(false)
  const [parcelStep, setParcelStep] = useState<null | 'pickup' | 'deliver'>(null)
  const pad = o.type === 'padala'
  const pab = o.type === 'pabakal'
  const toCustomer = o.status === 'picked_up'
  const act = async (action: 'pickup' | 'deliver' | 'release') => {
    setBusy(true)
    try { await api(`/rider/jobs/${o.id}/${action}`, { scope: 'rider', method: 'POST' }); onChanged(action === 'deliver' ? `Delivered. You earned ${peso(o.delivery_fee)}.` : action === 'release' ? 'Job handed back' : undefined) }
    catch (e: any) { onError(e.message); onChanged() } finally { setBusy(false) }
  }
  const target = toCustomer ? { name: pad ? o.parcel?.receiver_name ?? 'Receiver' : o.customer?.name ?? 'Customer', addr: o.deliver.address, lat: o.deliver.lat, lng: o.deliver.lng } : { name: o.merchant.name, addr: o.merchant.address, lat: o.merchant.lat, lng: o.merchant.lng }
  const steps = pad ? ['Pick up', 'Deliver', 'Done'] : pab ? ['Buy', 'Deliver', 'Done'] : ['To store', 'Picked up', 'Delivered']
  const goods = pab ? (o.items_total ?? null) : (o.pay_store ?? o.subtotal)
  // Padala: who hands the rider the fee, and when.
  const senderPays = o.parcel?.fee_payer !== 'receiver'
  const collectNow = pad ? (senderPays ? (toCustomer ? 0 : o.total) : (toCustomer ? o.total : 0)) : o.total
  const phone = pad && toCustomer ? o.parcel?.receiver_phone ?? null : o.customer?.phone ?? null

  return (
    <section className="space-y-3 rounded-2xl border border-night-line bg-night-1 p-4">
      <div>
        <div className="flex items-center gap-2"><TypeBadge type={o.type} /><span className="font-mono text-xs text-night-mute">{o.reference.split('-').pop()}</span>
          <button className="ml-auto inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-night-line px-3 t-caption font-semibold text-night-text hover:bg-night-3" onClick={() => setDetails(true)}><IconFile size={15} />Order details</button>
        </div>
        <h2 className="t-headline mt-2">{toCustomer ? 'Deliver to ' : pab ? 'Buy at ' : pad ? 'Pick up the parcel at ' : 'Pick up at '}{target.name}</h2>
        <p className="text-sm text-night-mute">{target.addr ?? 'See the pin in Navigate'}</p>
        {o.deliver.note && <p className="mt-2 rounded-lg bg-amber-300/10 px-2.5 py-1.5 text-sm text-amber-100"><b className="font-semibold text-amber-300">Customer's note:</b> {o.deliver.note}</p>}
      </div>
      <ol className="flex gap-1" aria-label="Progress">{steps.map((s, i) => <li key={s} className={`h-1 flex-1 rounded-full ${i <= (toCustomer ? 1 : 0) ? 'bg-amber-300' : 'bg-night-3'}`}><span className="sr-only">{s}</span></li>)}</ol>

      {pad ? (
        <div className="rounded-xl bg-night-2 p-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-night-mute">Parcel</p>
          <p className="mt-1">{o.parcel?.description}</p>
          <p className="mt-1 text-xs text-night-mute"><span className="capitalize">{o.parcel?.size}</span>{o.parcel?.kg ? ` · ${o.parcel.kg} kg` : ''}{o.parcel?.declared_value ? ` · worth ${peso(o.parcel.declared_value)}` : ''} · for {o.parcel?.receiver_name}</p>
          <dl className="mt-2 space-y-0.5 border-t border-night-line pt-2 tnum">
            <div className="flex justify-between"><dt className="text-night-mute">Your fee</dt><dd className="font-semibold text-emerald-300">{peso(o.total)}{o.discount > 0 && <span className="ml-1 text-xs font-normal text-night-mute">{o.promo?.funded_by === 'lazee' ? `(+ ${peso(o.discount)} LazeePH pays you back)` : `(after ${peso(o.discount)} promo)`}</span>}</dd></div>
            <div className="flex justify-between text-base"><dt>{senderPays ? 'Collect from the sender at pickup' : 'Collect from the receiver'}</dt><dd className="font-semibold">{peso(o.total)}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-night-mute">Check the parcel when you collect it. You may refuse anything that looks unsafe or prohibited.</p>
        </div>
      ) : (
      <div className="rounded-xl bg-night-2 p-3 text-sm">
        {pab
          ? <>
            {o.extra_stores.length > 0 && (
              <div className="mb-2 rounded-lg border border-night-line p-2.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-night-mute">{o.extra_stores.length + 1} stores on this trip</p>
                <ol className="mt-1 space-y-0.5">{[o.merchant.name, ...o.extra_stores.map((x) => x.name)].map((n, i) => <li key={i}><span className="mr-1.5 text-night-mute tnum">{i + 1}.</span>{n}</li>)}</ol>
              </div>
            )}
            <ShoppingList dark order={o} path={`/rider/jobs/${o.id}`} scope="rider" label="Customer wants" onChanged={() => onChanged()} />
          </>
          : <ul className="space-y-1">{o.items.map((i, k) => <li key={k} className="flex gap-2"><span className="w-6 font-semibold tnum">{i.qty}×</span><span className="flex-1">{i.name}{i.note && <span className="block text-xs text-amber-300">“{i.note}”</span>}</span></li>)}</ul>}
        <dl className="mt-2 space-y-0.5 border-t border-night-line pt-2 tnum">
          {pab && o.budget != null && <div className="flex justify-between"><dt className="text-night-mute">Customer's budget</dt><dd className="font-semibold">{peso(o.budget)}</dd></div>}
          <div className="flex justify-between"><dt className="text-night-mute">{pab ? 'You paid the store' : 'Pay the store'}</dt><dd className="font-semibold">{goods == null ? '—' : peso(goods)}</dd></div>
          <div className="flex justify-between"><dt className="text-night-mute">Your fee</dt><dd className="font-semibold text-emerald-300">{peso(o.delivery_fee)}</dd></div>
          {!!o.lazeeph_fee && <div className="flex justify-between"><dt className="text-night-mute">LazeePH fee (weekly bill)</dt><dd className="font-semibold">{php(o.lazeeph_fee)}</dd></div>}
          {o.discount > 0 && <div className="flex justify-between"><dt className="text-night-mute">Promo{o.promo?.funded_by === 'store' ? ' (store pays it)' : o.promo?.funded_by === 'lazee' ? ' (LazeePH pays you back)' : ''}</dt><dd className="font-semibold">−{peso(o.discount)}</dd></div>}
          <div className="flex justify-between text-base"><dt>Collect from customer</dt><dd className="font-semibold">{pab && o.items_total == null ? `${peso(o.delivery_fee)} + goods` : peso(o.total)}</dd></div>
        </dl>
        {o.has_receipt && <div className="mt-2"><PrivateImage path={`/rider/jobs/${o.id}/receipt`} scope="rider" alt="Receipt" className="h-24 w-full rounded-lg" /></div>}
      </div>
      )}

      <ActionButtons tone="dark" items={[tripAction.message(onChat, unread), tripAction.call(phone), tripAction.navigate(target.lat, target.lng)]} />

      {pad
        ? <button className="btn-light w-full text-base" disabled={busy} onClick={() => setParcelStep(toCustomer ? 'deliver' : 'pickup')}><IconParcel size={18} />{toCustomer ? 'Hand over · enter the code' : 'I have the parcel'}</button>
        : toCustomer
        ? <button className="btn-light w-full text-base" disabled={busy} onClick={() => act('deliver')}>{busy ? <Spinner /> : `Delivered · collected ${peso(o.total)}`}</button>
        : pab
          ? <button className="btn-light w-full text-base" disabled={busy} onClick={() => setBuying(true)}><IconReceipt size={18} />I bought the items</button>
          : o.status === 'ready'
            ? <button className="btn-light w-full text-base" disabled={busy} onClick={() => act('pickup')}>{busy ? <Spinner /> : <><IconStore size={18} />Picked up the order</>}</button>
            : <p className="rounded-xl border border-night-line px-3 py-3 text-center text-sm text-night-mute">The store is still preparing it. You can pick up once they mark it ready.</p>}
      {!toCustomer && <button className="w-full py-1 text-sm font-semibold text-night-mute hover:text-red-300" onClick={() => setConfirmRelease(true)}>Hand back this job</button>}

      <Modal open={confirmRelease} onClose={() => setConfirmRelease(false)} title="Hand back this job?">
        <p className="text-ink-2">It goes back on the board for other riders. {pab ? 'Tell the customer in chat first.' : ''} Only do this if you really can't make it.</p>
        <div className="mt-6 grid grid-cols-2 gap-2"><button className="btn-quiet" onClick={() => setConfirmRelease(false)}>Keep it</button><button className="btn-sos" onClick={() => { setConfirmRelease(false); act('release') }}>Hand back</button></div>
      </Modal>
      {parcelStep && <ParcelModal o={o} step={parcelStep} collect={collectNow} onClose={() => setParcelStep(null)}
        onDone={(msg) => { setParcelStep(null); onChanged(msg) }} />}
      {details && <OrderDetails o={o} onClose={() => setDetails(false)} />}
      {buying && <PurchaseModal o={o} onClose={() => setBuying(false)} onDone={() => { setBuying(false); onChanged('Purchase recorded. The customer can see the receipt.') }} />}
    </section>
  )
}

/** Everything about the job in one place: the rider can come back to it any time. */
function OrderDetails({ o, onClose }: { o: FoodOrder; onClose: () => void }) {
  const pab = o.type === 'pabakal'
  const pad = o.type === 'padala'
  const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
    <div className="flex gap-3 border-b border-line py-2.5 last:border-0"><dt className="w-[104px] shrink-0 text-sm text-ink-3">{k}</dt><dd className="min-w-0 flex-1 break-words t-body">{children}</dd></div>
  )
  return (
    <Modal open onClose={onClose} title="Order details">
      <dl>
        <Row k="Order">{o.reference}<span className="block text-sm text-ink-3">Placed {dateTime(o.placed_at)}{o.accepted_at ? ` · you took it ${dateTime(o.accepted_at)}` : ''}</span></Row>
        <Row k="Customer">{o.customer?.name ?? '—'}{o.customer?.phone && <span className="block text-sm text-ink-3">{o.customer.phone}</span>}</Row>
        {pab && <>
          <Row k={o.extra_stores.length ? `Store 1` : 'Store'}>{o.merchant.name}{o.merchant.address && <span className="block text-sm text-ink-3">{o.merchant.address}</span>}</Row>
          <Row k="What to buy"><BulletLines text={o.request_text} empty="—" /></Row>
          {o.extra_stores.map((x, i) => (
            <Row key={x.key} k={`Store ${i + 2}`}>{x.name}{x.status === 'pending' && <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 t-caption font-semibold text-amber-800">waiting for OK</span>}
              {x.address && <span className="block text-sm text-ink-3">{x.address}</span>}
              <span className="mt-1 block whitespace-pre-wrap">{x.items || 'No items yet'}</span></Row>
          ))}
          <Row k="Budget">{o.budget != null ? `Up to ${peso(o.budget)}` : 'No limit set. Ask the customer if the total is high.'}</Row>
        </>}
        {pad && o.parcel && <>
          <Row k="Pick up at">{o.merchant.name}{o.merchant.address && <span className="block text-sm text-ink-3">{o.merchant.address}</span>}</Row>
          <Row k="Parcel">{o.parcel.description ?? '—'}<span className="block text-sm capitalize text-ink-3">{o.parcel.size}{o.parcel.kg ? ` · ${o.parcel.kg} kg` : ''}{o.parcel.declared_value ? ` · worth ${peso(o.parcel.declared_value)}` : ''}</span></Row>
          <Row k="Receiver">{o.parcel.receiver_name}{o.parcel.receiver_phone && <span className="block text-sm text-ink-3">{o.parcel.receiver_phone}</span>}</Row>
        </>}
        {!pab && !pad && <Row k="Items"><ul>{o.items.map((i, k) => <li key={k}>{i.qty}× {i.name}{i.note && <span className="block text-sm text-amber-700">“{i.note}”</span>}</li>)}</ul></Row>}
        <Row k="Deliver to">{o.deliver.address ?? 'The pin on the map'}</Row>
        {o.deliver.note && <Row k="Customer's note"><b className="font-semibold">{o.deliver.note}</b></Row>}
        {o.customer_note && <Row k="Order note">{o.customer_note}</Row>}
        <Row k="Your fee">{peso(o.delivery_fee)}{o.extra_store_fee > 0 && <span className="block text-sm text-ink-3">incl. {peso(o.extra_store_fee)} for extra stores</span>}{o.discount > 0 && <span className="block text-sm text-ink-3">Promo −{peso(o.discount)}</span>}</Row>
        <Row k="Payment">Cash{pab ? ', fee plus the receipt amount' : pad ? (o.parcel?.fee_payer === 'receiver' ? ', the receiver pays' : ', the sender pays at pickup') : ''}</Row>
      </dl>
      <p className="mt-3 text-sm text-ink-3">The same details are the first message in your chat with the customer.</p>
    </Modal>
  )
}

/** Padala: an optional photo of the parcel at pickup; the receiver's 4-digit code at hand-over. */
function ParcelModal({ o, step, collect, onClose, onDone }: { o: FoodOrder; step: 'pickup' | 'deliver'; collect: number; onClose: () => void; onDone: (msg: string) => void }) {
  const [photo, setPhoto] = useState<File | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true)
    try {
      if (step === 'pickup') {
        const fd = new FormData(); if (photo) fd.append('photo', photo)
        await api(`/rider/jobs/${o.id}/pickup`, { scope: 'rider', body: fd })
        onDone('Parcel picked up. Head to the receiver.')
      } else {
        await api(`/rider/jobs/${o.id}/deliver`, { scope: 'rider', body: { code } })
        onDone(`Parcel delivered. You earned ${peso(o.total)}.`)
      }
    } catch (e: any) {
      setErr(e.message)
      if (e.code === 'handover_locked') setCode('')
    } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={step === 'pickup' ? 'Collect the parcel' : 'Hand over the parcel'}>
      <form onSubmit={submit} className="space-y-4">
        {step === 'pickup' ? (
          <>
            <p className="text-ink-2">{o.parcel?.description} <span className="text-ink-3">· {o.parcel?.size}</span></p>
            <PhotoPickLight file={photo} onPick={setPhoto} label="Photo of the parcel" hint="Tap to photograph the parcel" />
            <p className="text-xs text-ink-3">The photo protects you if the contents are questioned later. Only the sender and LazeePH staff can see it.</p>
          </>
        ) : (
          <div>
            <label className="label" htmlFor="handover">Code from {o.parcel?.receiver_name}</label>
            <input id="handover" className="field text-center font-mono text-2xl tracking-[0.4em] tnum" inputMode="numeric" autoComplete="one-time-code" maxLength={4} autoFocus required
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="••••" />
            <p className="mt-2 text-xs text-ink-3">Ask the receiver for the 4-digit code the sender gave them. No code, no hand-over.</p>
          </div>
        )}
        {collect > 0 && <p className="rounded-xl bg-paper px-3 py-2 text-sm">Collect <b className="tnum">{peso(collect)}</b> from the {step === 'pickup' ? 'sender' : 'receiver'}.</p>}
        {err && <Banner tone="error">{err}</Banner>}
        <button className="btn-ink w-full" disabled={busy || (step === 'deliver' && code.length !== 4)}>{busy ? <Spinner /> : step === 'pickup' ? 'Picked up, head to receiver' : 'Confirm hand-over'}</button>
      </form>
    </Modal>
  )
}

function PurchaseModal({ o, onClose, onDone }: { o: FoodOrder; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('')
  const [receipt, setReceipt] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const n = Number(amount)
  const over = o.budget != null && n > o.budget
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null)
    const fd = new FormData()
    fd.append('items_total', String(n)); if (receipt) fd.append('receipt', receipt)
    setBusy(true)
    try { await api(`/rider/jobs/${o.id}/purchase`, { scope: 'rider', body: fd }); onDone() } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="What did you pay?">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="amt">Amount on the receipt</label>
          <div className="relative"><span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 font-semibold">₱</span>
            <input id="amt" className="field pl-9 text-lg tnum" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} required autoFocus placeholder="0" /></div>
          {over && <p className="mt-2 text-sm text-amber-700">This is over the customer's budget of {peso(o.budget)}. Make sure they agreed in chat.</p>}
        </div>
        <PhotoPickLight file={receipt} onPick={setReceipt} />
        {n > 0 && <p className="rounded-xl bg-paper px-3 py-2 text-sm">Customer pays you <b className="tnum">{peso(n + o.delivery_fee)}</b> ({peso(n)} goods + {peso(o.delivery_fee)} fee).</p>}
        {err && <Banner tone="error">{err}</Banner>}
        <button className="btn-ink w-full" disabled={busy || !(n > 0)}>{busy ? <Spinner /> : 'Save and head to customer'}</button>
      </form>
    </Modal>
  )
}

function PhotoPickLight({ file, onPick, label = 'Receipt photo', hint = 'Tap to photograph the receipt' }: { file: File | null; onPick: (f: File | null) => void; label?: string; hint?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { if (!file) { setUrl(null); return } const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) }, [file])
  return (
    <label className="block cursor-pointer">
      <span className="label">{label} <span className="font-normal text-ink-3">(recommended)</span></span>
      <span className="relative grid h-32 place-items-center overflow-hidden rounded-xl border border-dashed border-line-2 bg-paper text-sm text-ink-3">
        {url ? <img src={url} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" /> : hint}
      </span>
      <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
    </label>
  )
}

function History({ onClose }: { onClose: () => void }) {
  const { data } = usePoll<{ data: FoodOrder[] }>('/rider/jobs/history', 60000, 'rider')
  return (
    <Modal open onClose={onClose} title="Job history">
      {!data ? <div className="grid place-items-center py-8"><Spinner className="h-5 w-5 text-ink-3" /></div>
        : !data.data.length ? <p className="py-6 text-center text-ink-3">No finished jobs yet.</p>
        : <ul className="divide-y divide-line">
          {data.data.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0"><p className="truncate font-medium">{o.merchant.name}</p><p className="text-xs text-ink-3">{o.type === 'padala' ? 'Padala' : o.type === 'pabakal' ? 'Pabakal' : 'Kaon'} · {dateTime(o.delivered_at ?? o.cancelled_at ?? o.placed_at)} · {o.status_label}</p></div>
              <p className={`shrink-0 font-semibold tnum ${o.status === 'delivered' ? 'text-emerald-700' : 'text-ink-4 line-through'}`}>{peso(o.delivery_fee)}</p>
            </li>
          ))}
        </ul>}
    </Modal>
  )
}
