import { useEffect, useState } from 'react'
import { cancelled, disableQuick, enableQuick, quickAvailable, quickOn } from '../lib/quickLogin'
import { isNative } from '../lib/native'
import { Banner } from './ui'

/** Account setting: sign in with this phone's fingerprint or face unlock. Hidden in a browser; on a phone without one set up, says how. */
export default function QuickLoginToggle({ role, dark = false }: { role: 'passenger' | 'driver' | 'merchant' | 'rider'; dark?: boolean }) {
  const [can, setCan] = useState(false)
  const [on, setOn] = useState(() => quickOn(role))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // Checked again on return, after they set up a fingerprint in the phone's Settings.
  useEffect(() => {
    const check = () => quickAvailable().then(setCan)
    check()
    const v = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', v)
    return () => document.removeEventListener('visibilitychange', v)
  }, [])
  if (!isNative) return null

  const toggle = async () => {
    setBusy(true); setErr(null)
    try { if (on) await disableQuick(role); else await enableQuick(role); setOn(quickOn(role)) }
    catch (e: any) { if (!cancelled(e)) setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <div className={`rounded-2xl border p-4 ${dark ? 'border-night-line' : 'border-line'}`}>
      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block font-semibold">Fingerprint or face sign-in</span>
          <span className={`block text-sm ${dark ? 'text-night-mute' : 'text-ink-3'}`}>{can || on
            ? 'Sign in on this phone without a text code. Your fingerprint and face never leave your phone.'
            : "This phone has no fingerprint or face unlock yet. Add one in your phone's Settings (Security), then come back to turn this on."}</span>
        </span>
        <input type="checkbox" role="switch" className="h-6 w-6 shrink-0 accent-brand-700" checked={on} disabled={busy || (!can && !on)} onChange={toggle} />
      </label>
      {err && <div className="mt-3"><Banner tone="error" dark={dark}>{err}</Banner></div>}
    </div>
  )
}
