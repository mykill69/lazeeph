/** Tickets signed by Laravel (App\\Services\\Realtime::ticket): base64url(json).base64url(HMAC-SHA256). */
import { createHmac, timingSafeEqual } from 'node:crypto'

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const safeEqual = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }

/** The ticket's channels and user, or null when it is forged, malformed or expired. */
export function verifyTicket(ticket, key, now = Date.now()) {
  if (typeof ticket !== 'string' || ticket.length > 4000) return null
  const [payload, sig] = ticket.split('.')
  if (!payload || !sig || !safeEqual(b64url(createHmac('sha256', key).update(payload).digest()), sig)) return null
  try {
    const t = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
    if (!Number.isInteger(t.u) || !Array.isArray(t.c) || t.c.length > 50 || !(t.e * 1000 > now)) return null
    if (!t.c.every((c) => typeof c === 'string' && /^[a-z.]+\.\d+$/.test(c))) return null
    return { user: t.u, channels: t.c, expires: t.e * 1000 }
  } catch { return null }
}

