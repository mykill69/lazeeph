// The screen kit: the one look for every feature screen in the passenger app (iLista, Pabakal, Padala, Kaon, Deals).
//
// Rules it enforces, so screens don't drift:
// - Liquid Glass (.liquid) only on the floating layer: the top bar, its round buttons, the segmented control.
//   Content sits on flat cards (no drop shadows). The primary action stays a solid brand button.
// - 8-point spacing: 8 / 16 / 24 / 32 / 48. One screen margin (16 px). Tight inside a group, 24 px between groups.
// - Four text styles (t-title, t-headline, t-body, t-caption), two weights (400, 600). Hierarchy by size and colour.
// - Colour: neutrals for surfaces and text; the brand colour only for the primary action, active states and key data.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconBack, IconCheck, IconChevronRight, IconChevronUp, IconSearch, IconX } from './icons'
import { Sloth } from './Brand'
import { useBackClose } from '../lib/back'

/** A round glass button for the top bar (44 px). */
export function GlassButton({ label, onClick, children, active = false }: { label: string; onClick: () => void; children: ReactNode; active?: boolean }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition-transform active:scale-95 ${active ? 'bg-brand-50 text-brand-700' : 'liquid text-ink'}`}>
      {children}
    </button>
  )
}

/**
 * The floating top bar. It sits over the content (sticky); clear at the top of the page, frosted glass once the page
 * scrolls, when the compact title also fades in. Back on the left, actions on the right, `below` floats with it.
 */
export function TopBar({ title, onBack, backLabel = 'Back', actions, below, compact }: {
  title: string; onBack?: () => void; backLabel?: string; actions?: ReactNode; below?: ReactNode; compact: boolean
}) {
  return (
    <header className={`sticky top-0 z-30 px-4 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))] transition-colors duration-200 ${compact ? 'liquid' : 'bg-paper'}`}>
      <div className="flex h-11 items-center gap-2">
        {onBack ? <GlassButton label={backLabel} onClick={onBack}><IconBack size={22} /></GlassButton> : <span className="w-11" aria-hidden />}
        <p className={`min-w-0 flex-1 truncate text-center t-body font-semibold text-ink transition-opacity duration-200 ${compact ? 'opacity-100' : 'opacity-0'}`} aria-hidden={!compact}>{title}</p>
        <div className="flex shrink-0 items-center gap-2">{actions ?? <span className="w-11" aria-hidden />}</div>
      </div>
      {below && <div className="mt-2">{below}</div>}
    </header>
  )
}

/**
 * The header for task screens (forms like Pabakal, Padala, Checkout): back button and the title on one line, so the
 * form starts high on the screen. Frosted glass once the page scrolls.
 */
export function FormBar({ title, sub, onBack, compact, trailing }: { title: string; sub?: ReactNode; onBack: () => void; compact: boolean; trailing?: ReactNode }) {
  return (
    <header className={`sticky top-0 z-30 flex items-center gap-3 px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] transition-colors duration-200 ${compact ? 'liquid' : 'bg-paper'}`}>
      <GlassButton label="Back" onClick={onBack}><IconBack size={22} /></GlassButton>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[22px] font-semibold leading-tight tracking-tightish text-ink">{title}</h1>
        {sub && <p className="truncate t-caption text-ink-3">{sub}</p>}
      </div>
      {trailing}
    </header>
  )
}

/** A solid round brand button: the one primary action of a screen, when it lives in the top bar (44 px). */
export function PrimaryRound({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-white transition-transform hover:bg-brand/90 active:scale-95">
      {children}
    </button>
  )
}

/** The large title at the top of the content. One per screen. */
export function LargeTitle({ title, eyebrow, sub, trailing }: { title: ReactNode; eyebrow?: ReactNode; sub?: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="flex items-end gap-4 px-4 pt-1">
      <div className="min-w-0 flex-1">
        {eyebrow && <p className="t-caption font-semibold uppercase tracking-eyebrow text-ink-3">{eyebrow}</p>}
        <h1 className="t-title break-words text-ink">{title}</h1>
        {sub && <p className="t-body text-ink-3">{sub}</p>}
      </div>
      {trailing}
    </div>
  )
}

/** Tracks whether a scroll container has moved past the large title, for TopBar's compact state. */
export function useScrolled(threshold = 48) {
  const ref = useRef<HTMLElement | null>(null)
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const on = () => setScrolled(el.scrollTop > threshold)
    on()
    el.addEventListener('scroll', on, { passive: true })
    return () => el.removeEventListener('scroll', on)
  }, [threshold])
  return { ref, scrolled }
}

/** A glass segmented control. Scrolls sideways when the options don't fit. */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[]; label: string }) {
  return (
    <div className="liquid no-scrollbar flex overflow-x-auto rounded-full p-1" role="tablist" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="tab" aria-selected={value === v} onClick={() => onChange(v)}
          className={`h-9 min-w-[64px] flex-1 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors ${value === v ? 'bg-brand-700 text-white' : 'text-ink-3 hover:text-ink'}`}>
          {text}
        </button>
      ))}
    </div>
  )
}

/** A section: a heading with an optional text action, then its content. 24 px above, 8 px between heading and body. */
export function Section({ title, action, onAction, children, className = '' }: { title?: ReactNode; action?: string; onAction?: () => void; children: ReactNode; className?: string }) {
  return (
    <section className={`mt-5 ${className}`}>
      {(title || action) && (
        <div className="mb-2 flex min-h-[28px] items-center justify-between gap-4 px-4">
          {title && <h2 className="t-headline text-ink">{title}</h2>}
          {action && <button type="button" className="tap-44 relative -mr-2 px-2 t-body font-semibold text-brand-700" onClick={onAction}>{action}</button>}
        </div>
      )}
      {children}
    </section>
  )
}

/** The content card: flat, hairline edge, no shadow. `inset` adds the 16 px padding for free content. */
export function Card({ children, className = '', inset = false }: { children: ReactNode; className?: string; inset?: boolean }) {
  return <div className={`mx-4 overflow-hidden rounded-[20px] bg-white ring-1 ring-inset ring-line ${inset ? 'p-4' : ''} ${className}`}>{children}</div>
}

/** Rows inside a Card, divided by hairlines that start where the text starts. */
export function Rows({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-line [&>li]:ml-4 [&>li]:pr-4 [&>li:first-child]:border-t-0">{children}</ul>
}

/** A tinted icon tile for a row (32 px). Neutral by default; brand only for the thing that matters. */
export function IconTile({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'warn' }) {
  const t = { neutral: 'bg-paper text-ink-2', brand: 'bg-brand-50 text-brand-700', warn: 'bg-amber-50 text-amber-700' }[tone]
  return <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] ${t}`}>{children}</span>
}

/** One tappable row: icon, title, a short line under it, a value or chevron on the right. 56 px tall or more. */
export function Row({ icon, title, sub, value, onClick, chevron = true, danger = false, children }: {
  icon?: ReactNode; title: ReactNode; sub?: ReactNode; value?: ReactNode; onClick?: () => void; chevron?: boolean; danger?: boolean; children?: ReactNode
}) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className={`block break-words t-body ${danger ? 'font-semibold text-sos' : 'text-ink'}`}>{title}</span>
        {sub && <span className="block t-caption text-ink-3">{sub}</span>}
      </span>
      {value != null && <span className="shrink-0 t-body text-ink-3">{value}</span>}
      {children}
      {onClick && chevron && <IconChevronRight size={18} className="shrink-0 text-ink-4" />}
    </>
  )
  return (
    <li>
      {onClick
        ? <button type="button" className="flex min-h-[52px] w-full items-center gap-3 py-2 text-left active:opacity-60" onClick={onClick}>{body}</button>
        : <div className="flex min-h-[52px] items-center gap-3 py-2">{body}</div>}
    </li>
  )
}

/** The search field: a filled, borderless field (the iOS look), 44 px. */
export function SearchField({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <IconSearch size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
      <label htmlFor={id} className="sr-only">{placeholder}</label>
      <input id={id} type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="h-11 w-full rounded-full bg-ink/[0.06] pl-11 pr-10 t-body text-ink placeholder:text-ink-3 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/30 [&::-webkit-search-cancel-button]:hidden" />
      {value && <button type="button" className="tap-44 absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-ink-3" onClick={() => onChange('')} aria-label="Clear search"><IconX size={16} /></button>}
    </div>
  )
}

/** The empty state: a picture, one line of what belongs here, one way to add it. */
export function EmptyState({ art, title, text, cta, onClick }: { art?: ReactNode; title?: string; text: string; cta?: string; onClick?: () => void }) {
  return (
    <div className="flex flex-col items-center px-6 py-6 text-center">
      {art && <div className="mb-4 opacity-90">{art}</div>}
      {title && <p className="t-headline text-ink">{title}</p>}
      <p className={`t-body text-ink-3 ${title ? 'mt-1' : ''}`}>{text}</p>
      {cta && <button type="button" className="btn-brand mt-4 min-h-[44px] px-6" onClick={onClick}>{cta}</button>}
    </div>
  )
}

/** A thin progress bar (key data: brand; over the limit: amber). */
export function Bar({ value, warn = false, className = '' }: { value: number; warn?: boolean; className?: string }) {
  return (
    <div className={`h-2 overflow-hidden rounded-full bg-ink/[0.06] ${className}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, value) * 100)}>
      <div className={`h-full rounded-full transition-[width] duration-300 ${warn ? 'bg-amber-600' : 'bg-brand'}`} style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
    </div>
  )
}

/** A progress ring for the one number that matters on a screen. */
export function Ring({ value, size = 88, stroke = 8, children }: { value: number; size?: number; stroke?: number; children?: ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-ink/[0.07]" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" className="text-brand transition-[stroke-dashoffset] duration-500"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, value)))} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  )
}

/** A small stat tile for a two-column grid: a caption label on top, one big number, a short line under it. */
export function Stat({ label, value, sub, onClick, children, tone = 'plain' }: {
  label: string; value?: ReactNode; sub?: ReactNode; onClick?: () => void; children?: ReactNode; tone?: 'plain' | 'brand' | 'warn'
}) {
  const bg = { plain: 'bg-white ring-1 ring-inset ring-line', brand: 'bg-brand-50', warn: 'bg-amber-50' }[tone]
  const inner = (
    <>
      <span className="block t-caption font-semibold uppercase tracking-eyebrow text-ink-3">{label}</span>
      {children}
      {value != null && <span className="mt-1 block text-[22px] font-semibold leading-tight tnum text-ink">{value}</span>}
      {sub && <span className="mt-0.5 block truncate t-caption text-ink-3">{sub}</span>}
    </>
  )
  const cls = `min-w-0 rounded-[20px] p-4 text-left ${bg}`
  return onClick ? <button type="button" className={`${cls} active:scale-[.98] transition-transform`} onClick={onClick}>{inner}</button> : <div className={cls}>{inner}</div>
}

/** Lazee, the sloth, saying one short line about the screen. The line is plain code from real data, never AI. */
export function Bubble({ who = 'Lazee', children, art }: { who?: string; children: ReactNode; art: ReactNode }) {
  return (
    <div className="flex items-center gap-3 bg-brand-50 px-4 py-3">
      <div className="shrink-0">{art}</div>
      <div className="relative min-w-0 flex-1 rounded-[16px] bg-white px-4 py-2 ring-1 ring-inset ring-line">
        <span className="absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rotate-45 bg-white" aria-hidden />
        <p className="t-caption font-semibold text-brand-700">{who}</p>
        <p className="t-body leading-snug text-ink">{children}</p>
      </div>
    </div>
  )
}

/**
 * Pick one of a few short options (up to ~8), all in view: filled chips that wrap. Used in filter sheets instead of
 * a dropdown, so every choice is one tap and visible at once.
 */
export function Choices<T extends string | number>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[]; label: string }) {
  return (
    <div>
      <p className="label">{label}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map(([v, text]) => (
          <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
            className={`min-h-[40px] rounded-full px-4 t-body font-semibold transition-colors active:scale-[0.97] ${value === v ? 'bg-brand-700 text-white' : 'bg-ink/[0.06] text-ink hover:bg-ink/10'}`}>
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * A dropdown that looks like the app, not the phone: a field that opens a sheet of options with a tick on the chosen
 * one. The sheet is put on <body>, so it opens above another sheet too (a form inside a Modal).
 */
export function Picker<T extends string | number>({ id, value, onChange, options, label, hideLabel = false, className = '' }: {
  id?: string; value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[]; label: string; hideLabel?: boolean; className?: string
}) {
  const [open, setOpen] = useState(false)
  const current = options.find(([v]) => v === value)?.[1] ?? ''
  useBackClose(open, () => setOpen(false))
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setOpen(false) } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [open])
  return (
    <div className={className}>
      {!hideLabel && <label htmlFor={id} className="label">{label}</label>}
      <button id={id} type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={hideLabel ? `${label}: ${current}` : undefined} onClick={() => setOpen(true)}
        className="field flex items-center justify-between gap-2 text-left">
        <span className="min-w-0 truncate">{current}</span>
        <IconChevronUp size={18} className="shrink-0 rotate-180 text-ink-3" />
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[55] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}
            className="sheet-up max-h-[70vh] w-full overflow-y-auto overscroll-contain rounded-t-3xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 liquid text-ink sm:max-w-md sm:rounded-3xl">
            <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-line-2 sm:hidden" aria-hidden />
            <h2 className="px-1 pb-2 t-headline">{label}</h2>
            <ul role="listbox" aria-label={label} className="overflow-hidden rounded-[20px] bg-white shadow-card">
              {options.map(([v, text]) => {
                const on = v === value
                return (
                  <li key={String(v)} className="border-b border-line last:border-0">
                    <button type="button" role="option" aria-selected={on} onClick={() => { onChange(v); setOpen(false) }}
                      className={`flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left t-body active:bg-ink/[0.04] ${on ? 'font-semibold text-brand-700' : 'text-ink'}`}>
                      <span className="min-w-0 truncate">{text}</span>
                      {on && <IconCheck size={20} strokeWidth={2.5} className="shrink-0" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>, document.body)}
    </div>
  )
}

export type HeroAction = { label: string; icon: ReactNode; onClick: () => void; primary?: boolean }

/**
 * The top of a service screen (Padala, Pabakal, iLista): the warm brand hero with round actions, Lazee saying one
 * line, and an illustration. The first card pulls up over its rounded bottom (put content in `-mt-12 relative`);
 * `flat` leaves no room for that, for screens that start with plain controls. Once scrolled past, a compact glass
 * bar with the back button and the same actions takes over.
 */
export function ServiceHero({ title, onBack, scrolled, line, art, trailing, actions, flat = false }: {
  title: string; onBack: () => void; scrolled: boolean; line: ReactNode; art?: ReactNode; trailing?: ReactNode; actions?: HeroAction[]; flat?: boolean
}) {
  return (
    <>
      <div className="sticky top-0 z-30 h-0">
        <div aria-hidden={!scrolled} className={`liquid flex items-center gap-3 px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] transition-opacity duration-200 ${scrolled ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
          <GlassButton label="Back" onClick={onBack}><IconBack size={22} /></GlassButton>
          <p className="min-w-0 flex-1 truncate text-[20px] font-semibold text-ink">{title}</p>
          {actions?.map((a) => a.primary
            ? <PrimaryRound key={a.label} label={a.label} onClick={a.onClick}>{a.icon}</PrimaryRound>
            : <GlassButton key={a.label} label={a.label} onClick={a.onClick}>{a.icon}</GlassButton>)}
        </div>
      </div>
      <header className={`hero-brand relative overflow-hidden rounded-b-[32px] px-4 pt-[max(0.5rem,env(safe-area-inset-top))] text-white ${flat ? 'pb-4' : 'pb-16'}`}>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Back" onClick={onBack} className="mr-1 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/20 text-white transition-transform active:scale-95"><IconBack size={22} /></button>
          <h1 className="min-w-0 flex-1 truncate text-[22px] font-semibold tracking-tightish">{title}</h1>
          {trailing}
          {actions?.map((a) => (
            <button key={a.label} type="button" aria-label={a.label} onClick={a.onClick}
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition-transform active:scale-95 ${a.primary ? 'bg-white text-brand-700 shadow-card' : 'bg-white/20 text-white'}`}>{a.icon}</button>
          ))}
        </div>
        <div className="relative mt-3 flex min-h-[92px] items-end gap-2 pr-[112px]">
          <Sloth size={48} rounded="rounded-full" className="shrink-0 ring-2 ring-white/70" />
          <p className="mb-5 rounded-[16px] rounded-bl-[4px] bg-white px-3.5 py-2 t-body font-semibold leading-snug text-ink">{line}</p>
          {art && <div className="pointer-events-none absolute -bottom-3 right-0" aria-hidden>{art}</div>}
        </div>
      </header>
    </>
  )
}

/**
 * One stop of a route card: a round icon on a dotted line that joins it to the stops above and below, like a trip.
 * `line`: which sides of the icon the dotted line runs to.
 */
export function RouteRow({ icon, label, title, sub, placeholder, onClick, trailing, line = 'none', divider = false }: {
  icon: ReactNode; label?: ReactNode; title: ReactNode; sub?: ReactNode; placeholder?: boolean; onClick?: () => void; trailing?: ReactNode
  line?: 'none' | 'down' | 'up' | 'both'; divider?: boolean
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className="flex min-h-[64px] w-full items-stretch gap-3 px-4 text-left active:bg-ink/[0.03]">
      <span className="relative flex w-9 shrink-0 items-center justify-center" aria-hidden>
        {(line === 'up' || line === 'both') && <span className="absolute left-1/2 top-0 h-1/2 -translate-x-1/2 border-l-2 border-dotted border-line-2" />}
        {(line === 'down' || line === 'both') && <span className="absolute bottom-0 left-1/2 h-1/2 -translate-x-1/2 border-l-2 border-dotted border-line-2" />}
        <span className="relative z-10 grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-700 ring-4 ring-white">{icon}</span>
      </span>
      <span className={`flex min-w-0 flex-1 items-center gap-2 py-3 ${divider ? 'border-t border-line' : ''}`}>
        <span className="min-w-0 flex-1">
          {label && <span className="block t-caption text-ink-3">{label}</span>}
          <span className={`block truncate font-semibold ${placeholder ? 'text-brand-700' : 'text-ink'}`}>{title}</span>
          {sub && <span className="block truncate t-caption text-ink-3">{sub}</span>}
        </span>
        {trailing ?? (onClick && <IconChevronRight size={18} className="shrink-0 text-ink-4" />)}
      </span>
    </Tag>
  )
}

/**
 * The price and the one action, floating at the bottom: a warm strip (how it is paid), what is ordered, the price
 * (the old price struck through when a promo applies), then the button.
 */
export function FareBar({ strip, icon, title, sub, price, was, children }: { strip: ReactNode; icon: ReactNode; title: ReactNode; sub?: ReactNode; price: ReactNode; was?: ReactNode; children: ReactNode }) {
  return (
    <div className="hide-on-kb fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-lg overflow-hidden rounded-[24px] bg-white shadow-[0_-10px_40px_-18px_rgba(60,25,5,0.45)] ring-1 ring-inset ring-line">
        <div className="hero-brand flex min-h-[32px] items-center gap-2 px-4 t-caption font-semibold text-white">{strip}</div>
        <div className="flex items-center gap-3 px-4 pt-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-brand-50 text-brand-700">{icon}</span>
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{title}</span>{sub && <span className="block truncate t-caption text-ink-3">{sub}</span>}</span>
          <span className="shrink-0 text-right tnum"><span className="block text-[22px] font-semibold leading-none">{price}</span>{was && <s className="t-caption text-ink-4">{was}</s>}</span>
        </div>
        <div className="p-3">{children}</div>
      </div>
    </div>
  )
}

/** Pick one size: round letter buttons (S, M, L) with a caption under each, like a parcel size picker. */
export function SizePicker<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: readonly { value: T; letter: string; caption: ReactNode }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-3">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)} className="flex flex-1 flex-col items-center gap-1.5">
            <span className={`grid h-14 w-14 place-items-center rounded-full text-[18px] font-semibold transition-colors ${on ? 'hero-brand text-white' : 'bg-ink/[0.06] text-ink'}`}>{o.letter}</span>
            <span className={`t-caption tnum ${on ? 'font-semibold text-brand-700' : 'text-ink-3'}`}>{o.caption}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Tappable picks with an icon (item type, quick fills). Outline chips; the chosen one fills with the brand. */
export function IconChips<T extends string>({ value, onChange, options, label }: { value: T | null; onChange: (v: T) => void; options: readonly { value: T; icon: ReactNode; text: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
            className={`flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 t-body font-semibold transition-colors ${on ? 'bg-brand-700 text-white' : 'bg-white text-ink ring-1 ring-inset ring-line-2'}`}>
            <span className={on ? 'text-white' : 'text-brand-700'}>{o.icon}</span>{o.text}
          </button>
        )
      })}
    </div>
  )
}
