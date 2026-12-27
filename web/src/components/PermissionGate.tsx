import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { appVariant, isNative } from '../lib/native'
import { Spinner } from './ui'
import { IconPin } from './icons'

type State = 'checking' | 'granted' | 'ask' | 'denied' | 'gps_off'

/**
 * Store apps only: location is required before the app can be used. Bookings, pickups, deliveries and the fake-GPS
 * check all depend on it, so the app explains why and asks on first launch, and stays on this screen until it is
 * allowed. Notifications are asked right after (recommended, not required). The camera is asked only when a photo is
 * taken. The website asks the browser the usual way instead.
 */
export default function PermissionGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(isNative ? 'checking' : 'granted')
  const [busy, setBusy] = useState(false)

  const check = useCallback(async () => {
    const { Geolocation } = await import('@capacitor/geolocation')
    try {
      const p = await Geolocation.checkPermissions()
      setState(p.location === 'granted' || p.coarseLocation === 'granted' ? 'granted' : p.location === 'denied' ? 'denied' : 'ask')
    } catch {
      setState('gps_off') // location services (GPS) are switched off on the phone
    }
  }, [])

  useEffect(() => {
    if (!isNative) return
    check()
    // Back from the phone's Settings: check again.
    const onVis = () => { if (!document.hidden) check() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [check])

  // Once location is allowed, ask for notifications too (new rides, jobs, messages, SOS). Asked once; never blocks.
  useEffect(() => {
    if (state !== 'granted' || !isNative) return
    import('@capacitor/local-notifications').then(async ({ LocalNotifications }) => {
      const p = await LocalNotifications.checkPermissions()
      if (p.display === 'prompt' || p.display === 'prompt-with-rationale') await LocalNotifications.requestPermissions()
    }).catch(() => {})
  }, [state])

  const ask = async () => {
    setBusy(true)
    try {
      const { Geolocation } = await import('@capacitor/geolocation')
      const p = await Geolocation.requestPermissions({ permissions: ['location', 'coarseLocation'] })
      setState(p.location === 'granted' || p.coarseLocation === 'granted' ? 'granted' : 'denied')
    } catch {
      setState('gps_off')
    } finally { setBusy(false) }
  }

  if (state === 'granted') return <>{children}</>
  const partner = appVariant === 'partner'
  const why = partner
    ? 'LazeePH Partner uses your location to show you to nearby passengers and customers, match you with jobs, and let them follow you on the map. It also checks that no fake GPS is used, to keep everyone safe.'
    : 'LazeePH uses your location to set your pickup point, show tricycles near you, let your driver find you, and send your location with an SOS. It also checks that no fake GPS is used, so drivers are never sent to the wrong place.'
  return (
    <div className={`fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 text-center ${partner ? 'bg-night text-white' : 'bg-paper text-ink'}`}>
      {state === 'checking' ? <Spinner /> : <>
        <span className="mb-5 grid h-20 w-20 place-items-center rounded-full bg-brand text-white"><IconPin size={36} /></span>
        <h1 className="text-2xl font-bold">{state === 'gps_off' ? 'Turn on your location' : 'Allow your location'}</h1>
        <p className={`mt-3 max-w-sm text-[15px] ${partner ? 'text-white/70' : 'text-ink-3'}`}>
          {state === 'gps_off' ? 'Your phone\'s location (GPS) is switched off. Swipe down from the top of the screen and turn on Location, then come back.' : why}
        </p>
        {state === 'denied' && (
          <p className={`mt-3 max-w-sm rounded-xl px-3 py-2 text-sm ${partner ? 'bg-white/10 text-white' : 'bg-amber-50 text-amber-900'}`}>
            Location was not allowed. Open your phone's <b>Settings → Apps → {partner ? 'LazeePH Partner' : 'LazeePH'} → Permissions → Location</b> and choose <b>Allow only while using the app</b>, then come back.
          </p>
        )}
        <button className="btn-primary mt-6 w-full max-w-sm text-base" disabled={busy} onClick={state === 'ask' ? ask : check}>
          {busy ? <Spinner /> : state === 'ask' ? 'Allow location' : 'Check again'}
        </button>
        <p className={`mt-4 max-w-sm text-xs ${partner ? 'text-white/50' : 'text-ink-4'}`}>Your location is shared only during a ride or job, and only with the people involved. You can also be asked for notifications (recommended) and, when you take a photo, the camera.</p>
      </>}
    </div>
  )
}
