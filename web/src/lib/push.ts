import { useCallback, useEffect, useState } from 'react'
import { api, type Scope } from './api'
import { isNative, nativePushReady, nativePushEnable, nativePushPermission, nativePushUnlink } from './native'

const BASE: string = import.meta.env.VITE_BASENAME ?? '/klik'

export type PushState =
  | 'unsupported'   // browser has no Web Push
  | 'install'       // iPhone/iPad: works only after "Add to Home Screen"
  | 'insecure'      // needs https (or localhost)
  | 'off'           // supported, permission not asked yet
  | 'on'
  | 'denied'        // blocked in browser settings
  | 'unavailable'   // server has push switched off
  | 'local'         // phone app built without Firebase: alerts work while the app is open or in the background, not when closed

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true

function initialState(): PushState {
  if (isNative) return nativePushReady ? 'off' : 'local' // the real state is read from the phone just after
  if (!window.isSecureContext) return 'insecure'
  if (isIos() && !isStandalone()) return 'install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  return Notification.permission === 'granted' ? 'on' : 'off'
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4)
  const raw = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function registration() {
  return navigator.serviceWorker.register(`${BASE}/sw.js`, { scope: `${BASE}/` }).then(() => navigator.serviceWorker.ready)
}

/** Subscribe this browser and link it to the signed-in account of `scope`. */
async function subscribe(scope: Scope): Promise<PushState> {
  const { enabled, public_key } = await api<{ enabled: boolean; public_key: string | null }>('/push/key')
  if (!enabled || !public_key) return 'unavailable'
  const reg = await registration()
  const key = keyBytes(public_key)
  let sub = await reg.pushManager.getSubscription()
  // Server keys changed (e.g. regenerated): the old subscription no longer works.
  const current = sub?.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null
  if (sub && current && current.join() !== key.join()) { await sub.unsubscribe(); sub = null }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  await api('/push/subscriptions', { scope, body: sub.toJSON() })
  return 'on'
}

/** Call before signing out so this account stops receiving notifications on this device. */
export async function unlinkPush(scope: Scope) {
  if (isNative) return nativePushUnlink(scope)
  try {
    if (!('serviceWorker' in navigator)) return
    const reg = await navigator.serviceWorker.getRegistration(`${BASE}/`)
    const sub = await reg?.pushManager.getSubscription()
    if (sub) await api('/push/subscriptions', { scope, method: 'DELETE', body: { endpoint: sub.endpoint } })
  } catch { /* signing out must not fail because of this */ }
}

/**
 * Push notifications for one app. Re-links silently when permission was already granted,
 * so a new sign-in on the same phone keeps receiving notifications.
 */
export function usePush(scope: Scope) {
  const [state, setState] = useState<PushState>(initialState)
  const [busy, setBusy] = useState(false)
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(`trisakay.${scope}.push-dismissed`) === '1')

  useEffect(() => {
    // Store apps: native push (FCM / APNs). Re-link silently when the permission was given before.
    if (isNative && !nativePushReady) return
    if (isNative) { nativePushPermission().then((p) => p === 'granted' ? nativePushEnable(scope, false).then(setState) : setState(p === 'denied' ? 'denied' : 'off')).catch(() => {}); return }
    if (state === 'on') subscribe(scope).then(setState).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope])

  const enable = useCallback(async () => {
    setBusy(true)
    try {
      if (isNative && !nativePushReady) return
      if (isNative) { const r = await nativePushEnable(scope, true); setState(r); if (r === 'on') api('/push/test', { scope, method: 'POST' }).catch(() => {}); return }
      const perm = await Notification.requestPermission() // must run from a tap (iOS requirement)
      if (perm !== 'granted') { setState(perm === 'denied' ? 'denied' : 'off'); return }
      setState(await subscribe(scope))
      api('/push/test', { scope, method: 'POST' }).catch(() => {})
    } catch {
      setState('unsupported')
    } finally { setBusy(false) }
  }, [scope])

  const dismiss = useCallback(() => {
    localStorage.setItem(`trisakay.${scope}.push-dismissed`, '1')
    setDismissed(true)
  }, [scope])

  return { state, busy, enable, dismiss, dismissed }
}

/** Messages from the service worker: a push that arrived while this app was on screen, or a notification tap. */
export function useServiceWorkerMessages(handler: (msg: { type: 'push' | 'open'; payload?: any; url?: string }) => void) {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const h = (e: MessageEvent) => { if (e.data?.type) handler(e.data) }
    navigator.serviceWorker.addEventListener('message', h)
    return () => navigator.serviceWorker.removeEventListener('message', h)
  }, [handler])
}

/** Point the page at this app's manifest so "Add to Home Screen" opens the right app. */
export function useAppManifest(app: 'ride' | 'drive' | 'admin' | 'store' | 'rider') {
  useEffect(() => {
    const link = document.getElementById('app-manifest') as HTMLLinkElement | null
    if (link) link.href = `${BASE}/app/manifest-${app}.webmanifest`
  }, [app])
}
