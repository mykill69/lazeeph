// Phone notification banners in the Play Store app without Firebase: the app checks its inbox every 3
// seconds and shows each new item (ride requests, "driver accepted", chat messages...) as an Android/iOS
// notification. It works while the app is open or running in the background. When the app is fully closed
// only real push (Firebase, VITE_NATIVE_PUSH=1) can reach the phone, so this turns itself off then.
// One notice per item: while the app is on screen it shows inside the app (InAppBanner), not as an Android
// banner too; when the app is in the background, as an Android banner.
import { useEffect } from 'react'
import { api, type Scope } from './api'
import { isNative, nativePlatform, nativePushReady } from './native'
import { holdRealtime, RT_EVENT } from './realtime'

type Note = { id: number; type: string; title: string; body: string | null; url?: string }
const URGENT = /^(booking\.request|sos\.)/

export function useNativeBanners(scope: Scope, on = true) {
  useEffect(() => {
    if (!isNative || nativePushReady || !on) return
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let remove: (() => void) | undefined
    let running = false
    // Live updates: a nudge arrives over the open connection even while Android slows the app's timers in the
    // background, so the inbox is checked at once instead of at the next timed check.
    const release = holdRealtime(scope)
    let check: () => void = () => {}
    const onLive = (e: Event) => { if ((e as CustomEvent).detail?.scope === scope) check() }
    window.addEventListener(RT_EVENT, onLive)
    const key = `klik.banner.last.${scope}`
    let last = Number(localStorage.getItem(key) || 0)

    ;(async () => {
      const { LocalNotifications } = await import('@capacitor/local-notifications')
      let perm = await LocalNotifications.checkPermissions()
      if (perm.display !== 'granted' && perm.display !== 'denied') perm = await LocalNotifications.requestPermissions()
      if (perm.display !== 'granted' || stop) return
      if (nativePlatform === 'android') {
        await LocalNotifications.createChannel({ id: 'urgent', name: 'Ride requests and SOS', importance: 5, sound: 'default', vibration: true, visibility: 1 }).catch(() => {})
        await LocalNotifications.createChannel({ id: 'updates', name: 'Trips, orders and messages', importance: 4, vibration: true, visibility: 1 }).catch(() => {})
      }
      // Tapping a banner opens the screen it is about (server paths look like /klik/ride/...).
      const h = await LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
        const url = String(notification.extra?.url ?? '').replace(/^\/klik(?=\/|$)/, '') || '/'
        window.dispatchEvent(new CustomEvent('klik:navigate', { detail: url }))
      })
      remove = () => { h.remove() }

      const tick = async () => {
        if (running) return
        running = true
        clearTimeout(timer)
        try {
          const r = await api<{ notifications: Note[] }>(`/notifications${last ? `?after=${last}` : ''}`, { scope })
          const top = r.notifications[0]?.id ?? 0
          // First run on this phone: start from now instead of replaying the whole inbox.
          const fresh = last ? r.notifications.filter((n) => n.id > last).slice(0, 4).reverse() : []
          if (top > last || !last) { last = Math.max(last, top) || -1; localStorage.setItem(key, String(last)) }
          // Not awaited: a stuck native call must never stop the inbox check.
          if (fresh.length && document.visibilityState === 'visible') {
            const show = fresh.filter((n) => !(document.body.dataset.chat === 'open' && /message/.test(n.type)))
            if (show.length) window.dispatchEvent(new CustomEvent('klik:inapp', { detail: show[show.length - 1] }))
          } else if (fresh.length) {
            LocalNotifications.schedule({
              notifications: fresh.map((n) => ({
                id: n.id % 2_000_000_000, title: n.title, body: n.body ?? '', extra: { url: n.url },
                channelId: URGENT.test(n.type) ? 'urgent' : 'updates', smallIcon: 'ic_stat_lazee', iconColor: '#EE6A12',
                // Shown right now, so no alarm is needed. Left on, Android 12+ opens the "Alarms & reminders"
                // settings page and drops the notification.
                isExactNotification: false,
              })),
            }).catch(() => {})
          }
        } catch { /* offline or signed out: try again next time */ }
        running = false
        if (!stop) timer = setTimeout(tick, 3000)
      }
      check = () => { if (!stop) tick() }
      tick()
    })()

    return () => { stop = true; clearTimeout(timer); remove?.(); release(); window.removeEventListener(RT_EVENT, onLive) }
  }, [scope, on])
}
