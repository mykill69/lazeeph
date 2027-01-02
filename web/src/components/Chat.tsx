import { useEffect, useRef, useState } from 'react'
import { api, type Scope } from '../lib/api'
import { usePoll } from '../lib/hooks'
import { time } from '../lib/format'
import { Spinner } from './ui'
import { useBackClose } from '../lib/back'

type Msg = { id: number; kind?: 'text' | 'list' | 'order'; body: string; mine: boolean; read: boolean; created_at: string }

/**
 * In-trip messaging, docked to the bottom of the screen without a backdrop,
 * so the map stays visible and usable above it. Hide with the button, Escape, or a swipe down.
 * Only booking participants can load it (enforced by the API).
 */
export default function Chat({ bookingId, scope, open, onClose, title, dark = false, path, subtitle, quick: quickIn }: {
  bookingId?: number; scope: Scope; open: boolean; onClose: () => void; title: string; dark?: boolean
  /** API path for messages; defaults to the trip chat. */ path?: string; subtitle?: string; quick?: string[]
}) {
  useBackClose(open, onClose)
  const url = path ?? `/bookings/${bookingId}/messages`
  const { data, reload } = usePoll<{ messages: Msg[]; can_send: boolean }>(open ? url : null, 4000, scope)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [drag, setDrag] = useState(0)
  const startY = useRef<number | null>(null)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [data?.messages.length, open])
  // While the chat is on screen, new messages need no banner (banners.ts checks this).
  useEffect(() => {
    if (!open) return
    document.body.dataset.chat = 'open'
    return () => { delete document.body.dataset.chat }
  }, [open])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])

  if (!open) return null

  const send = async (body: string) => {
    if (!body.trim() || sending) return
    setErr(null); setSending(true)
    try { await api(url, { scope, body: { body: body.trim() } }); setText(''); reload() }
    catch (e: any) { setErr(e.message) } finally { setSending(false) }
  }
  const quick = quickIn ?? (scope === 'passenger' ? ["I'm at the pickup point", 'Please wait 2 minutes', 'Where are you now?'] : ["I'm on my way", "I've arrived", 'Traffic, 3 minutes'])

  // Swipe the handle down to hide.
  const down = (e: React.PointerEvent) => { startY.current = e.clientY; (e.target as HTMLElement).setPointerCapture(e.pointerId) }
  const move = (e: React.PointerEvent) => { if (startY.current != null) setDrag(Math.max(0, e.clientY - startY.current)) }
  const up = () => { if (drag > 70) onClose(); startY.current = null; setDrag(0) }

  const c = dark
    ? { panel: 'bg-night-1 liquid-night text-night-text', list: 'bg-night', mine: 'bg-night-text text-night', theirs: 'bg-night-2 text-night-text', meta: 'text-night-mute', chip: 'border-night-line text-night-text hover:bg-night-2', field: 'field border-night-line bg-night-2 text-night-text placeholder:text-night-mute focus:border-night-mute focus:ring-white/10', send: 'btn-light', handle: 'bg-night-3' }
    : { panel: 'liquid text-ink', list: 'bg-paper', mine: 'bg-ink text-white', theirs: 'bg-white text-ink shadow-card', meta: 'text-ink-3', chip: 'border-line-2 text-ink-2 hover:bg-paper', field: 'field', send: 'btn-ink', handle: 'bg-line-2' }

  return (
    <section role="dialog" aria-label={title}
      className={`sheet-up fixed inset-x-0 bottom-0 z-40 mx-auto flex h-[min(50dvh,440px)] w-full max-w-lg flex-col rounded-t-3xl sm:bottom-4 sm:rounded-3xl ${c.panel}`}
      style={{ transform: drag ? `translateY(${drag}px)` : undefined, transition: drag ? 'none' : 'transform 150ms ease-out' }}>
      <div className="flex shrink-0 cursor-grab touch-none items-center justify-between gap-3 px-5 pb-2 pt-2" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="min-w-0 pt-2">
          <div className={`absolute left-1/2 top-2 h-1 w-9 -translate-x-1/2 rounded-full ${c.handle}`} aria-hidden />
          <h2 className="t-headline truncate">{title}</h2>
          <p className={`text-xs ${c.meta}`}>{subtitle ?? 'Trip chat · closes when the trip ends'}</p>
        </div>
        <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}
          className={`mt-2 shrink-0 rounded-[10px] border px-3 py-1.5 text-sm font-semibold ${c.chip}`}>Hide</button>
      </div>

      <div className={`mx-3 min-h-0 flex-1 space-y-2 overflow-y-auto rounded-[16px] p-3 ${c.list}`} aria-live="polite">
        {!data && <div className="grid h-full place-items-center"><Spinner className={`h-5 w-5 ${c.meta}`} /></div>}
        {data && !data.messages.length && <p className={`grid h-full place-items-center text-center text-sm ${c.meta}`}>No messages yet. Say hello, or use a quick reply.</p>}
        {data?.messages.map((m) => m.kind === 'order' ? (
          // The order itself, pinned as the first message: what to buy, where, notes and the fee.
          <div key={m.id} className="flex justify-center py-1">
            <div className={`w-[92%] rounded-2xl border px-4 py-3 text-sm ${dark ? 'border-night-line bg-night-2 text-night-text' : 'border-line bg-white text-ink shadow-card'}`}>
              <p className={`t-caption font-bold uppercase tracking-wider ${dark ? 'text-brand-300' : 'text-brand-700'}`}>Order details</p>
              <p className="mt-1 font-semibold">{m.body.split('\n')[0]}</p>
              <dl className="mt-2 space-y-1">
                {m.body.split('\n').slice(1).map((l, i) => {
                  const k = l.match(/^(Buy at:?|Pick up:|Parcel:|For:|Deliver to:|Note:|Fee:|Budget:)\s*(.*)$/)
                  return k
                    ? <div key={i} className="flex gap-2"><dt className={`w-[74px] shrink-0 ${c.meta}`}>{k[1].replace(/:$/, '')}</dt><dd className={`min-w-0 flex-1 break-words ${k[1] === 'Note:' ? 'font-semibold' : ''}`}>{k[2]}</dd></div>
                    : <p key={i} className={`whitespace-pre-wrap break-words ${l === 'What to buy:' ? `mt-1 t-caption font-bold uppercase tracking-wider ${c.meta}` : ''}`}>{l}</p>
                })}
              </dl>
              <p className={`mt-1 text-right t-caption ${c.meta}`}>{time(m.created_at)}</p>
            </div>
          </div>
        ) : m.kind === 'list' ? (
          // A change to the shopping list: shown as a notice in the middle, not as a chat bubble.
          <div key={m.id} className="flex justify-center py-1">
            <div className={`w-[88%] rounded-2xl border border-dashed px-4 py-2.5 text-sm ${dark ? 'border-amber-300/40 bg-amber-300/10 text-night-text' : 'border-amber-500/50 bg-amber-50 text-ink'}`}>
              <p className={`t-caption font-bold uppercase tracking-wider ${dark ? 'text-amber-300' : 'text-amber-700'}`}>{m.mine ? 'You updated the list' : 'List updated'}</p>
              <p className="mt-0.5 whitespace-pre-wrap break-words leading-snug">{m.body.replace(/^Updated the shopping list:?\n?/, '')}</p>
              <p className={`mt-0.5 text-right t-caption ${c.meta}`}>{time(m.created_at)}</p>
            </div>
          </div>
        ) : (
          <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[80%] rounded-2xl px-3 py-2 t-body leading-snug ${m.mine ? `${c.mine} rounded-br-md` : `${c.theirs} rounded-bl-md`}`}>
              <p className="whitespace-pre-wrap break-words">{m.body}</p>
              <p className={`mt-0.5 text-right t-caption ${m.mine ? 'opacity-60' : c.meta}`}>{time(m.created_at)}{m.mine && (m.read ? ' · Read' : ' · Sent')}</p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>

      <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
        {data && !data.can_send ? <p className={`py-2 text-center text-sm ${c.meta}`}>Messaging is closed.</p> : (
          <>
            <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-2">
              {quick.map((q) => <button key={q} type="button" disabled={sending} onClick={() => send(q)} className={`shrink-0 rounded-full border px-3 py-1.5 t-caption ${c.chip}`}>{q}</button>)}
            </div>
            {err && <p role="alert" className="pb-2 text-sm text-sos">{err}</p>}
            <form onSubmit={(e) => { e.preventDefault(); send(text) }} className="flex gap-2">
              <label htmlFor="chat-input" className="sr-only">Message</label>
              <input id="chat-input" className={c.field} maxLength={500} placeholder="Message" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
              <button className={`${c.send} px-4`} disabled={sending || !text.trim()}>{sending ? <Spinner className="h-4 w-4" /> : 'Send'}</button>
            </form>
          </>
        )}
      </div>
    </section>
  )
}
