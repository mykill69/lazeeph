import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { WebSocket } from 'ws'
import { verifyTicket } from './ticket.mjs'

const KEY = 'k'.repeat(40)
const b64 = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const ticket = (u, c, e = Math.floor(Date.now() / 1000) + 60, key = KEY) => { const p = b64(JSON.stringify({ u, c, e })); return `${p}.${b64(createHmac('sha256', key).update(p).digest())}` }

test('tickets: good, forged, expired, bad channel', () => {
  assert.deepEqual(verifyTicket(ticket(7, ['user.7']), KEY).channels, ['user.7'])
  assert.equal(verifyTicket(ticket(7, ['user.7'], undefined, 'x'.repeat(40)), KEY), null)
  assert.equal(verifyTicket(ticket(7, ['user.7'], 1), KEY), null)
  assert.equal(verifyTicket(ticket(7, ['user.*']), KEY), null)
  assert.equal(verifyTicket('nonsense', KEY), null)
})

test('only the ticket channels hear a nudge; publish needs the key', async () => {
  const port = 6100 + Math.floor(Math.random() * 500)
  const srv = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, REALTIME_KEY: KEY, REALTIME_PORT: String(port) }, stdio: 'pipe' })
  try {
    await new Promise((r) => srv.stdout.once('data', r))
    const open = (t) => new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); const got = []
      ws.on('message', (m) => { const e = JSON.parse(String(m)); if (e.type === 'ready') resolve({ ws, got }); else got.push(e) })
      ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', ticket: t })))
    })
    const a = await open(ticket(1, ['user.1']))
    const b = await open(ticket(2, ['user.2']))
    const post = (key) => fetch(`http://127.0.0.1:${port}/publish`, { method: 'POST', headers: { 'x-realtime-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ events: [{ channels: ['user.1'], event: { type: 'order', id: 5 } }] }) })
    assert.equal((await post('wrong'.repeat(9))).status, 401)
    assert.equal((await (await post(KEY)).json()).delivered, 1)
    await new Promise((r) => setTimeout(r, 100))
    assert.deepEqual(a.got, [{ type: 'order', id: 5 }])
    assert.deepEqual(b.got, [])
    // A forged ticket is closed.
    const code = await new Promise((resolve) => { const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', ticket: ticket(3, ['user.1'], undefined, 'z'.repeat(40)) }))); ws.on('close', (c) => resolve(c)) })
    assert.equal(code, 4003)
    a.ws.close(); b.ws.close()
  } finally { srv.kill() }
})
