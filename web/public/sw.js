/* LazeePH service worker: push notifications only (no offline caching).
 * Served from /klik/sw.js so its scope covers /ride, /drive and /admin. */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// Safari revokes push permission if a push does not show a notification, so it always shows one.
const IS_SAFARI = /Safari/.test(self.navigator.userAgent) && !/Chrome|Chromium|Android/.test(self.navigator.userAgent)

/** "/klik/ride?chat=1" -> "/klik/ride" */
function appRoot(url) {
  const path = new URL(url, self.location.origin).pathname
  return path.split('/').slice(0, 3).join('/')
}

self.addEventListener('push', (event) => {
  let p
  try { p = event.data ? event.data.json() : {} } catch { p = { body: event.data ? event.data.text() : '' } }
  const title = p.title || 'LazeePH'
  const url = p.url || self.registration.scope

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const root = appRoot(url)
    const open = windows.find((c) => c.visibilityState === 'visible' && appRoot(c.url) === root)
    // The app is on screen: it shows the update itself, so skip the system notification.
    if (open && !p.urgent && !IS_SAFARI) {
      open.postMessage({ type: 'push', payload: p })
      return
    }
    await self.registration.showNotification(title, {
      body: p.body || '',
      tag: p.tag,
      renotify: !!p.tag,
      requireInteraction: !!p.urgent,
      icon: self.registration.scope + 'app/lazee-192.png',
      badge: self.registration.scope + 'app/lazee-badge-96.png',
      vibrate: p.urgent ? [300, 120, 300, 120, 300] : [120],
      timestamp: Date.now(),
      data: { url },
    })
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const same = windows.find((c) => appRoot(c.url) === appRoot(url))
    if (same) {
      await same.focus()
      same.postMessage({ type: 'open', url })
      return
    }
    await self.clients.openWindow(url)
  })())
})
