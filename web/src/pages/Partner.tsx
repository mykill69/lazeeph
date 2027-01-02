import { Link } from 'react-router-dom'
import { useConfig } from '../lib/config'
import { BrandLockup } from '../components/Brand'
import ThemeToggle from '../components/ThemeToggle'
import { IconBike, IconChevronRight, IconFile, IconStore, TrikeIcon } from '../components/icons'

/** First screen of the LazeePH Partner app: drivers, riders and stores pick their workspace. */
export default function Partner() {
  const { city } = useConfig()
  const apps = [
    { to: '/drive', icon: <TrikeIcon size={26} />, title: 'Tricycle driver', text: 'Go online and accept ride bookings. For drivers verified by LazeePH.' },
    { to: '/rider', icon: <IconBike size={24} />, title: 'Delivery rider', text: 'Take Kaon food orders, Pabakal errands and Padala parcels near you.' },
    { to: '/store', icon: <IconStore size={24} />, title: 'Store', text: 'Accept orders, mark them ready and manage your menu.' },
  ]
  return (
    <main className="min-h-full bg-night px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))] text-white">
      <div className="mx-auto max-w-md">
        <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2.5"><BrandLockup tone="night" size={40} title={city.app_name} /><span className="text-lg font-bold text-night-mute">Partner</span></span><ThemeToggle compact tone="night" /></div>
        <h1 className="mt-8 text-3xl font-bold leading-tight">How do you work with {city.app_name}?</h1>
        <p className="mt-2 text-night-mute">Pick one to start. Each workspace keeps its own sign-in.</p>
        <ul className="mt-6 space-y-3">
          {apps.map((a) => (
            <li key={a.to}>
              <Link to={a.to} className="flex min-h-[84px] items-center gap-4 rounded-2xl border border-night-line bg-night-2 p-4 transition-colors hover:bg-white/10 active:bg-white/15">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white text-brand">{a.icon}</span>
                <span className="min-w-0 flex-1"><span className="block text-lg font-semibold">{a.title}</span><span className="block text-sm text-night-mute">{a.text}</span></span>
                <IconChevronRight size={20} className="shrink-0 text-night-mute" />
              </Link>
            </li>
          ))}
        </ul>
        <Link to="/apply" className="mt-6 flex items-center gap-3 rounded-2xl border border-dashed border-night-line p-4 text-sm text-night-mute hover:bg-white/5">
          <IconFile size={20} /><span className="flex-1">Not approved yet? <b className="font-semibold text-white">Apply as a tricycle driver</b></span>
        </Link>
        <nav className="mt-8 flex flex-wrap justify-center gap-x-4 text-sm text-night-mute" aria-label="Legal">
          <Link to="/legal/terms" className="inline-flex min-h-[44px] items-center hover:text-white">Terms of Service</Link>
          <Link to="/legal/privacy" className="inline-flex min-h-[44px] items-center hover:text-white">Privacy Policy</Link>
          <Link to="/legal/eula" className="inline-flex min-h-[44px] items-center hover:text-white">EULA</Link>
        </nav>
      </div>
    </main>
  )
}
