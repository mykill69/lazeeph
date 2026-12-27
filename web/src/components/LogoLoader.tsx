import { Sloth } from './Brand'

/**
 * Full-screen sign-in loader: Lazee breathing inside an orbiting ring with a yellow spark.
 * tone: brand (orange, passenger/store), night (rider/driver), console (admin): the calm ones show the plain mark.
 */
export default function LogoLoader({ label = 'Signing you in', tone = 'brand' }: { label?: string; tone?: 'brand' | 'night' | 'console' }) {
  const bg = { brand: 'bg-gradient-to-b from-brand-600 to-brand-800 text-white', night: 'bg-night text-night-text', console: 'bg-console-bg text-console-text' }[tone]
  const ring = tone === 'brand' ? 'rgb(255 255 255 / 0.22)' : 'rgb(255 255 255 / 0.12)'
  return (
    <div role="status" aria-live="polite" className={`fixed inset-0 z-[90] flex flex-col items-center justify-center ${bg}`}>
      {/* soft glow behind the mark */}
      <span aria-hidden className="pointer-events-none absolute h-64 w-64 rounded-full bg-white/10 blur-3xl" />
      <div className="relative grid h-28 w-28 place-items-center" aria-hidden>
        <svg className="klik-orbit absolute inset-0" viewBox="0 0 112 112" fill="none">
          <circle cx="56" cy="56" r="50" stroke={ring} strokeWidth="4" />
          <path d="M56 6a50 50 0 0 1 50 50" stroke="white" strokeWidth="4" strokeLinecap="round" />
          <circle cx="106" cy="56" r="6" fill="#FFB627" />
        </svg>
        <span className="klik-breathe block rounded-[22px] shadow-float"><Sloth size={72} /></span>
      </div>
      <p className="mt-6 flex items-center text-[15px] font-semibold">
        {label}<span className="klik-dot">.</span><span className="klik-dot">.</span><span className="klik-dot">.</span>
      </p>
    </div>
  )
}
