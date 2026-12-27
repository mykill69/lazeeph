import { Link } from 'react-router-dom'
import { useConfig } from '../lib/config'
import { BrandLockup } from '../components/Brand'
import ThemeToggle from '../components/ThemeToggle'
import { IconAlert, IconBike, IconChevronRight, IconFile, IconQr, IconShield, IconStore, TrikeIcon } from '../components/icons'
import { ArtFood, ArtParcel, ArtShopping, ArtTricycle } from '../components/illustrations'

/** Public front door: what LazeePH is, the way into each app, and how to check a driver. */
export default function Home() {
  const { city, platform } = useConfig()
  const office = city.office.short_name
  const services = [
    { art: <ArtTricycle size={46} />, name: 'Sakay', text: 'Tricycle rides', delay: '0s' },
    { art: <ArtShopping size={46} />, name: 'Pabakal', text: 'A rider buys it for you', delay: '.6s' },
    { art: <ArtParcel size={46} />, name: 'Padala', text: 'Send a parcel in town', delay: '1.2s' },
    { art: <ArtFood size={46} />, name: 'Kaon', text: 'Food from local stores', delay: '1.8s', soon: true },
  ]
  const partners = [
    { to: '/drive', icon: <TrikeIcon size={24} />, title: 'Driver app', text: `For ${office}-accredited tricycle drivers: go online and accept bookings.` },
    { to: '/rider', icon: <IconBike size={22} />, title: 'Rider app', text: 'Become a rider: sign up in the app with your licence and OR/CR, then take Kaon, Pabakal and Padala jobs.' },
    { to: '/store', icon: <IconStore size={22} />, title: 'Store app', text: 'For restaurants and stalls on Kaon: take orders and manage your menu.' },
    { to: '/apply', icon: <IconFile size={22} />, title: 'Apply as a driver', text: `Send your accreditation application to ${office}.` },
  ]
  const trust = [
    { icon: <IconShield size={20} />, title: `${office}-accredited`, text: 'Every tricycle driver is checked by the city.' },
    { icon: <IconBike size={20} />, title: 'Vetted riders', text: "Every rider's licence and live face are checked before their first job." },
    { icon: <IconAlert size={20} />, title: 'Help in one press', text: 'SOS goes straight to responders, with your location.' },
    { icon: <IconQr size={20} />, title: 'Every trip recorded', text: 'Scan a driver’s ID to see their live record.' },
  ]

  return (
    <main className="min-h-full bg-paper pb-12">
      {/* Hero */}
      <header className="relative overflow-hidden rounded-b-[36px] bg-gradient-to-br from-brand-500 via-brand-600 to-brand-800 px-5 pb-14 pt-[max(1.25rem,env(safe-area-inset-top))] text-white">
        <span aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-accent/40 blur-3xl" />
        <span aria-hidden className="pointer-events-none absolute -left-24 bottom-0 h-64 w-64 rounded-full bg-cocoa/25 blur-3xl" />
        <span aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:18px_18px]" />

        <div className="relative mx-auto max-w-5xl">
          <nav className="flex items-center justify-between">
            <BrandLockup tone="white" size={40} title={city.app_name} />
            <span className="flex items-center gap-2"><ThemeToggle compact tone="onBrand" /><Link to="/admin" className="rounded-full border border-white/30 bg-white/10 px-3.5 py-1.5 text-sm font-semibold backdrop-blur hover:bg-white/20">Admin</Link></span>
          </nav>

          <div className="mt-10 grid items-center gap-10 md:grid-cols-[1.1fr_1fr]">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/70">{city.name}{city.province ? `, ${city.province}` : ''}</p>
              <h1 className="mt-3 text-[42px] font-bold leading-[1.04] tracking-tight sm:text-6xl">Life made easy, <span className="text-cocoa">right where you are.</span></h1>
              <p className="mt-4 max-w-md text-lg leading-relaxed text-white/85">
                <b>Ngaa maglakat pa?</b> Book a tricycle, send a rider to buy anything, or send a parcel across town. Pay in cash when it arrives. Food from local stores is coming soon.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link to="/ride" className="inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-white px-6 text-base font-bold text-brand shadow-float transition-transform hover:-translate-y-0.5">Get the {city.app_name} app<IconChevronRight size={18} /></Link>
                <a href="#partners" className="inline-flex min-h-[52px] items-center rounded-2xl border border-white/35 bg-white/10 px-5 text-base font-semibold backdrop-blur hover:bg-white/20">Drive, deliver or sell</a>
              </div>
            </div>

            <ul className="grid grid-cols-2 gap-3" aria-label="Services">
              {services.map((s) => (
                <li key={s.name} className="float-y rounded-3xl border border-white/30 bg-white/15 p-4 shadow-[0_10px_30px_rgba(94,36,3,0.25)] backdrop-blur-md" style={{ animationDelay: s.delay }}>
                  <span className="relative inline-grid">
                    <span className={`grid h-16 w-16 place-items-center rounded-2xl bg-white shadow-sm ${s.soon ? 'opacity-60 grayscale' : ''}`}>{s.art}</span>
                    {s.soon && <span className="absolute -right-3 -top-2 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm">Soon</span>}
                  </span>
                  <p className="mt-3 text-lg font-bold">{s.name}</p>
                  <p className="text-sm text-white/80">{s.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-5">
        {/* Trust */}
        <section className="relative -mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Why it is safe">
          {trust.map((t) => (
            <div key={t.title} className="rounded-2xl border border-white bg-white p-4 shadow-[0_8px_24px_rgba(31,79,216,0.10)]">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand">{t.icon}</span>
              <p className="mt-3 font-semibold">{t.title}</p>
              <p className="mt-0.5 text-sm text-ink-3">{t.text}</p>
            </div>
          ))}
        </section>

        {/* Partner apps */}
        <section id="partners" className="mt-12 scroll-mt-6">
          <p className="eyebrow">Work with {city.app_name}</p>
          <h2 className="mt-2 text-[28px] font-bold leading-tight">Drivers, riders and stores</h2>
          <nav className="mt-5 grid gap-3 sm:grid-cols-2" aria-label="Partner apps">
            {partners.map((p) => (
              <Link key={p.to} to={p.to} className="glass group flex items-start gap-4 rounded-2xl p-4 transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 text-white">{p.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-semibold">{p.title}</span>
                  <span className="mt-0.5 block text-sm text-ink-3">{p.text}</span>
                </span>
                <IconChevronRight size={20} className="mt-1 shrink-0 text-ink-4 transition-transform group-hover:translate-x-1 group-hover:text-brand" />
              </Link>
            ))}
          </nav>
        </section>

        {/* Checking a driver + office */}
        <section className="mt-12 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl bg-ink p-5 text-white">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10"><IconQr size={20} /></span>
            <h2 className="mt-3 text-lg font-semibold">Checking a driver</h2>
            <p className="mt-1 text-sm text-white/75">Scan the QR code on the driver’s ID card. The result comes live from the {office} records. A screenshot is not proof.</p>
          </div>
          <div className="glass rounded-2xl p-5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent-50 text-accent-700"><IconShield size={20} /></span>
            <h2 className="mt-3 text-lg font-semibold">{city.office.name}</h2>
            <p className="mt-1 text-sm text-ink-3">
              {city.office.address ?? office}
              {city.office.phone && <><br /><a className="link" href={`tel:${city.office.phone}`}>{city.office.phone}</a></>}
            </p>
          </div>
        </section>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6 text-sm text-ink-3">
          <span className="flex items-center gap-2"><BrandLockup size={28} title={city.app_name} /> · {city.name}</span>
          {platform.env !== 'production' && <span className="text-xs text-ink-4">Development build. Demo records are marked “DEMO”.</span>}
        </footer>
      </div>
    </main>
  )
}
