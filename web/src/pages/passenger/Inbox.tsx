import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { IconCheck, IconChevronRight, IconCopy, IconShield, IconTag, LogoMark } from '../../components/icons'
import { Sloth } from '../../components/Brand'
import { ArtDeals, ArtFood, ArtTricycle, StoreArt } from '../../components/illustrations'
import { ListSkeleton } from '../../components/Skeleton'
import { api } from '../../lib/api'
import { ago } from '../../lib/format'
import { BottomNav } from './Home'

type Kind = 'ride' | 'order' | 'deal' | 'safety' | 'system' | 'news'
type Message = { id: string | number; kind: Kind; title: string; body: string | null; link: string | null; at: string; unread: boolean }
export type Deal = {
  id: number; code: string | null; title: string; summary: string; owner: string | null; link: string; store_type?: string | null
  starts_at: string | null; ends_at: string | null; at: string; unread: boolean; new_customers_only: boolean
  auto_apply?: boolean; first_order_only?: boolean
}
type InboxData = { updates: Message[]; news: Message[]; deals: { live: Deal[]; upcoming: Deal[] }; unread: number }

const TABS = [['all', 'All'], ['updates', 'Updates'], ['deals', 'Deals'], ['news', 'News']] as const
type Tab = (typeof TABS)[number][0]

const day = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })

/** Messages from LazeePH: your ride and order updates, deals from stores near you, and news from the city. */
export default function Inbox() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab: Tab = (TABS.find(([t]) => t === params.get('tab'))?.[0]) ?? 'all'
  const [data, setData] = useState<InboxData | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    api<InboxData>('/passenger/inbox', { scope: 'passenger' }).then((d) => {
      setData(d)
      // Opening the Inbox counts as reading it; the dots stay for this visit so you can see what was new.
      if (d.unread > 0) api('/passenger/inbox/read', { method: 'POST', scope: 'passenger' }).catch(() => {})
    }).catch((e) => setErr(e.message))
  }, [])

  const all = useMemo(() => {
    if (!data) return []
    const deals: Message[] = data.deals.live.map((d) => ({ id: `d${d.id}`, kind: 'deal', title: `${d.summary.split(' · ')[0]} at ${d.owner ?? 'a store'}`, body: d.auto_apply ? `Applied for you at checkout. ${d.title}.` : d.code ? `Use code ${d.code}. ${d.title}.` : d.title, link: d.link, at: d.at, unread: d.unread }))
    return [...data.updates, ...data.news.map((n) => ({ ...n, id: `a${n.id}`, kind: (n.kind === 'deal' ? 'deal' : n.kind === 'safety' ? 'safety' : 'news') as Kind })), ...deals]
      .sort((a, b) => b.at.localeCompare(a.at))
  }, [data])

  const counts = data ? { updates: data.updates.filter((m) => m.unread).length, news: data.news.filter((m) => m.unread).length, deals: [...data.deals.live, ...data.deals.upcoming].filter((d) => d.unread).length } : null

  return (
    <div className="screen-in flex h-full flex-col bg-paper">
      <header className="bg-white px-5 pt-[max(1.1rem,env(safe-area-inset-top))]">
        <h1 className="t-title">Inbox</h1>
        <div className="-mx-5 mt-2 flex border-b border-line" role="tablist">
          {TABS.map(([t, label]) => {
            const n = t === 'all' || !counts ? 0 : counts[t]
            return (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setParams(t === 'all' ? {} : { tab: t }, { replace: true })}
                className={`relative flex flex-1 items-center justify-center gap-1 py-2.5 text-sm font-semibold transition-colors ${tab === t ? 'text-brand-700' : 'text-ink-3 hover:text-ink'}`}>
                {label}{n > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold leading-4 text-cocoa">{n}</span>}
                {tab === t && <span className="absolute inset-x-4 bottom-0 h-[3px] rounded-t bg-brand" aria-hidden />}
              </button>
            )
          })}
        </div>
      </header>

      <main key={tab} className="min-h-0 flex-1 overflow-y-auto pb-6">{/* a new tab starts at the top */}
        {err ? <p className="m-4 rounded-2xl bg-white p-4 text-sm text-sos">{err}</p>
          : !data ? <ListSkeleton />
          : tab === 'deals' ? <Deals data={data} onOpen={(l) => nav(l)} />
          : (() => {
            const list = tab === 'updates' ? data.updates : tab === 'news' ? data.news.map((n) => ({ ...n, kind: (n.kind === 'deal' ? 'deal' : n.kind === 'safety' ? 'safety' : 'news') as Kind })) : all
            if (!list.length) return <Empty tab={tab} />
            return (
              <ul className="mt-2 divide-y divide-line bg-white">
                {list.map((m) => <Row key={m.id} m={m} onOpen={() => m.link && nav(m.link)} />)}
              </ul>
            )
          })()}
      </main>
      <BottomNav inbox={0} />
    </div>
  )
}

function Row({ m, onOpen }: { m: Message; onOpen: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <li>
      <button onClick={() => (m.link ? onOpen() : setOpen(!open))} className="flex w-full items-start gap-4 px-5 py-4 text-left active:bg-paper">
        <KindArt kind={m.kind} />
        <span className="min-w-0 flex-1">
          <span className="flex items-start gap-2">
            <span className={`min-w-0 flex-1 t-body leading-snug ${m.unread ? 'font-bold' : 'font-semibold'}`}>{m.title}</span>
            <span className="shrink-0 pt-0.5 t-caption text-ink-4">{ago(m.at)}</span>
          </span>
          {m.body && <span className={`mt-0.5 block text-sm text-ink-3 ${open ? '' : 'line-clamp-2'}`}>{m.body}</span>}
          {m.link && <span className="mt-1 inline-flex items-center gap-0.5 t-caption font-semibold text-brand">Open <IconChevronRight size={14} /></span>}
        </span>
        {m.unread && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-accent" aria-label="New" />}
      </button>
    </li>
  )
}

function KindArt({ kind }: { kind: Kind }) {
  const circle = 'grid h-11 w-11 shrink-0 place-items-center rounded-full'
  if (kind === 'ride') return <span className={`${circle} bg-brand-50`}><ArtTricycle size={30} /></span>
  if (kind === 'order') return <span className={`${circle} bg-accent-50`}><ArtFood size={30} /></span>
  if (kind === 'deal') return <span className={`${circle} bg-accent-50`}><ArtDeals size={28} /></span>
  if (kind === 'safety') return <span className={`${circle} bg-red-50 text-sos`}><IconShield size={22} /></span>
  return <Sloth size={44} rounded="rounded-full" />
}

function Deals({ data, onOpen }: { data: InboxData; onOpen: (link: string) => void }) {
  const nav = useNavigate()
  const { live, upcoming } = data.deals
  return (
    <div>
      <button onClick={() => nav('/ride/account?deals=1')} className="mt-2 flex w-full items-center gap-3 bg-white px-5 py-4 text-left">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent-50"><IconTag size={20} className="text-accent-700" /></span>
        <span className="min-w-0 flex-1"><span className="block font-semibold">My vouchers and referral code</span><span className="block text-sm text-ink-3">Vouchers you earned, and your code to share</span></span>
        <IconChevronRight size={18} className="text-ink-4" />
      </button>
      <DealList title="Live now" deals={live} onOpen={onOpen} empty="No codes running right now. Check back soon." />
      {upcoming.length > 0 && <DealList title="Coming soon" deals={upcoming} onOpen={onOpen} upcoming />}
    </div>
  )
}

function DealList({ title, deals, onOpen, upcoming = false, empty }: { title: string; deals: Deal[]; onOpen: (l: string) => void; upcoming?: boolean; empty?: string }) {
  return (
    <section className="mt-2 bg-white px-5 py-4">
      <h2 className="t-headline mb-3">{title}</h2>
      {!deals.length ? <p className="text-sm text-ink-3">{empty}</p> : (
        <ul className="space-y-3">
          {deals.map((d) => <DealCard key={d.id} d={d} upcoming={upcoming} onOpen={() => onOpen(d.link)} />)}
        </ul>
      )}
    </section>
  )
}

function DealCard({ d, upcoming, onOpen }: { d: Deal; upcoming: boolean; onOpen: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    try { await navigator.clipboard.writeText(d.code ?? ''); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* clipboard blocked */ }
  }
  const [off, ...rest] = d.summary.split(' · ')
  return (
    <li className="overflow-hidden rounded-2xl border border-line">
      <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === 'Enter' && onOpen()} className="flex cursor-pointer gap-4 p-4 active:bg-paper">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-accent-50"><StoreArt type={d.store_type ?? undefined} size={36} /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="t-headline font-bold text-accent-700">{off}</span>
            {d.unread && <span className="rounded bg-accent px-1.5 text-[10px] font-bold uppercase leading-4 text-cocoa">New</span>}
          </span>
          <span className="block truncate font-semibold">{d.owner ?? 'LazeePH'}</span>
          <span className="block t-caption text-ink-3">{[d.title, ...rest, d.new_customers_only && !d.first_order_only ? 'first order only' : null].filter(Boolean).join(' · ')}</span>
        </span>
      </div>
      <div className="flex items-center gap-3 border-t border-dashed border-line bg-paper/60 px-4 py-2.5">
        <span className="min-w-0 flex-1 t-caption font-medium text-ink-3">
          {upcoming && d.starts_at ? <>Starts <b className="text-ink">{day(d.starts_at)}</b></> : d.ends_at ? <>Until {day(d.ends_at)}</> : 'No end date'}
        </span>
        {d.auto_apply ? <span className="t-caption font-semibold text-accent-700">Applied for you</span> : d.code && (upcoming
          ? <span className="rounded-lg border border-dashed border-line-2 px-2.5 py-1 font-mono text-sm font-bold tracking-wider text-ink-3">{d.code}</span>
          : <button onClick={copy} className="flex items-center gap-1.5 rounded-lg border border-dashed border-accent bg-white px-2.5 py-1 font-mono text-sm font-bold tracking-wider text-accent-700" aria-label={`Copy code ${d.code}`}>
              {d.code}{copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
            </button>)}
      </div>
    </li>
  )
}

function Empty({ tab }: { tab: Tab }) {
  const text = tab === 'updates' ? 'Updates about your rides and orders will show up here.' : tab === 'news' ? 'No news right now.' : 'Nothing here yet. Ride and order updates, deals and LazeePH news will show up here.'
  return (
    <div className="grid place-items-center px-8 py-16 text-center">
      <span className="grid h-16 w-16 place-items-center rounded-full bg-brand-50 text-brand"><LogoMark size={36} /></span>
      <p className="mt-4 text-ink-3">{text}</p>
    </div>
  )
}
