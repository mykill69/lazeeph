import { AccessControl, NativeBiometric } from '@capgo/capacitor-native-biometric'
import { api, auth, type Scope } from './api'
import { isNative } from './native'

/**
 * Sign in with the phone's own fingerprint or face unlock, instead of a paid SMS code.
 * The first sign-in on a phone is by OTP. Then the server gives this phone a random secret, kept in the phone's
 * hardware keystore and unlocked only by the owner's fingerprint or face (Android BiometricPrompt). LazeePH never
 * sees the fingerprint or face. A new fingerprint added to the phone, or a new phone, needs one OTP again.
 */
type Role = 'passenger' | 'driver' | 'merchant' | 'rider'
const server = (role: Role) => `ph.klik.quick.${role}`
const flag = (role: Role) => `klik.quick.${role}`

/** True when the phone has a fingerprint or face unlock set up. Always false in a browser. */
export async function quickAvailable(): Promise<boolean> {
  if (!isNative) return false
  try { return (await NativeBiometric.isAvailable()).isAvailable } catch { return false }
}

/** Turned on for this role on this phone (the secret itself is only readable after the fingerprint). The flag holds the account id. */
export const quickOn = (role: Role) => isNative && !!localStorage.getItem(flag(role))
/** The account whose sign-in is saved here, so another person signing in on this phone never gets it. */
export const quickOwner = (role: Role) => Number(localStorage.getItem(flag(role)) || 0)

/** Someone else signed in with OTP on this phone: forget the saved sign-in (it belongs to the previous account). */
export async function forgetQuickHere(role: Role): Promise<void> {
  localStorage.removeItem(flag(role))
  await NativeBiometric.deleteCredentials({ server: server(role) }).catch(() => {})
}

/** Turn it on for the signed-in user. Shows the phone's fingerprint prompt once to protect the secret. */
export async function enableQuick(role: Role): Promise<void> {
  const { id, secret, user_id } = await api<{ id: number; secret: string; user_id: number }>('/auth/quick/enable', { method: 'POST', scope: role as Scope })
  try {
    await NativeBiometric.setCredentials({
      server: server(role), username: String(id), password: secret,
      accessControl: AccessControl.BIOMETRY_CURRENT_SET, title: 'Turn on fingerprint sign-in', negativeButtonText: 'Cancel',
    })
  } catch (e) {
    api('/auth/quick', { method: 'DELETE', scope: role as Scope }).catch(() => {})
    throw e
  }
  localStorage.setItem(flag(role), String(user_id))
}

/** Turn it off on this phone (the server forgets this phone too, when still signed in). */
export async function disableQuick(role: Role): Promise<void> {
  await forgetQuickHere(role)
  if (auth.get(role as Scope)) await api('/auth/quick', { method: 'DELETE', scope: role as Scope }).catch(() => {})
}

/** True when the person closed the fingerprint prompt themselves: not an error to show. */
export const cancelled = (e: any) => [11, 13, 15, 16, 17].includes(Number(e?.code ?? e?.errorCode)) || /cancel/i.test(String(e?.message ?? ''))

/** Fingerprint prompt, then sign in. Returns the user, or throws. Clears itself when the server no longer accepts it. */
export async function quickSignIn(role: Role): Promise<any> {
  let creds: { username: string; password: string }
  try {
    creds = await NativeBiometric.getSecureCredentials({ server: server(role), title: 'Sign in to LazeePH', subtitle: 'Use your fingerprint or face', negativeButtonText: 'Use mobile number' })
  } catch (e: any) {
    if (!cancelled(e)) { localStorage.removeItem(flag(role)); throw new Error('Fingerprint sign-in needs to be set up again. Sign in with your mobile number once.') }
    throw e
  }
  try {
    const r = await api<{ token: string; user: any }>('/auth/quick', { body: { id: Number(creds.username), secret: creds.password, role, device_name: `${role}-app` } })
    auth.set(role as Scope, r.token)
    if (r.user?.id) localStorage.setItem(flag(role), String(r.user.id))
    return r.user
  } catch (e: any) {
    if (e?.status === 401) { localStorage.removeItem(flag(role)); NativeBiometric.deleteCredentials({ server: server(role) }).catch(() => {}) }
    throw e
  }
}
