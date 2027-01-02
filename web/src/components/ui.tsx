import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { initials } from '../lib/format'
import { privateImage } from '../lib/api'
import type { usePush } from '../lib/push'
import { IconStar, IconX } from './icons'
import { useBackClose } from '../lib/back'

export function Spinner({ className = 'h-5 w-5', label = 'Loading' }: { className?: string; label?: string }) {
  return <span role="status" aria-label={label} className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />
}

export function Avatar({ name, src, size = 48, className = '', tone = 'light' }: { name?: string | null; src?: string | null; size?: number; className?: string; tone?: 'light' | 'dark' }) {
  const [broken, setBroken] = useState(false)
  if (src && !broken) return <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} className={`rounded-full object-cover ${className}`} style={{ width: size, height: size }} />
  const c = tone === 'dark' ? 'bg-night-3 text-night-text' : 'bg-line text-ink-2'
  return <div aria-hidden className={`grid shrink-0 place-items-center rounded-full font-semibold ${c} ${className}`} style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials(name)}</div>
}

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return <span className="inline-flex items-center gap-0.5 text-amber-500" aria-label={`${value.toFixed(1)} out of 5`}>{[1, 2, 3, 4, 5].map((i) => <IconStar key={i} size={size} filled={i <= Math.round(value)} />)}</span>
}

export function StarInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex justify-center gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((i) => (
        <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i} star${i > 1 ? 's' : ''}`} onClick={() => onChange(i)}
          className={`grid h-12 w-12 place-items-center rounded-full transition-colors ${i <= value ? 'text-amber-500' : 'text-line-2 hover:text-amber-300'}`}>
          <IconStar size={32} filled={i <= value} />
        </button>
      ))}
    </div>
  )
}

/** Bottom sheet on phones, centred dialog on larger screens. Closes on backdrop tap, Escape or "Close". */
export function Modal({ open, onClose, title, children, dark = false }: { open: boolean; onClose: () => void; title: string; children: ReactNode; dark?: boolean }) {
  useBackClose(open, onClose)
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className={`sheet-up max-h-[88vh] w-full overflow-y-auto overscroll-contain rounded-t-3xl px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 sm:max-w-md sm:rounded-3xl sm:pt-6 ${dark ? 'border border-console-line bg-console-panel text-console-text' : 'liquid text-ink'}`}>
        <div className={`mx-auto mb-3 h-1 w-9 rounded-full sm:hidden ${dark ? 'bg-console-line' : 'bg-line-2'}`} aria-hidden />
        <div className="mb-4 flex min-h-[44px] items-center justify-between gap-4">
          <h2 className="t-headline">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close"
            className={`tap-44 relative -mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-full ${dark ? 'bg-white/10 text-console-mute hover:text-console-text' : 'bg-ink/[0.06] text-ink-2 hover:bg-ink/10'}`}><IconX size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Banner({ tone = 'info', children, dark = false }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode; dark?: boolean }) {
  const bar = { info: 'border-l-ink-3', warn: 'border-l-amber-500', error: 'border-l-sos', ok: 'border-l-brand' }[tone]
  const bg = dark ? 'bg-night-2 text-night-text' : 'bg-white text-ink shadow-card'
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`break-words rounded-xl border-l-[3px] px-4 py-2.5 text-sm ${bar} ${bg}`}>{children}</div>
}

export function Toast({ message, onDone, action }: { message: ReactNode | null; onDone: () => void; action?: { label: string; onClick: () => void } }) {
  // The timer starts when the message changes, not on every re-render (callers pass a new onDone/action each render,
  // which kept restarting it: the toast never left while the screen was polling).
  const done = useRef(onDone)
  done.current = onDone
  const long = !!action
  useEffect(() => { if (message) { const t = setTimeout(() => done.current(), long ? 6000 : 3500); return () => clearTimeout(t) } }, [message, long])
  if (!message) return null
  return (
    <div role="status" className="sheet-up fixed left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] flex w-[min(94vw,440px)] -translate-x-1/2 items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-float">
      <div className="min-w-0 flex-1">{message}</div>
      {action && <button className="shrink-0 rounded-lg bg-white/15 px-3 py-1.5 text-sm font-semibold hover:bg-white/25" onClick={() => { action.onClick(); onDone() }}>{action.label}</button>}
    </div>
  )
}

export function DemoBadge({ env, dark = false }: { env: string; dark?: boolean }) {
  if (env === 'production') return null
  return <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-eyebrow ${dark ? 'bg-amber-400/15 text-amber-300' : 'bg-amber-100 text-amber-900'}`}>Demo</span>
}

/** Asks once for notification permission; explains the iPhone home-screen step when needed. */
export function PushPrompt({ push, tone = 'light', what }: { push: ReturnType<typeof usePush>; tone?: 'light' | 'dark'; what: string }) {
  const { state, busy, enable, dismiss, dismissed } = push
  if (dismissed || !['off', 'install', 'insecure'].includes(state)) return null
  const dark = tone === 'dark'
  const box = dark ? 'border-night-line bg-night-2 text-night-text' : 'border-line bg-paper text-ink'
  const sub = dark ? 'text-night-mute' : 'text-ink-3'
  return (
    <div className={`rounded-2xl border p-4 text-sm ${box}`}>
      <p className="font-semibold">Turn on notifications</p>
      <p className={`mt-0.5 ${sub}`}>
        {state === 'install' ? <>On iPhone, tap Share, then <b>Add to Home Screen</b>. Open the app from there to get {what}, even when it is closed.</>
          : state === 'insecure' ? <>Notifications need a secure (https) connection. They work on localhost but not on a plain local-network address.</>
          : <>Get {what} in your notification bar, even when the app is in the background.</>}
      </p>
      <div className="mt-2 flex gap-2">
        {state === 'off' && <button className={`${dark ? 'btn-light' : 'btn-ink'} btn-sm`} onClick={enable} disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Turn on'}</button>}
        <button className={`btn-sm rounded-[10px] px-3 font-semibold ${sub} hover:underline`} onClick={dismiss}>Not now</button>
      </div>
    </div>
  )
}

/** Short line for menus: whether notifications are on, and how to fix it if not. */
/** An on/off switch (the one look for every setting in every app). */
export function Switch({ checked, onChange, disabled = false, label, dark = false }: { checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; label: string; dark?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-45 ${checked ? 'bg-brand-700' : dark ? 'bg-night-3' : 'bg-line-2'}`}>
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`} aria-hidden />
    </button>
  )
}

/** bare: a plain row for a settings list (no box of its own). */
export function PushStatus({ push, dark = false, bare = false }: { push: ReturnType<typeof usePush>; dark?: boolean; bare?: boolean }) {
  const text: Record<string, string> = {
    on: 'On for this device.', off: 'Off.', denied: 'Blocked. Allow notifications for this site in your browser settings.',
    install: 'On iPhone, add this app to your Home Screen first.', unsupported: 'Not supported by this browser.',
    insecure: 'Needs a secure (https) connection.', unavailable: 'Not set up on the server.',
    local: 'On while the app is open or in the background. Alerts with the app fully closed come with the store release.',
  }
  return (
    <div className={`flex items-center justify-between gap-3 text-sm ${bare ? '' : `rounded-xl px-3 py-3 ${dark ? 'bg-console-panel2' : 'bg-paper'}`}`}>
      <div><p className={bare ? 't-body font-semibold' : 'font-semibold'}>{bare ? 'Ride and order alerts' : 'Notifications'}</p><p className={dark ? 'text-console-mute' : 'text-ink-3'}>{text[push.state]}</p></div>
      {push.state === 'off' && <button className={`${dark ? 'c-btn-primary' : 'btn-ink btn-sm'}`} onClick={push.enable} disabled={push.busy}>Turn on</button>}
    </div>
  )
}

/**
 * A private document picture (ID, licence, OR/CR, receipt). Drawn as a background, not an <img>, so the browser offers no
 * "Save image" / "Open image in new tab", and right-click and dragging are blocked. Screenshots can't be stopped.
 */
export function SafeImage({ src, alt, className = '', fit = 'contain' }: { src: string; alt: string; className?: string; fit?: 'contain' | 'cover' }) {
  return <div role="img" aria-label={alt} className={`select-none ${className}`} onContextMenu={(e) => e.preventDefault()} onDragStart={(e) => e.preventDefault()}
    style={{ backgroundImage: `url("${src}")`, backgroundSize: fit, backgroundPosition: 'center', backgroundRepeat: 'no-repeat', WebkitTouchCallout: 'none' } as React.CSSProperties} />
}

/** Tap a private picture to see it full size in a viewer on the page (never a new tab). */
export function ViewableImage({ src, alt, className = '', fit = 'contain' }: { src: string; alt: string; className?: string; fit?: 'contain' | 'cover' }) {
  const [open, setOpen] = useState(false)
  useBackClose(open, () => setOpen(false))
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc)
  }, [open])
  return <>
    <button type="button" className={`block cursor-zoom-in ${className}`} onClick={() => setOpen(true)} aria-label={`View ${alt}`}><SafeImage src={src} alt={alt} fit={fit} className="h-full w-full" /></button>
    {open && createPortal(
      <div className="fixed inset-0 z-[200] flex flex-col bg-black/90" role="dialog" aria-modal="true" aria-label={alt} onClick={() => setOpen(false)} onContextMenu={(e) => e.preventDefault()}>
        <div className="flex items-center justify-between p-4 text-white"><p className="text-sm font-semibold">{alt}</p><button type="button" className="rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-white/10" onClick={() => setOpen(false)}>Close</button></div>
        <SafeImage src={src} alt={alt} className="mx-4 mb-4 flex-1" />
      </div>, document.body)}
  </>
}

/** An image that needs the signed-in user's token (receipts, ID photos). Tap to view full size on the page. */
export function PrivateImage({ path, scope, alt, className = '' }: { path: string; scope: import('../lib/api').Scope; alt: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let url: string | null = null
    let live = true
    setSrc(null); setFailed(false)
    privateImage(path, scope).then((u) => { url = u; if (live) setSrc(u); else URL.revokeObjectURL(u) }).catch(() => live && setFailed(true))
    return () => { live = false; if (url) URL.revokeObjectURL(url) }
  }, [path, scope])
  if (failed) return <div className={`grid place-items-center bg-paper text-xs text-ink-3 ${className}`}>Couldn't load image</div>
  if (!src) return <div className={`grid place-items-center bg-paper ${className}`}><Spinner className="h-5 w-5 text-ink-3" /></div>
  return <ViewableImage src={src} alt={alt} fit="cover" className={className} />
}
