import { useState } from 'react'
import { useConfig } from '../../lib/config'
import { act, apost, can, change, ErrorNote, PageHead, Pill, useLoad, useStaff, toast } from './aui'
import DataTable, { type Col } from './DataTable'

type Announcement = {
  id: number; kind: 'news' | 'safety' | 'deal' | 'system'; title: string; body: string; link: string | null; at: string
  city: string | null; city_id: number | null; author: string | null; starts_at: string | null; ends_at: string | null; live: boolean
}
const KIND: Record<Announcement['kind'], [string, string]> = { news: ['News', 'sky'], safety: ['Safety', 'red'], deal: ['Deal', 'amber'], system: ['From LazeePH', 'violet'] }
const LINKS: [string, string][] = [['', 'No link'], ['/ride/book', 'Book a ride'], ['/ride/food', 'Kaon (food)'], ['/ride/food/pabakal', 'Pabakal'], ['/ride/food/padala', 'Padala'], ['/ride/inbox?tab=deals', 'Deals'], ['/ride/account', 'Account']]
const upcoming = (a: Announcement) => !!a.starts_at && new Date(a.starts_at) > new Date()
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—')

/**
 * News, safety notices and deals that appear in every passenger's Inbox (under News) in this city.
 * City admins and business admins post to their own city; a super admin can post to every city.
 */
export default function Announcements() {
  const staff = useStaff()
  const { city } = useConfig()
  const { data, error, reload, setData } = useLoad<{ announcements: Announcement[] }>('/admin/announcements')
  const [form, setForm] = useState({ kind: 'news', title: '', body: '', link_url: '', starts_at: '', ends_at: '', everywhere: false })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm({ ...form, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value })
  const superAdmin = can(staff, 'platform.view')

  const post = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      await apost('/admin/announcements', {
        kind: form.kind, title: form.title, body: form.body, link_url: form.link_url || null,
        starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : null, ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
        ...(superAdmin ? { city_id: form.everywhere ? null : city.id } : {}),
      })
      setForm({ kind: 'news', title: '', body: '', link_url: '', starts_at: '', ends_at: '', everywhere: false }); toast.ok('Posted to the inbox'); reload()
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const end = async (a: Announcement) => {
    if (!confirm(`Take down “${a.title}” now?`)) return
    void act(() => apost(`/admin/announcements/${a.id}/end`), { done: `“${a.title}” taken down`, after: reload,
      apply: () => change(setData, (d) => ({ ...d, announcements: d.announcements.filter((x) => x.id !== a.id) })) })
  }

  const cols: Col<Announcement>[] = [
    { key: 'message', label: 'Message', className: 'max-w-[360px]', sort: (a) => a.title, text: (a) => `${a.title} ${a.body} ${a.link ?? ''}`,
      render: (a) => <><p className="font-semibold text-white">{a.title}</p><p className="line-clamp-2 text-xs text-console-mute">{a.body}</p>{a.link && <p className="font-mono text-[11px] text-console-mute">{a.link}</p>}</> },
    { key: 'type', label: 'Type', sort: (a) => KIND[a.kind][0], render: (a) => <Pill tone={KIND[a.kind][1]}>{KIND[a.kind][0]}</Pill> },
    { key: 'shown', label: 'Shown', className: 'text-xs', sort: (a) => a.starts_at ?? a.at, text: (a) => a.city ?? 'Every city',
      render: (a) => <>{when(a.starts_at ?? a.at)} → {a.ends_at ? when(a.ends_at) : 'no end'}<p className="text-console-mute">{a.city ?? 'Every city'}</p></> },
    { key: 'author', label: 'Posted by', className: 'text-xs', sort: (a) => a.author ?? 'System', render: (a) => a.author ?? 'System' },
    { key: 'status', label: 'Status', sort: (a) => (a.live ? 'Showing' : upcoming(a) ? 'Scheduled' : 'Ended'),
      render: (a) => <Pill tone={a.live ? 'green' : 'slate'}>{a.live ? 'Showing' : upcoming(a) ? 'Scheduled' : 'Ended'}</Pill> },
    { key: 'act', label: '', align: 'right', render: (a) => (a.live || upcoming(a)) && <button className="c-btn-ghost" onClick={() => end(a)}>Take down</button> },
  ]

  return (
    <>
      <PageHead title="Inbox news" subtitle={`Shown in the Inbox of every passenger in ${superAdmin && form.everywhere ? 'every city' : city.name}`} />
      <ErrorNote error={error ?? err} />
      <form onSubmit={post} className="c-panel mb-5 grid gap-3 p-4 md:grid-cols-2">
        <label className="block"><span className="mb-1 block text-xs text-console-mute">Type</span>
          <select className="c-field w-full" value={form.kind} onChange={set('kind')}>
            <option value="news">News</option><option value="safety">Safety notice</option><option value="deal">Deal</option><option value="system">From LazeePH</option>
          </select></label>
        <label className="block"><span className="mb-1 block text-xs text-console-mute">Opens (button in the message)</span>
          <select className="c-field w-full" value={form.link_url} onChange={set('link_url')}>{LINKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="block md:col-span-2"><span className="mb-1 block text-xs text-console-mute">Title</span>
          <input className="c-field w-full" value={form.title} onChange={set('title')} required minLength={3} maxLength={120} placeholder="e.g. Road closed on Rizal Street this Sunday" /></label>
        <label className="block md:col-span-2"><span className="mb-1 block text-xs text-console-mute">Message ({form.body.length}/1000)</span>
          <textarea className="c-field min-h-[90px] w-full" value={form.body} onChange={set('body')} required minLength={3} maxLength={1000} /></label>
        <label className="block"><span className="mb-1 block text-xs text-console-mute">Show from (empty: now)</span>
          <input type="datetime-local" className="c-field w-full" value={form.starts_at} onChange={set('starts_at')} /></label>
        <label className="block"><span className="mb-1 block text-xs text-console-mute">Show until (empty: no end)</span>
          <input type="datetime-local" className="c-field w-full" value={form.ends_at} onChange={set('ends_at')} /></label>
        <div className="flex items-center justify-between gap-3 md:col-span-2">
          {superAdmin ? <label className="flex items-center gap-2 text-sm text-console-mute"><input type="checkbox" checked={form.everywhere} onChange={set('everywhere')} /> Send to every city</label> : <span />}
          <button className="c-btn-primary" disabled={busy}>{busy ? 'Posting…' : 'Post to Inbox'}</button>
        </div>
      </form>

      <DataTable<Announcement> title="Posted" rows={data?.announcements ?? null} rowKey={(a) => a.id} columns={cols} searchPlaceholder="Search title, message, city" />
    </>
  )
}
