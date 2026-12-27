// One look for the "Message · Call · Navigate" row in every app: a round icon with its label underneath.
// Light in the passenger app, dark in the partner app (drivers, riders); same shape, size and blue accent.
import type { ReactNode } from 'react'
import { IconChat, IconPhone, IconRoute } from './icons'

type Tone = 'light' | 'dark'
type Item = { key: string; icon: ReactNode; label: string; onClick?: () => void; href?: string; external?: boolean; badge?: number; disabled?: boolean; active?: boolean }

export function ActionButtons({ items, tone = 'light' }: { items: (Item | false | null | undefined)[]; tone?: Tone }) {
  const list = items.filter(Boolean) as Item[]
  const dark = tone === 'dark'
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}>
      {list.map((it) => {
        const circle = `relative grid h-12 w-12 place-items-center rounded-full transition-colors ${it.active
          ? 'bg-brand text-white'
          : dark ? 'bg-night-3 text-brand-300 group-hover:bg-night-line' : 'bg-brand-50 text-brand-700 group-hover:bg-brand-100'}`
        const body = (
          <>
            <span className={circle}>
              {it.icon}
              {!!it.badge && <span className={`absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold text-white tnum ring-2 ${dark ? 'ring-night-1' : 'ring-white'} bg-sos`} aria-label={`${it.badge} unread`}>{it.badge}</span>}
            </span>
            <span className={`text-[13px] font-semibold ${dark ? 'text-night-text' : 'text-ink-2'}`}>{it.label}</span>
          </>
        )
        const cls = `group flex flex-col items-center gap-1.5 rounded-2xl py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${it.disabled ? 'pointer-events-none opacity-40' : ''}`
        return it.href && !it.disabled
          ? <a key={it.key} href={it.href} className={cls} target={it.external ? '_blank' : undefined} rel={it.external ? 'noreferrer' : undefined}>{body}</a>
          : <button key={it.key} type="button" className={cls} onClick={it.onClick} disabled={it.disabled} aria-expanded={it.active}>{body}</button>
      })}
    </div>
  )
}

/** The three common actions, so every screen words and draws them the same way. */
export const tripAction = {
  message: (onClick: () => void, badge = 0, open = false): Item => ({ key: 'msg', icon: <IconChat size={22} />, label: open ? 'Hide chat' : 'Message', onClick, badge, active: open }),
  call: (phone: string | null | undefined, label = 'Call'): Item => ({ key: 'call', icon: <IconPhone size={21} />, label, href: phone ? `tel:${phone}` : undefined, disabled: !phone }),
  navigate: (lat: number, lng: number): Item => ({ key: 'nav', icon: <IconRoute size={22} />, label: 'Navigate', href: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, external: true }),
}
