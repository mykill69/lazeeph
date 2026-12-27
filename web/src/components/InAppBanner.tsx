// The phone app while it is open: a new notification shows here, inside the app, instead of as an Android
// banner on top of it (banners.ts sends it here when the app is on screen). One notice, never two.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

type Notice = { id: number; title: string; body: string | null; url?: string }

export default function InAppBanner() {
  const navigate = useNavigate()
  const [n, setN] = useState<Notice | null>(null)
  useEffect(() => {
    const on = (e: Event) => setN((e as CustomEvent<Notice>).detail)
    window.addEventListener('klik:inapp', on)
    return () => window.removeEventListener('klik:inapp', on)
  }, [])
  useEffect(() => {
    if (!n) return
    const t = setTimeout(() => setN(null), 5000)
    return () => clearTimeout(t)
  }, [n])
  if (!n) return null
  const open = () => {
    const url = String(n.url ?? '').replace(/^\/klik(?=\/|$)/, '')
    setN(null)
    if (url) navigate(url)
  }
  return (
    <div role="status" className="sheet-up fixed left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] w-[min(94vw,440px)] -translate-x-1/2">
      <button onClick={open} className="flex w-full items-start gap-3 rounded-2xl bg-ink px-4 py-3 text-left text-sm text-white shadow-float">
        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-400" aria-hidden />
        <span className="min-w-0 flex-1"><b className="block truncate font-semibold">{n.title}</b>{n.body && <span className="line-clamp-2 text-white/75">{n.body}</span>}</span>
        <span className="shrink-0 self-center text-xs font-semibold text-brand-300">{n.url ? 'Open' : ''}</span>
      </button>
    </div>
  )
}
