import { useTheme, type ThemePref } from '../lib/theme'

const OPTIONS: [ThemePref, string][] = [['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']]
const Sun = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
const Moon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" /></svg>

/**
 * Appearance switch. tone: light (passenger, store), night (partner apps), console (admin).
 * compact: a single round button that steps Automatic -> Light -> Dark (for headers).
 */
export default function ThemeToggle({ tone = 'light', compact = false, className = '', hideLabel = false }: { tone?: 'light' | 'night' | 'console' | 'onBrand'; compact?: boolean; className?: string; hideLabel?: boolean }) {
  const t = useTheme()
  if (compact) {
    const next: ThemePref = t.pref === 'auto' ? 'light' : t.pref === 'light' ? 'dark' : 'auto'
    const label = OPTIONS.find(([k]) => k === t.pref)![1]
    const look = tone === 'onBrand' ? 'border-white/30 bg-white/10 text-white hover:bg-white/20' : tone === 'console' ? 'border-console-line text-console-text hover:bg-console-panel2' : tone === 'night' ? 'border-night-line text-night-text hover:bg-night-2' : 'border-line-2 text-ink hover:bg-paper'
    return (
      <button type="button" onClick={() => t.set(next)} title={`Appearance: ${label}. Tap to change.`} aria-label={`Appearance: ${label}. Change`}
        className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${look} ${className}`}>
        {t.pref === 'dark' ? <Moon /> : <Sun />}<span>{t.pref === 'auto' ? 'Auto' : label}</span>
      </button>
    )
  }
  const box = tone === 'console' ? 'bg-console-panel2 border-console-line' : tone === 'night' ? 'bg-night-2 border-night-line' : 'bg-paper border-line'
  const on = tone === 'console' ? 'bg-console-panel text-console-text shadow-sm ring-1 ring-console-line' : tone === 'night' ? 'bg-night-3 text-night-text shadow-sm' : 'bg-white text-ink shadow-sm'
  const off = tone === 'console' ? 'text-console-mute' : tone === 'night' ? 'text-night-mute' : 'text-ink-3'
  return (
    <div className={className}>
      {!hideLabel && <p className={`mb-1.5 text-sm font-medium ${off}`}>Appearance</p>}
      <div role="radiogroup" aria-label="Appearance" className={`grid grid-cols-3 gap-1 rounded-xl border p-1 ${box}`}>
        {OPTIONS.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={t.pref === k} onClick={() => t.set(k)}
            className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors ${t.pref === k ? on : off}`}>{label}</button>
        ))}
      </div>
      <p className={`mt-1.5 text-xs ${off}`}>Automatic follows your phone or computer{tone === 'light' || tone === 'onBrand' ? '' : '. This app stays dark unless you choose Light'}.</p>
    </div>
  )
}
