import { useEffect, useRef, useState } from 'react'
import { api, type Scope } from './api'
import { usePoll } from './hooks'
import { isNative } from './native'

type Note = { id: number; type: string; title: string; body: string | null; data: Record<string, any> | null; read_at: string | null; created_at: string }

/**
 * Unread trip messages for the active booking, from the notification inbox
 * (so the count works with or without push). `onNew` fires once per newly arrived message
 * while the chat is hidden, for an in-app toast.
 */
export function useUnreadMessages(scope: Scope, bookingId: number | null, chatOpen: boolean, onNew: (n: Note) => void, kind: 'trip' | 'order' = 'trip') {
  const [type, key] = kind === 'trip' ? ['message.new', 'booking_id'] : ['order.message', 'food_order_id']
  const { data, reload } = usePoll<{ notifications: Note[] }>(bookingId ? '/notifications' : null, 5000, scope)
  const [cleared, setCleared] = useState(0) // highest notification id the user has seen
  const lastSeen = useRef<number | null>(null)
  const onNewRef = useRef(onNew)
  onNewRef.current = onNew

  const unread = (data?.notifications ?? []).filter((n) => n.type === type && !n.read_at && n.data?.[key] === bookingId && n.id > cleared)

  useEffect(() => {
    const top = unread[0]?.id ?? 0
    // The phone app already shows every new notification once (banners.ts), so no second toast there.
    if (lastSeen.current !== null && top > lastSeen.current && !chatOpen && !isNative) onNewRef.current(unread[0])
    if (data) lastSeen.current = Math.max(lastSeen.current ?? 0, top)
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  // Opening or closing the chat means everything so far has been seen.
  useEffect(() => {
    if (!bookingId || !data) return
    const top = data.notifications[0]?.id ?? 0
    setCleared((c) => Math.max(c, top))
    if (unread.length) api('/notifications/read', { method: 'POST', scope }).then(reload).catch(() => {})
  }, [chatOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  return chatOpen ? 0 : unread.length
}
