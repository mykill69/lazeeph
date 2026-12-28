import { Capacitor } from '@capacitor/core'

// Thin fetch wrapper. Each app (passenger / driver / admin) keeps its own token so roles never mix.
// The store apps say which app they are: bookings, orders and jobs are answered only for the apps (server RequireApp).
const APP_HEADER: Record<string, string> = Capacitor.isNativePlatform() ? { 'X-Klik-App': import.meta.env.VITE_APP_VARIANT ?? 'passenger', 'X-Klik-Device': deviceId() } : {}

/**
 * A random ID made once when the app is first opened, kept until it is uninstalled or its data is cleared.
 * A verified rider account works only on the phone with this ID (server: Rider::deviceState). Not a hardware ID:
 * Android doesn't allow that, and reinstalling simply counts as a new phone (a face check moves the account).
 */
function deviceId(): string {
  const KEY = 'klik.device.id'
  let id = localStorage.getItem(KEY)
  if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
    const b = crypto.getRandomValues(new Uint8Array(16))   // works on plain http too, unlike crypto.randomUUID
    id = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
    localStorage.setItem(KEY, id)
  }
  return id
}
export let API_BASE: string = import.meta.env.VITE_API_BASE ?? '/klik/api/v1'

// LOCAL TEST BUILDS ONLY (npm run local:android / local:partner set VITE_LOCAL_SCAN): the laptop's address changes
// with the network, so the app tries every address it was given (plus the last one that worked, or one typed in)
// and keeps the first that answers. Store builds have a single https address and skip all of this.
export const LOCAL_SCAN = import.meta.env.VITE_LOCAL_SCAN === '1'
const SAVED = 'klik.local.server'
export function serverCandidates(): string[] {
  const list = [localStorage.getItem(SAVED), ...String(import.meta.env.VITE_API_CANDIDATES ?? '').split(','), import.meta.env.VITE_API_BASE]
  return [...new Set(list.map((x) => (x ?? '').trim()).filter(Boolean))]
}
/** Find the laptop. Returns true when one answered (API_BASE then points at it). */
export async function findServer(extra?: string): Promise<boolean> {
  if (!LOCAL_SCAN) return true
  const list = extra ? [extra, ...serverCandidates()] : serverCandidates()
  const probe = async (base: string) => {
    const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(6000) })
    if (!r.ok) throw new Error(String(r.status))
    return base
  }
  try {
    API_BASE = await Promise.any(list.map(probe))
    localStorage.setItem(SAVED, API_BASE)
    return true
  } catch {
    return false
  }
}
let refinding: Promise<boolean> | null = null
const refind = () => (refinding ??= findServer().finally(() => { refinding = null }))

export type Scope = 'passenger' | 'driver' | 'merchant' | 'rider' | 'admin'

export class ApiError extends Error {
  status: number
  code?: string
  errors?: Record<string, string[]>
  data?: any
  constructor(status: number, body: any) {
    const first = body?.errors ? Object.values(body.errors as Record<string, string[]>)[0]?.[0] : undefined
    super(first || body?.message || `Request failed (${status})`)
    this.status = status
    this.code = body?.code
    this.errors = body?.errors
    this.data = body
  }
}

const key = (scope: Scope) => `trisakay.${scope}.token`
// Admin tokens live in sessionStorage (cleared when the browser closes); app tokens persist.
const store = (scope: Scope) => (scope === 'admin' ? sessionStorage : localStorage)

export const auth = {
  get: (scope: Scope) => store(scope).getItem(key(scope)),
  set: (scope: Scope, token: string) => store(scope).setItem(key(scope), token),
  clear: (scope: Scope) => { store(scope).removeItem(key(scope)); sessionStorage.setItem('klik.signedOut', scope); window.dispatchEvent(new CustomEvent('klik:signout', { detail: scope })) },
}

type Opts = { method?: string; body?: any; scope?: Scope; headers?: Record<string, string>; signal?: AbortSignal }

export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...APP_HEADER, ...(opts.headers || {}) }
  const token = opts.scope ? auth.get(opts.scope) : null
  if (token) headers.Authorization = `Bearer ${token}`
  let body: BodyInit | undefined
  if (opts.body instanceof FormData) body = opts.body
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }
  const method = opts.method || (body ? 'POST' : 'GET')
  let res: Response
  try {
    res = await fetch(API_BASE + path, { method, headers, body, signal: opts.signal })
  } catch (e) {
    // Test build lost the laptop (network changed): look again. Only a read is repeated; a changed address
    // is used from the next tap on, so an order or booking is never sent twice.
    if (!LOCAL_SCAN || opts.signal?.aborted || !(await refind()) || method !== 'GET') throw e
    res = await fetch(API_BASE + path, { method, headers, body, signal: opts.signal })
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (res.status === 401 && opts.scope) {
    auth.clear(opts.scope)
    window.dispatchEvent(new CustomEvent('trisakay:logout', { detail: opts.scope }))
  }
  if (!res.ok && res.status !== 202) throw new ApiError(res.status, data)
  return data as T
}

/**
 * A random UUID v4. crypto.randomUUID() only exists on https/localhost, so on a plain-http LAN address
 * (e.g. testing on a phone) we build one from crypto.getRandomValues(), which is available everywhere.
 * The server requires a real UUID for SOS references.
 */
export function newKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b)
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256)
  b[6] = (b[6] & 0x0f) | 0x40 // version 4
  b[8] = (b[8] & 0x3f) | 0x80 // RFC 4122 variant
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Fetch a private image (ID, selfie, receipt) with the scope's token and return an object URL for <img src>. Revoke it when done. */
export async function privateImage(path: string, scope: Scope): Promise<string> {
  const token = auth.get(scope)
  const res = await fetch(API_BASE + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!res.ok) throw new ApiError(res.status, {})
  return URL.createObjectURL(await res.blob())
}

/** Authenticated CSV download (the API needs the console token, so a plain link won't do). */
export async function downloadCsv(path: string, name: string, scope: Scope = 'admin') {
  const res = await fetch(API_BASE + path, { headers: { Authorization: `Bearer ${auth.get(scope)}` } })
  if (!res.ok) { alert('Export failed. Try again.'); return }
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
