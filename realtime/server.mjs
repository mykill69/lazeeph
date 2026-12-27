/**
 * LazeePH live updates relay.
 *
 * The apps keep one WebSocket open here. When something of theirs changes, Laravel (App\Services\Realtime) sends a
 * small "nudge" (a type and an id, never personal data) and the app reloads that screen through the normal API,
 * with all its access checks. If this relay is down, the apps fall back to their timed checks: nothing breaks.
 *
 * Security
 *  - Listens on 127.0.0.1 only. The public reaches it through the web server (/klik/ws), never directly.
 *  - A connection must send a ticket signed by Laravel (HMAC-SHA256 with REALTIME_KEY) within 5 s. The ticket names
 *    the only channels it may hear and expires after 10 minutes; the connection is closed then and the app
 *    reconnects with a fresh ticket (refused once signed out).
 *  - POST /publish needs the same key. Client messages are tiny pings only (max 1 KB), limits per IP and per user.
 *
 * Run: node server.mjs     (key: REALTIME_KEY, or read from ../backend/.env; port REALTIME_PORT, default 6001)
 */
import { createServer } from 'node:http'
import { safeEqual, verifyTicket as check } from './ticket.mjs'
import { WebSocketServer } from 'ws'
import { readFileSync } from 'node:fs'

// The key comes from the environment, or else from backend/.env next to this folder (never printed).
const fromEnvFile = () => { try { return /^REALTIME_KEY=(.*)$/m.exec(readFileSync(new URL('../backend/.env', import.meta.url), 'utf8'))?.[1]?.trim() ?? '' } catch { return '' } }
const KEY = process.env.REALTIME_KEY || fromEnvFile()
const PORT = Number(process.env.REALTIME_PORT ?? 6001)
const HOST = process.env.REALTIME_HOST ?? '127.0.0.1'
const MAX_PER_IP = Number(process.env.REALTIME_MAX_PER_IP ?? 200)   // behind NAT / mobile carriers many users share an IP
const MAX_PER_USER = 6
if (KEY.length < 32) { console.error('REALTIME_KEY must be set (32+ characters, the same as in backend/.env).'); process.exit(1) }

const channels = new Map()   // channel -> Set<ws>
const perIp = new Map()      // ip -> count
const perUser = new Map()    // user id -> count
const stats = { connections: 0, published: 0, delivered: 0 }

/** The caller's address: the proxy's X-Forwarded-For only when the proxy is this machine. */
function clientIp(req) {
  const direct = req.socket.remoteAddress ?? ''
  const local = direct === '127.0.0.1' || direct === '::1' || direct === '::ffff:127.0.0.1'
  const fwd = local ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim() : ''
  return fwd || direct
}

const bump = (map, k, d) => { const n = (map.get(k) ?? 0) + d; n > 0 ? map.set(k, n) : map.delete(k); return n }

function publish(events) {
  let delivered = 0
  for (const ev of events) {
    if (!ev || !Array.isArray(ev.channels) || typeof ev.event !== 'object') continue
    const msg = JSON.stringify(ev.event)
    const sent = new Set()   // one copy per connection even when it hears several of the channels
    for (const c of ev.channels) for (const ws of channels.get(c) ?? []) {
      if (sent.has(ws) || ws.readyState !== 1) continue
      sent.add(ws); ws.send(msg); delivered++
    }
    stats.published++
  }
  stats.delivered += delivered
  return delivered
}

const http = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(JSON.stringify({ ok: true, ...stats, open: stats.connections }))
  }
  if (req.method === 'POST' && req.url === '/publish') {
    if (!safeEqual(String(req.headers['x-realtime-key'] ?? ''), KEY)) { res.writeHead(401); return res.end() }
    let body = ''
    req.on('data', (d) => { body += d; if (body.length > 256_000) req.destroy() })
    req.on('end', () => {
      try { const n = publish(JSON.parse(body).events ?? []); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ delivered: n })) }
      catch { res.writeHead(400); res.end() }
    })
    return
  }
  res.writeHead(404); res.end()
})

const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })

http.on('upgrade', (req, socket, head) => {
  const ip = clientIp(req)
  if ((perIp.get(ip) ?? 0) >= MAX_PER_IP) { socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n'); return socket.destroy() }
  wss.handleUpgrade(req, socket, head, (ws) => {
    bump(perIp, ip, 1); stats.connections++
    ws.alive = true; ws.ip = ip; ws.sub = null
    const authTimer = setTimeout(() => ws.close(4001, 'ticket needed'), 5000)
    ws.on('pong', () => { ws.alive = true })
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return ws.close(4002, 'bad message') }
      if (m?.type === 'ping') return ws.send('{"type":"pong"}')
      if (ws.sub || m?.type !== 'auth') return
      const t = check(m.ticket, KEY)
      if (!t) return ws.close(4003, 'ticket refused')
      if ((perUser.get(t.user) ?? 0) >= MAX_PER_USER) return ws.close(4029, 'too many connections')
      clearTimeout(authTimer)
      ws.sub = t; bump(perUser, t.user, 1)
      for (const c of t.channels) { if (!channels.has(c)) channels.set(c, new Set()); channels.get(c).add(ws) }
      ws.send('{"type":"ready"}')
    })
    ws.on('close', () => {
      clearTimeout(authTimer); bump(perIp, ws.ip, -1); stats.connections--
      if (ws.sub) {
        bump(perUser, ws.sub.user, -1)
        for (const c of ws.sub.channels) { const s = channels.get(c); s?.delete(ws); if (s && !s.size) channels.delete(c) }
      }
    })
    ws.on('error', () => {})
  })
})

// Every 30 s: drop dead connections (no answer to the last ping) and the ones whose ticket ran out.
const sweep = setInterval(() => {
  const now = Date.now()
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue }
    if (ws.sub && ws.sub.expires <= now) { ws.close(4000, 'ticket expired'); continue }
    ws.alive = false; ws.ping()
  }
}, 30_000)
sweep.unref()

http.listen(PORT, HOST, () => console.log(`LazeePH live updates on ${HOST}:${PORT}`))
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { wss.clients.forEach((ws) => ws.close(1001, 'restarting')); http.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref() })
