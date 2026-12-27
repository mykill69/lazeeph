import { useEffect, useState } from 'react'
import { useConfig } from '../lib/config'
import { LazeeLogo, Sloth } from './Brand'

/**
 * Brand splash shown once per app launch (per browser session), like a native app's launch screen.
 * It never blocks longer than ~1.3 s and is skipped entirely for reduced-motion users after the first frame.
 */
export default function Splash({ app, tone = 'brand' }: { app: 'ride' | 'drive' | 'store' | 'rider'; tone?: 'brand' | 'night' }) {
  const { city } = useConfig()
  const key = `trisakay.splash.${app}`
  const [phase, setPhase] = useState<'show' | 'out' | 'gone'>(() => (sessionStorage.getItem(key) ? 'gone' : 'show'))
  useEffect(() => {
    if (phase === 'gone') return
    sessionStorage.setItem(key, '1')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const t1 = setTimeout(() => setPhase('out'), reduce ? 400 : 1150)
    const t2 = setTimeout(() => setPhase('gone'), reduce ? 450 : 1420)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (phase === 'gone') return null

  const night = tone === 'night'
  return (
    <div aria-hidden className={`fixed inset-0 z-[100] flex flex-col items-center justify-center ${night ? 'bg-night text-night-text' : 'bg-paper text-ink'} ${phase === 'out' ? 'splash-out' : ''}`}>
      <div className="splash-mark flex flex-col items-center">
        <Sloth size={112} className="shadow-float" />
        <LazeeLogo tone={night ? 'night' : 'light'} className="mt-6 h-14" title={city.app_name} />
        {app !== 'ride' && <p className={`mt-2 text-lg font-bold ${night ? 'text-night-mute' : 'text-ink-3'}`}>{app === 'drive' ? 'Driver' : app === 'rider' ? 'Rider' : 'Store'}</p>}
        <p className={`mt-3 text-sm font-semibold ${night ? 'text-night-mute' : 'text-ink-2'}`}>Easy, safe, and always local.</p>
        <div className={`mt-3 h-[4px] w-24 overflow-hidden rounded-full ${night ? 'bg-night-3' : 'bg-accent/30'}`}>
          <div className="splash-road h-full w-full rounded-full bg-accent" />
        </div>
      </div>
      <p className={`absolute bottom-[max(2rem,env(safe-area-inset-bottom))] text-center text-xs font-medium ${night ? 'text-night-mute' : 'text-ink-3'}`}>
        {app === 'rider' ? 'Deliveries and Pabakal' : app === 'drive' ? `${city.office.short_name}-accredited tricycles` : app === 'store' ? 'Your store on Kaon' : 'Rides · Food · Pabakal'}<br />{city.name}{city.province ? `, ${city.province}` : ''}
      </p>
    </div>
  )
}
