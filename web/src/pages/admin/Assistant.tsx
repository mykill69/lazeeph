import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { Sloth } from '../../components/Brand'
import * as I from '../../components/icons'
import { apost, useLoad } from './aui'

/*
 * Lazee, the business assistant (super admin). A chat over the dashboard numbers:
 *  - bills and greetings are answered here, straight from the records: instant, and never AI;
 *  - reviews and questions go to the local AI (BusinessAdvisor), whose every point the server has checked against the numbers.
 * The chat lives in this tab (sessionStorage), shared by the corner bubble and the advisor page, and a pending answer
 * keeps going when the bubble is closed.
 */

export type Bill = { id: number; number: string; payer: string; name: string; amount: number; due_on: string; days: number }
export type AdOwed = { id: number; advertiser: string; headline: string; amount: number; starts_on: string | null; ends_on: string | null; state: 'running' | 'ended' | 'starts_soon' }
type Group<T> = { count: number; amount: number; items: T[] }
export type Info = {
  ai: { ready: boolean; model: string; reason: string | null }
  bills: { soon_days: number; bills_overdue: Group<Bill>; bills_due_soon: Group<Bill>; ads_owed: Group<AdOwed>; ads_starting_unpaid: Group<AdOwed> }
}
type Point = { text: string; facts: { key: string; label: string; value: string | number | boolean }[] }
type Review = { sections: Record<string, Point[]>; answer: Point[] | null; removed: number; off_topic: boolean; facts: number; range?: string }
type Msg =
  | { id: number; who: 'me'; text: string }
  | { id: number; who: 'lazee'; kind: 'text'; text: string }
  | { id: number; who: 'lazee'; kind: 'error'; text: string }
  | { id: number; who: 'lazee'; kind: 'bills' }
  | { id: number; who: 'lazee'; kind: 'review'; review: Review }
  | { id: number; who: 'lazee'; kind: 'answer'; review: Review }
type NoId<T> = T extends unknown ? Omit<T, 'id'> : never

const KEY = 'lazee.assistant'
const SECTIONS: [string, string, string][] = [
  ['going_well', 'Going well', 'text-emerald-300'], ['weak', 'Needs work', 'text-amber-300'],
  ['do_next', 'What to do next', 'text-sky-300'], ['watch', 'Keep an eye on', 'text-console-mute'],
]
const RANGES = [['7', '7 days'], ['30', '30 days'], ['90', '90 days']] as const
export const money = (n: number) => `₱${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const iso = (d: Date) => d.toLocaleDateString('en-CA')
const shown = (v: Point['facts'][number]['value']) => typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'number' ? v.toLocaleString() : v

/* ---------- The chat, kept outside React so it outlives the bubble ---------- */
type State = { msgs: Msg[]; busy: null | { what: string; since: number }; range: string }
let state: State = (() => {
  try { const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); if (s?.msgs) return { msgs: s.msgs, busy: null, range: s.range ?? '30' } } catch { /* fresh */ }
  return { msgs: [], busy: null, range: '30' }
})()
const subs = new Set<() => void>()
const set = (p: Partial<State>) => {
  state = { ...state, ...p }
  try { sessionStorage.setItem(KEY, JSON.stringify({ msgs: state.msgs.slice(-40), range: state.range })) } catch { /* full */ }
  subs.forEach((f) => f())
}
let nid = Date.now()
let gen = 0   // bumped when the chat is cleared or the admin signs out, so a late answer can't land in a fresh chat
const say = (m: NoId<Msg>) => set({ msgs: [...state.msgs, { ...m, id: ++nid } as Msg] })
export function resetChat() { gen++; set({ msgs: [], busy: null }) }
window.addEventListener('lazee:signed-out', resetChat)

const GREETING = /^\s*(hi|hello|hey|yo|good\s+(morning|afternoon|evening|day)|kumusta|musta|maayong\s+\w+)\b[\s!.?]*$/i
const THANKS = /^\s*(thanks|thank\s*you|ty|salamat|nice|great|ok(ay)?|cool)\b[\s!.?]*$/i
const BILLS = /\b(bills?|unpaid|overdue|owe[sd]?|owing|collect|chase|not (yet )?paid|due|payments?)\b/i
const REVIEW = /^\s*(review|how\s+(are|is)\s+(we|the business|lazee\w*)\s+doing|how('s| is) business|summar(y|i[sz]e)|overview|report)\b/i

function dates() { const to = new Date(); const from = new Date(); from.setDate(to.getDate() - Number(state.range) + 1); return { from: iso(from), to: iso(to) } }

async function ask(text: string, ready: boolean) {
  const t = text.trim()
  if (!t || state.busy) return
  say({ who: 'me', text: t })
  if (GREETING.test(t)) return say({ who: 'lazee', kind: 'text', text: 'Hi! Ask me how the business is doing, what to do next, or which bills are unpaid.' })
  if (THANKS.test(t)) return say({ who: 'lazee', kind: 'text', text: "You're welcome. I'm here when you need the numbers." })
  if (BILLS.test(t) && !/\bwhy\b/i.test(t)) return say({ who: 'lazee', kind: 'bills' })
  if (!ready) return say({ who: 'lazee', kind: 'error', text: "My AI part isn't running right now, so I can only show bills from the records. Start Ollama on this computer, then ask again." })
  const review = REVIEW.test(t)
  if (!review && t.length < 2) return
  const earlier = state.msgs.filter((m): m is Extract<Msg, { who: 'me' }> => m.who === 'me').map((m) => m.text).slice(-4, -1)
  set({ busy: { what: review ? 'Reading the dashboard' : 'Thinking about your question', since: Date.now() } })
  const mine = gen
  try {
    const r = await apost<Review>('/admin/advisor/analyse', review ? { ...dates() } : { ...dates(), question: t, earlier })
    if (mine === gen) say(review ? { who: 'lazee', kind: 'review', review: r } : { who: 'lazee', kind: 'answer', review: r })
  } catch (e: any) {
    if (mine === gen) say({ who: 'lazee', kind: 'error', text: e?.message ?? 'Something went wrong. Try again.' })
  } finally { if (mine === gen) set({ busy: null }) }
}

export function openAssistant() { window.dispatchEvent(new Event('lazee:assistant')) }

/* ---------- The chat window ---------- */
export default function Assistant({ onClose, className = '', info }: { onClose?: () => void; className?: string; info?: Info }) {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => state)
  const own = useLoad<Info>(info ? null : '/admin/advisor')
  const data = info ?? own.data
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [s.msgs.length, s.busy])
  useEffect(() => { if (!s.busy) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [s.busy])
  useEffect(() => { input.current?.focus() }, [])

  const ready = !!data?.ai.ready
  const send = (t: string) => { void ask(t, ready); setText('') }
  const b = data?.bills
  const owed = b ? b.bills_overdue.count + b.ads_owed.count : 0
  const chips = ['How are we doing?', 'What should we do next?', 'Which bills are unpaid?', 'Why are orders down?']

  return (
    <section className={`flex h-full w-full flex-col overflow-hidden rounded-2xl border border-console-line bg-console-bg shadow-[0_24px_60px_-12px_rgba(0,0,0,0.65)] ${className}`} aria-label="Lazee, the business assistant">
      <header className="flex items-center gap-3 border-b border-console-line bg-gradient-to-r from-brand-500/15 to-transparent px-4 py-3">
        <span className="relative"><Sloth size={40} rounded="rounded-full" className="ring-2 ring-brand-500/60" />
          <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-console-bg ${ready ? 'bg-emerald-400' : data ? 'bg-amber-400' : 'bg-console-mute'}`} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-white">Lazee</p>
          <p className="truncate text-xs text-console-mute">{!data ? 'Waking up…' : ready ? `${data.ai.model} · on this computer` : 'Bills only: AI not running'}</p>
        </div>
        <select className="c-field min-h-[32px] w-auto py-0 text-xs" value={s.range} onChange={(e) => set({ range: e.target.value })} aria-label="Period the numbers cover">
          {RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {s.msgs.length > 0 && <button className="rounded-lg p-1.5 text-console-mute hover:bg-console-panel hover:text-console-text" title="Start a new chat" onClick={resetChat}><span className="text-xs font-semibold">New chat</span></button>}
        {onClose && <button className="rounded-lg p-1.5 text-console-mute hover:bg-console-panel hover:text-console-text" onClick={onClose} aria-label="Close the assistant"><I.IconX size={18} /></button>}
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
        <Bubble>
          <p>Hi, I'm <b>Lazee</b>. I read LazeePH's dashboard numbers right here on this computer and tell you what's going well, what needs work and what to do next.</p>
          {b && (owed > 0
            ? <p className="mt-2">From the records: <b className="text-red-300">{b.bills_overdue.count} weekly {b.bills_overdue.count === 1 ? 'bill' : 'bills'} overdue ({money(b.bills_overdue.amount)})</b>{b.ads_owed.count > 0 && <> and <b className="text-red-300">{b.ads_owed.count} {b.ads_owed.count === 1 ? 'ad' : 'ads'} unpaid ({money(b.ads_owed.amount)})</b></>}.</p>
            : <p className="mt-2 text-emerald-300">From the records: every bill and ad is paid.</p>)}
          {data && !ready && <p className="mt-2 text-amber-200">{data.ai.reason}</p>}
        </Bubble>

        {s.msgs.map((m) => m.who === 'me'
          ? <div key={m.id} className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gradient-to-b from-brand-500 to-brand-600 px-3.5 py-2 text-sm text-white shadow">{m.text}</p></div>
          : <Bubble key={m.id} tone={m.kind === 'error' ? 'error' : undefined}>{m.kind === 'text' || m.kind === 'error' ? <p>{m.text}</p> : m.kind === 'bills' ? <BillsReply b={b} /> : <ReviewReply r={m.review} kind={m.kind} />}</Bubble>)}

        {s.busy && (
          <Bubble>
            <span className="flex items-center gap-2 text-console-mute">
              <span className="flex gap-1" aria-hidden>{[0, 1, 2].map((i) => <span key={i} className="typing-dot h-1.5 w-1.5 rounded-full bg-brand-400" style={{ animationDelay: `${i * 0.15}s` }} />)}</span>
              {s.busy.what}… {Math.max(0, Math.round((now - s.busy.since) / 1000))}s
            </span>
            <span className="mt-1 block text-xs text-console-mute">On this laptop an answer takes 15 to 60 seconds. You can close me; the answer will be here.</span>
          </Bubble>
        )}
        <div ref={end} />
      </div>

      <div className="border-t border-console-line p-3">
        {!s.busy && <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
          {chips.map((c) => <button key={c} className="shrink-0 rounded-full border border-brand-500/40 bg-brand-500/10 px-3 py-1 text-xs font-semibold text-console-link transition-colors hover:bg-brand-500/20" onClick={() => send(c)}>{c}</button>)}
        </div>}
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); send(text) }}>
          <textarea ref={input} rows={1} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} aria-label="Message Lazee"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text) } }}
            placeholder={s.busy ? 'Lazee is answering…' : 'Ask about orders, trips, riders, stores, bills, ads…'}
            className="c-field max-h-32 min-h-[42px] resize-none py-2.5" />
          <button className="c-btn-primary h-[42px] w-[42px] shrink-0 !px-0" disabled={!!s.busy || !text.trim()} aria-label="Send"><I.IconSend size={18} /></button>
        </form>
        <p className="mt-1.5 text-[11px] text-console-mute">Business questions only. Every AI point is checked against the numbers; it never writes code.</p>
      </div>
    </section>
  )
}

function Bubble({ children, tone }: { children: React.ReactNode; tone?: 'error' }) {
  return (
    <div className="flex items-start gap-2.5">
      <Sloth size={28} rounded="rounded-full" className="mt-0.5" />
      <div className={`min-w-0 max-w-[88%] rounded-2xl rounded-tl-md px-3.5 py-2.5 text-sm ${tone === 'error' ? 'border border-amber-500/40 bg-amber-500/10 text-amber-100' : 'bg-console-panel text-console-text ring-1 ring-console-line'}`}>{children}</div>
    </div>
  )
}

function BillsReply({ b }: { b?: Info['bills'] }) {
  if (!b) return <p>Loading the bills…</p>
  const bills = [...b.bills_overdue.items, ...b.bills_due_soon.items]
  const ads = [...b.ads_owed.items, ...b.ads_starting_unpaid.items]
  if (!bills.length && !ads.length) return <p className="text-emerald-300">Nothing unpaid. Every weekly bill and ad is settled.</p>
  return (
    <div className="space-y-2">
      <p>Here's what's unpaid, straight from the records{bills.length ? ', most overdue first' : ''}:</p>
      {bills.length > 0 && <ul className="divide-y divide-console-line rounded-xl bg-console-panel2/60">
        {bills.slice(0, 6).map((x) => <li key={x.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5"><span className="min-w-0 truncate">{x.name}</span>
          <span className="shrink-0 text-right text-xs"><b className="tabular-nums">{money(x.amount)}</b> · <span className={x.days < 0 ? 'text-red-300' : 'text-amber-300'}>{x.days < 0 ? `${-x.days}d late` : x.days === 0 ? 'due today' : `due ${day(x.due_on)}`}</span></span></li>)}
      </ul>}
      {ads.length > 0 && <ul className="divide-y divide-console-line rounded-xl bg-console-panel2/60">
        {ads.slice(0, 4).map((x) => <li key={x.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5"><span className="min-w-0 truncate">Ad · {x.advertiser}</span>
          <span className="shrink-0 text-xs"><b className="tabular-nums">{money(x.amount)}</b> · <span className={x.state === 'starts_soon' ? 'text-amber-300' : 'text-red-300'}>{x.state === 'running' ? 'running' : x.state === 'ended' ? 'ended' : `starts ${day(x.starts_on!)}`}</span></span></li>)}
      </ul>}
      <p className="flex gap-3 text-xs"><Link className="font-semibold text-console-link hover:underline" to="/admin/billing">Open bills →</Link>{ads.length > 0 && <Link className="font-semibold text-console-link hover:underline" to="/admin/ads">Open ads →</Link>}</p>
    </div>
  )
}

function ReviewReply({ r, kind }: { r: Review; kind: 'review' | 'answer' }) {
  if (r.off_topic) return <p>I only help with running LazeePH, from its numbers. Ask me about orders, trips, riders, stores, bills, ads or promos.</p>
  const note = <p className="mt-2 text-[11px] text-console-mute">{r.range && <>{r.range} · </>}checked against {r.facts} numbers{r.removed > 0 ? ` · ${r.removed} unsupported ${r.removed === 1 ? 'point' : 'points'} removed` : ''}</p>
  if (kind === 'answer') {
    const a = r.answer ?? []
    return <>{a.length ? <ul className="space-y-2.5">{a.map((p, i) => <PointRow key={i} p={p} />)}</ul> : <p>The dashboard numbers don't answer that clearly{r.removed > 0 ? ' (what I came up with did not match the numbers, so I left it out)' : ''}. Try asking it another way.</p>}{note}</>
  }
  const any = SECTIONS.some(([k]) => (r.sections[k] ?? []).length)
  return (
    <div className="space-y-3">
      <p>Here's my read of the numbers:</p>
      {any ? SECTIONS.map(([k, label, tone]) => (r.sections[k] ?? []).length > 0 && (
        <div key={k}><p className={`mb-1 text-xs font-bold uppercase tracking-eyebrow ${tone}`}>{label}</p><ul className="space-y-2.5">{r.sections[k].map((p, i) => <PointRow key={i} p={p} />)}</ul></div>
      )) : <p>Nothing the numbers clearly support yet. Try a longer period.</p>}
      {note}
    </div>
  )
}

function PointRow({ p }: { p: Point }) {
  return (
    <li>
      <p>{p.text}</p>
      <p className="mt-1 flex flex-wrap gap-1">{p.facts.map((f) => <span key={f.key} className="rounded bg-console-panel2 px-1.5 py-0.5 text-[10.5px] text-console-mute" title={f.key}>{f.label}: <span className="text-console-text">{shown(f.value)}</span></span>)}</p>
    </li>
  )
}
