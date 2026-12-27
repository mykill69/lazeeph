import { useEffect, useRef, useState, type PointerEvent as RPE } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useConfig } from '../lib/config'

export type Ad = { id: number; advertiser: string; headline: string; body: string | null; cta_label: string | null; link_url: string | null; image_url: string | null; bg_color: string }

const SEEN_KEY = 'trisakay.ads.seen'
const seen = (): Set<number> => { try { return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) || '[]')) } catch { return new Set() } }
const track = (id: number, type: 'impression' | 'click') => api(`/ads/${id}/event`, { body: { type } }).catch(() => {})

/** Readable text colour for an ad background. */
const onColor = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return l > 0.62 ? '#2B170C' : '#FFFFFF'
}

/**
 * Sponsored cards (a swipeable row that advances on its own). Always labelled "Sponsored".
 * An impression is counted once per ad per app session, and only when at least half the card was on screen.
 */
export function AdCarousel({ placement, className = '' }: { placement: 'home' | 'food'; className?: string }) {
  const { city } = useConfig()
  const nav = useNavigate()
  const [ads, setAds] = useState<Ad[]>([])
  const [idx, setIdx] = useState(0)
  const row = useRef<HTMLDivElement>(null)
  const paused = useRef(false)

  useEffect(() => {
    if (!city.ads_enabled) return
    api<{ ads: Ad[] }>(`/ads?city=${city.slug}&placement=${placement}`).then((r) => setAds(r.ads)).catch(() => {})
  }, [city.slug, city.ads_enabled, placement])

  // Count impressions for cards that are actually seen.
  useEffect(() => {
    const el = row.current
    if (!el || !ads.length) return
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return
        const id = Number((e.target as HTMLElement).dataset.ad)
        const s = seen()
        if (s.has(id)) return
        s.add(id); sessionStorage.setItem(SEEN_KEY, JSON.stringify([...s]))
        track(id, 'impression')
      })
      // Keep the dots in step with manual swipes.
      const vis = entries.filter((e) => e.intersectionRatio > 0.6).map((e) => Number((e.target as HTMLElement).dataset.i))
      if (vis.length) setIdx(vis[0])
    }, { root: el, threshold: [0.5, 0.65] })
    el.querySelectorAll('[data-ad]').forEach((c) => io.observe(c))
    return () => io.disconnect()
  }, [ads])

  const go = (i: number) => {
    const el = row.current
    const first = el?.children[0] as HTMLElement | undefined
    const card = el?.children[i] as HTMLElement | undefined
    if (el && first && card) el.scrollTo({ left: card.offsetLeft - first.offsetLeft, behavior: 'smooth' })
  }

  // Advance every 5 s (looping back to the first) unless the user is touching or dragging it.
  useEffect(() => {
    if (ads.length < 2) return
    const t = setInterval(() => { if (!paused.current && !document.hidden) go((idx + 1) % ads.length) }, 5000)
    return () => clearInterval(t)
  }, [ads.length, idx])

  // Hands on: pause. Hands off (including a touch swipe, which ends in pointercancel): resume after 4 s.
  // A mouse can drag the row too; a drag does not count as a click on the ad.
  const resumeT = useRef<number | undefined>(undefined)
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null)
  const hold = () => { paused.current = true; clearTimeout(resumeT.current) }
  const release = () => { clearTimeout(resumeT.current); resumeT.current = window.setTimeout(() => { paused.current = false }, 4000) }
  const onDown = (e: RPE) => {
    hold()
    if (e.pointerType === 'mouse' && row.current) drag.current = { x: e.clientX, left: row.current.scrollLeft, moved: false }
  }
  const onMove = (e: RPE) => {
    const d = drag.current, el = row.current
    if (!d || !el) return
    const dx = e.clientX - d.x
    if (Math.abs(dx) > 5) { d.moved = true; el.style.scrollSnapType = 'none' }
    if (d.moved) el.scrollLeft = d.left - dx
  }
  const onUp = () => {
    const d = drag.current, el = row.current
    drag.current = null
    if (d?.moved && el) {
      // Settle on the nearest card, then restore snapping.
      const first = (el.children[0] as HTMLElement).offsetLeft
      let best = 0
      Array.from(el.children).forEach((c, i) => { if (Math.abs((c as HTMLElement).offsetLeft - first - el.scrollLeft) < Math.abs((el.children[best] as HTMLElement).offsetLeft - first - el.scrollLeft)) best = i })
      el.style.scrollSnapType = ''
      go(best)
      setTimeout(() => { if (el) el.dataset.dragged = '' }, 0)
      el.dataset.dragged = '1'
    }
    release()
  }

  if (!ads.length) return null
  const open = (a: Ad) => {
    track(a.id, 'click')
    if (!a.link_url) return
    if (a.link_url.startsWith('/')) nav(a.link_url)
    else window.open(a.link_url, '_blank', 'noopener,noreferrer')
  }
  return (
    <section className={className} aria-label="Sponsored">
      <div ref={row} className="-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-5 px-5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => drag.current && onUp()}
        onWheel={() => { hold(); release() }} onFocus={hold} onBlur={release}>
        {ads.map((a, i) => (
          <button key={a.id} data-ad={a.id} data-i={i} onClick={() => { if (!row.current?.dataset.dragged) open(a) }} draggable={false}
            className={`shrink-0 snap-start text-left transition-transform active:scale-[0.99] ${ads.length > 1 ? 'w-[90%]' : 'w-full'} max-w-[460px]`}>
            <AdVisual ad={a} />
            <span className="mt-2 block line-clamp-1 text-[15px] font-semibold text-ink">{a.image_url ? a.headline : a.body ?? a.headline}</span>
            <span className="block text-[12px] text-ink-3">Sponsored by {a.advertiser}</span>
          </button>
        ))}
      </div>
      {ads.length > 1 && (
        <div className="mt-2 flex justify-center" role="tablist" aria-label="Sponsored cards">
          {ads.map((a, i) => (
            <button key={a.id} role="tab" aria-selected={i === idx} aria-label={`Show ad ${i + 1} of ${ads.length}`} onClick={() => { hold(); go(i); release() }} className="grid h-6 place-items-center px-1">
              <span className={`block h-1.5 rounded-full transition-all ${i === idx ? 'w-4 bg-brand' : 'w-1.5 bg-line-2'}`} />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

/**
 * The banner itself: the advertiser's photo with their button as a small tag, or (no photo yet) their colour
 * with the headline set large. The caption under it is drawn by the carousel.
 */
function AdVisual({ ad }: { ad: Omit<Ad, 'id'> }) {
  const bg = ad.bg_color || '#2B170C'
  const fg = onColor(bg)
  return (
    <span className="relative block aspect-[16/7] w-full overflow-hidden rounded-xl" style={{ background: bg, color: fg }}>
      {ad.image_url
        ? <img src={ad.image_url} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
        : <span className="absolute inset-0 flex flex-col justify-center px-5">
          <span className="line-clamp-2 max-w-[90%] text-[22px] font-bold leading-tight">{ad.headline || 'Headline'}</span>
          <span className="mt-1 text-[13px] font-medium opacity-75">{ad.advertiser || 'Advertiser'}</span>
        </span>}
      {ad.cta_label && <span className="absolute left-3 top-3 rounded-md bg-ink px-2 py-1 text-[12px] font-semibold text-white">{ad.cta_label}</span>}
    </span>
  )
}

/** Static preview for the admin ad editor (same look as the live card). */
export function AdPreview({ ad }: { ad: Omit<Ad, 'id'> }) {
  return (
    <div className="w-full max-w-[460px] rounded-2xl bg-white p-3 text-left">
      <AdVisual ad={ad} />
      <span className="mt-2 block line-clamp-1 text-[15px] font-semibold text-ink">{ad.image_url ? ad.headline || 'Headline' : ad.body || ad.headline || 'Headline'}</span>
      <span className="block text-[12px] text-ink-3">Sponsored by {ad.advertiser || 'Advertiser'}</span>
    </div>
  )
}
