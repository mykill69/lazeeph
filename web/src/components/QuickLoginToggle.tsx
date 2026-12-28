import { useEffect, useState } from 'react'
import { cancelled, disableQuick, enableQuick, quickAvailable, quickOn } from '../lib/quickLogin'
import { isNative } from '../lib/native'
import { Banner, Switch } from './ui'

/** Account setting: sign in with this phone's fingerprint or face unlock. Hidden in a browser; on a phone without one set up, says how. */
export default function QuickLoginToggle({ role, dark = false, bare = false }: { role: 'passenger' | 'driver' | 'merchant' | 'rider'; dark?: boolean; bare?: boolean }) {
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
    <div className={bare ? '' : `rounded-2xl border p-4 ${dark ? 'border-night-line' : 'border-line'}`}>
      <div className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-[15px] font-semibold">Fingerprint or face sign-in</span>
          <span className={`block text-sm ${dark ? 'text-night-mute' : 'text-ink-3'}`}>{can || on
            ? 'Sign in on this phone without a text code. Your fingerprint and face never leave your phone.'
            : "This phone has no fingerprint or face unlock yet. Add one in your phone's Settings (Security), then come back to turn this on."}</span>
        </span>
        <Switch checked={on} onChange={toggle} disabled={busy || (!can && !on)} label="Fingerprint or face sign-in" dark={dark} />
      </div>
      {err && <div className="mt-3"><Banner tone="error" dark={dark}>{err}</Banner></div>}
    </div>
  )
}
