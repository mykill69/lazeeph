// Running inside the Play Store / App Store app (Capacitor) instead of a browser.
// Everything native is imported lazily, so the website never downloads it.
import { Capacitor } from '@capacitor/core'
import { api, type Scope } from './api'

export const isNative = Capacitor.isNativePlatform()
export const nativePlatform = Capacitor.getPlatform() as 'ios' | 'android' | 'web'
/** Which store app this build is: the passenger app ("LazeePH") or the partner app (drivers, riders, stores). */
export const appVariant: 'web' | 'passenger' | 'partner' = isNative ? ((import.meta.env.VITE_APP_VARIANT as 'passenger' | 'partner') ?? 'passenger') : 'web'

// ------------------------------------------------------------------ Google / Apple sign-in (native sheets)

let socialReady: Promise<void> | null = null
async function social() {
  const { SocialLogin } = await import('@capgo/capacitor-social-login')
  socialReady ??= SocialLogin.initialize({
    google: {
      webClientId: import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID,   // the token's audience the server checks
      iOSClientId: import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID,
      iOSServerClientId: import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID,
      mode: 'online',
    },
    apple: { clientId: import.meta.env.VITE_APPLE_SERVICE_ID, redirectUrl: '' },
    ...(import.meta.env.VITE_FACEBOOK_APP_ID ? { facebook: { appId: import.meta.env.VITE_FACEBOOK_APP_ID, clientToken: import.meta.env.VITE_FACEBOOK_CLIENT_TOKEN } } : {}),
  })
  await socialReady
  return SocialLogin
}

/** Google is offered in the apps when its client ids are built in; Apple only on iPhone (where Apple requires it). */
export type SocialProvider = 'google' | 'apple' | 'facebook'
/** Facebook (Android) when its app id is built in; Google when its client ids are; Apple only on iPhone. */
export const nativeProviders = (): SocialProvider[] => [
  ...(import.meta.env.VITE_FACEBOOK_APP_ID && nativePlatform === 'android' ? ['facebook' as const] : []),
  ...(import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ? ['google' as const] : []),
  ...(nativePlatform === 'ios' ? ['apple' as const] : []),
]

/** Opens the phone's own Google or Apple sign-in sheet. Returns the ID token for the server to check, or null if cancelled. */
export async function nativeSignIn(provider: SocialProvider): Promise<string | null> {
  const s = await social()
  try {
    if (provider === 'facebook') {
      // Android gives a Graph API access token; the server checks it with Facebook (it must be for our app).
      const f = await s.login({ provider: 'facebook', options: { permissions: ['email', 'public_profile'] } })
      return (f.result as { accessToken?: { token?: string } | null }).accessToken?.token ?? null
    }
    const r = provider === 'google'
      ? await s.login({ provider: 'google', options: { scopes: ['email', 'profile'] } })
      : await s.login({ provider: 'apple', options: { scopes: ['name', 'email'] } })
    return (r.result as { idToken?: string | null }).idToken ?? null
  } catch (e: any) {
    if (/cancel/i.test(String(e?.message ?? e))) return null
    throw e
  }
}

// ------------------------------------------------------------------ native push (FCM / APNs)

const TOKEN_KEY = 'klik.native.push-token'
/** Push needs Firebase (google-services.json). Without it Android crashes on register(), so builds turn it on with VITE_NATIVE_PUSH=1. */
export const nativePushReady = import.meta.env.VITE_NATIVE_PUSH === '1'

export async function nativePushPermission(): Promise<'granted' | 'denied' | 'prompt'> {
  const { PushNotifications } = await import('@capacitor/push-notifications')
  const p = await PushNotifications.checkPermissions()
  return p.receive === 'granted' ? 'granted' : p.receive === 'denied' ? 'denied' : 'prompt'
}

/** Ask for permission (from a tap), register with FCM/APNs and link this phone to the signed-in account. */
export async function nativePushEnable(scope: Scope, ask: boolean): Promise<'on' | 'off' | 'denied'> {
  const { PushNotifications } = await import('@capacitor/push-notifications')
  let perm = await PushNotifications.checkPermissions()
  if (perm.receive !== 'granted' && ask) perm = await PushNotifications.requestPermissions()
  if (perm.receive !== 'granted') return perm.receive === 'denied' ? 'denied' : 'off'
  await PushNotifications.removeAllListeners()
  await PushNotifications.addListener('registration', ({ value }) => {
    localStorage.setItem(TOKEN_KEY, value)
    api('/devices', { scope, body: { token: value, platform: nativePlatform } }).catch(() => {})
  })
  // Tapping a notification opens the screen it is about (the server sends web paths such as /klik/ride/...).
  await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const url = String(notification.data?.url ?? '').replace(/^\/klik(?=\/|$)/, '') || '/'
    window.dispatchEvent(new CustomEvent('klik:navigate', { detail: url }))
  })
  if (nativePlatform === 'android') {
    // Ride requests and SOS use a loud, high-priority channel; everything else the default one.
    await PushNotifications.createChannel({ id: 'urgent', name: 'Ride requests and SOS', importance: 5, sound: 'default', vibration: true }).catch(() => {})
    await PushNotifications.createChannel({ id: 'default', name: 'Orders and messages', importance: 3 }).catch(() => {})
  }
  await PushNotifications.register()
  return 'on'
}

/** Before signing out: stop sending this account's notifications to this phone. */
export async function nativePushUnlink(scope: Scope) {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token) await api('/devices', { scope, method: 'DELETE', body: { token } }).catch(() => {})
}

// ------------------------------------------------------------------ app shell

/** Native look: status bar colour, hide the splash once the first screen is drawn. */
export async function startNativeShell() {
  if (!isNative) return
  document.documentElement.classList.add('native-shell')   // the page never scrolls; screens scroll inside (index.css)
  const [{ StatusBar, Style }, { SplashScreen }] = await Promise.all([import('@capacitor/status-bar'), import('@capacitor/splash-screen')])
  // Bar colours follow the light/dark choice (lib/theme). iPhone: icons only.
  if (nativePlatform === 'android') import('./theme').then((t) => t.applyTheme()).catch(() => {})
  else StatusBar.setStyle({ style: appVariant === 'partner' ? Style.Dark : Style.Light }).catch(() => {})
  SplashScreen.hide().catch(() => {})
}

// ------------------------------------------------------------------ anti-spoofing (both apps, Android)

type Integrity = { check(): Promise<{ mock: boolean; mismatch?: boolean; rooted?: boolean }> }
type Signals = { mocked?: boolean; rooted?: boolean }
let integrity: Integrity | null = null
let lastCheck: { at: number; sig: Signals } | null = null
/**
 * Extra fields sent with locations, bookings and orders (native LocationIntegrity plugin, both apps):
 * mocked = Android marked the location as fake, or GPS and the cell-tower location are far apart;
 * rooted = the phone is rooted. Checked at most every 15 s unless fresh. Empty on the web and on iPhone.
 */
export async function locationSignals(fresh = false): Promise<Signals> {
  if (!(isNative && nativePlatform === 'android')) return {}
  if (!fresh && lastCheck && Date.now() - lastCheck.at < 15000) return lastCheck.sig
  try {
    integrity ??= (await import('@capacitor/core')).registerPlugin<Integrity>('LocationIntegrity')
    const r = await integrity.check()
    lastCheck = { at: Date.now(), sig: { mocked: !!(r.mock || r.mismatch), rooted: !!r.rooted } }
    return lastCheck.sig
  } catch {
    return {} // an older app build without the plugin
  }
}
