import { api, auth, type Scope } from './api'

/**
 * Live updates (see realtime/server.mjs and backend App\Services\Realtime).
 * One WebSocket per signed-in app scope, opened while a screen polls that scope. A nudge from the server makes every
 * polling screen of that scope reload at once; the timed checks stay as the fallback, so nothing depends on this.
 */
type Conn = { users: number; ws: WebSocket | null; pending: boolean; retry: number; timer?: number; closeTimer?: number; dead: boolean; live?: boolean }
const conns = new Map<Scope, Conn>()
export const RT_EVENT = 'klik:rt'
// Signed out: close that app's live connection at once.
window.addEventListener('klik:signout', (e) => dropRealtime((e as CustomEvent).detail as Scope))

function connect(scope: Scope, c: Conn) {
  // One socket per scope: several polling screens share it (also while its ticket is still being fetched).
  if (c.dead || c.ws || c.pending || !auth.get(scope)) return
  window.clearTimeout(c.timer)
  c.pending = true
  api<{ enabled: boolean; ticket?: string; url?: string }>('/realtime/ticket', { scope }).then((t) => {
    c.pending = false
    if (!t.enabled || !t.ticket || !t.url || c.dead || !c.users || c.ws) return
    const ws = new WebSocket(t.url)
    c.ws = ws
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', ticket: t.ticket }))
    ws.onmessage = (m) => {
      let e: any; try { e = JSON.parse(String(m.data)) } catch { return }
      if (e.type === 'ready') { c.retry = 0; c.live = true; window.dispatchEvent(new CustomEvent(RT_EVENT, { detail: { scope, type: 'connected' } })); return }
      if (e.type === 'pong') return
      window.dispatchEvent(new CustomEvent(RT_EVENT, { detail: { scope, ...e } }))
    }
    ws.onclose = (ev) => {
      if (c.ws !== ws) return   // an older socket closing late: not ours any more
      c.ws = null
      c.live = false
      if (c.dead || !c.users) return
      // Ticket ran out: reconnect now. Anything else: wait a bit longer each time (2 s up to 1 min).
      const wait = ev.code === 4000 ? 200 : Math.min(60000, 2000 * 2 ** c.retry++)
      c.timer = window.setTimeout(() => connect(scope, c), wait * (0.8 + Math.random() * 0.4))
    }
  }).catch((e) => {
    c.pending = false
    if (e?.status === 401 || e?.status === 403) return   // signed out: stay quiet until a new screen asks again
    c.timer = window.setTimeout(() => connect(scope, c), Math.min(60000, 5000 * 2 ** c.retry++))
  })
}

/** True while this scope's live connection is signed in and receiving nudges. */
export function isLive(scope?: Scope): boolean {
  return !!scope && !!conns.get(scope)?.live
}

/** Keep the live connection for this scope open while the caller is mounted. Returns the release function. */
export function holdRealtime(scope: Scope): () => void {
  let c = conns.get(scope)
  if (!c) { c = { users: 0, ws: null, pending: false, retry: 0, dead: false }; conns.set(scope, c) }
  window.clearTimeout(c.closeTimer)
  c.users++
  connect(scope, c)
  return () => {
    c!.users--
    // Close a little later, so moving between screens doesn't reconnect.
    if (!c!.users) c!.closeTimer = window.setTimeout(() => { if (!c!.users) { window.clearTimeout(c!.timer); c!.ws?.close(1000); c!.ws = null } }, 10000)
  }
}

/** Sign-out: close the scope's connection at once. */
export function dropRealtime(scope: Scope) {
  const c = conns.get(scope)
  if (!c) return
  c.dead = true
  window.clearTimeout(c.timer); window.clearTimeout(c.closeTimer); const ws = c.ws; c.ws = null; c.live = false; ws?.close(1000); c.users = 0
  conns.delete(scope)
}
