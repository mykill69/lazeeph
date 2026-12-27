import QRCode from 'qrcode'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { apost, aget, ErrorNote } from './aui'

type Status = { enabled: boolean; required: boolean }

/** Scan the QR with an authenticator app, then type its first code. */
function SetupSteps({ onDone }: { onDone: () => void }) {
  const [s, setS] = useState<{ secret: string; uri: string; qr: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setErr(null); setBusy(true)
    try {
      const r = await apost<{ secret: string; uri: string }>('/admin/me/two-factor/setup')
      setS({ ...r, qr: await QRCode.toDataURL(r.uri, { margin: 1, width: 200 }) })
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const confirm = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null); setBusy(true)
    try { await apost('/admin/me/two-factor/confirm', { code: new FormData(e.currentTarget).get('code') }); onDone() }
    catch (x: any) { setErr(x.message) } finally { setBusy(false) }
  }
  if (!s) return (
    <div className="space-y-3">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-console-mute">
        <li>Install an authenticator app on your phone (Google Authenticator or Microsoft Authenticator).</li>
        <li>Scan the code that appears, then type the 6-digit code the app shows.</li>
      </ol>
      <button className="c-btn-primary" onClick={start} disabled={busy}>Start set-up</button>
      <ErrorNote error={err} />
    </div>
  )
  return (
    <form onSubmit={confirm} className="space-y-3">
      <img src={s.qr} alt="QR code for your authenticator app" className="keep-white h-[200px] w-[200px] rounded-lg bg-white p-2" />
      <p className="text-xs text-console-mute">Can't scan? Enter this key in the app: <span className="select-all break-all font-mono text-console-text">{s.secret}</span></p>
      <label className="block text-sm text-console-mute">Code from the app
        <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required className="c-field mt-1 max-w-[160px] font-mono tracking-widest" />
      </label>
      <button className="c-btn-primary" disabled={busy}>Turn on</button>
      <ErrorNote error={err} />
    </form>
  )
}

/** Profile panel: status, turn on, or turn off (when the role does not require it). */
export function TwoFactorPanel() {
  const [st, setSt] = useState<Status | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = () => aget<Status>('/admin/me/two-factor').then(setSt).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  const off = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null)
    const f = new FormData(e.currentTarget)
    try { await apost('/admin/me/two-factor/disable', { password: f.get('password'), code: f.get('code') }); load() } catch (x: any) { setErr(x.message) }
  }
  if (!st) return <ErrorNote error={err} />
  if (!st.enabled) return <SetupSteps onDone={load} />
  return (
    <div className="space-y-3 text-sm">
      <p className="text-emerald-300">Two-step sign-in is on. You'll enter a code from your authenticator app each time you sign in.</p>
      {st.required ? <p className="text-console-mute">It is required for your role. Lost your phone? Ask the platform administrator to reset it.</p> : (
        <form onSubmit={off} className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-console-mute">Password<input name="password" type="password" required className="c-field mt-1" /></label>
          <label className="text-xs text-console-mute">Code<input name="code" inputMode="numeric" required maxLength={7} className="c-field mt-1 max-w-[120px] font-mono" /></label>
          <button className="c-btn-ghost">Turn off</button>
        </form>
      )}
      <ErrorNote error={err} />
    </div>
  )
}

/** Roles that must use two-step sign-in see only the set-up until it is on (the API refuses everything else). */
export function TwoFactorGate({ children }: { children: ReactNode }) {
  const [st, setSt] = useState<Status | null>(null)
  const load = () => aget<Status>('/admin/me/two-factor').then(setSt).catch(() => setSt({ enabled: true, required: false }))
  useEffect(() => { load() }, [])
  if (!st) return null
  if (st.required && !st.enabled) return (
    <div className="mx-auto max-w-lg">
      <section className="c-panel p-5">
        <h1 className="text-xl font-semibold text-white">Turn on two-step sign-in</h1>
        <p className="mb-4 mt-1 text-sm text-console-mute">Your role can change money, staff or city settings, so a password alone is not enough. This takes a minute.</p>
        <SetupSteps onDone={load} />
      </section>
    </div>
  )
  return <>{children}</>
}
