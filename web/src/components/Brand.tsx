import sloth from '../assets/lazee-sloth.webp'
import { WORDMARK as W } from './brandPaths'

/**
 * LazeePH brand pieces. The wordmark is the vector trace of the official logo; the PH pill always stays orange.
 * tone: light = for light screens, night = for the partner apps and console (both follow the light/dark switch
 * through CSS variables in index.css), white = on orange (the pill turns brown, as in the brand sheet).
 */
type Tone = 'light' | 'night' | 'white'
const INK: Record<Tone, [string, string]> = {
  light: ['rgb(var(--logo-ink))', 'rgb(var(--logo-eye))'],
  night: ['rgb(var(--logo-n-ink))', 'rgb(var(--logo-n-eye))'],
  white: ['#FFFFFF', '#C24B06'],
}

export function LazeeLogo({ tone = 'light', className = 'h-8', title = 'LazeePH' }: { tone?: Tone; className?: string; title?: string }) {
  const [letters, eyes] = INK[tone]
  return (
    <svg viewBox={W.viewBox} className={`w-auto ${className}`} role="img" aria-label={title}>
      <path fill={eyes} d={W.cream} />
      <path fill={letters} fillRule="evenodd" d={W.brown} />
      <path fill={tone === 'white' ? '#4A2511' : '#EE6A12'} d={W.orange} />
      <path fill="#FFFFFF" fillRule="evenodd" d={W.white} />
      <path fill={tone === 'white' ? '#FFFFFF' : '#FFB627'} d={W.yellow} />
    </svg>
  )
}

/** Lazee the sloth in his duyan, as on the app icon. */
export function Sloth({ size = 64, className = '', rounded = 'rounded-[22%]' }: { size?: number; className?: string; rounded?: string }) {
  return <img src={sloth} width={size} height={size} alt="" aria-hidden draggable={false} decoding="async" className={`shrink-0 ${rounded} ${className}`} style={{ width: size, height: size }} />
}

/** The logo lockup: sloth tile + wordmark, as in the brand sheet. */
export function BrandLockup({ tone = 'light', size = 40, title = 'LazeePH', className = '' }: { tone?: Tone; size?: number; title?: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <Sloth size={size} className={tone === 'white' ? 'shadow-float ring-2 ring-white/40' : 'shadow-card'} />
      <LazeeLogo tone={tone} title={title} className={size >= 40 ? 'h-8' : size >= 32 ? 'h-6' : 'h-5'} />
    </span>
  )
}
