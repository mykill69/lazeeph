// LOCAL TEST BUILDS ONLY. Writes the laptop's current addresses into .env.native.local / .env.partner.local,
// so the test app can find XAMPP on whatever network the laptop is on. The app tries them all at start-up
// (and when the connection drops) and keeps the first that answers. Store builds never run this.
//   node scripts/local-ip.mjs
import { networkInterfaces } from 'node:os'
import { writeFileSync } from 'node:fs'

const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
const isVirtual = (name) => /vEthernet|VirtualBox|VMware|WSL|Hyper-V|Loopback|Docker|Tailscale|ZeroTier/i.test(name)
const ips = []
for (const [name, list] of Object.entries(networkInterfaces())) {
  if (isVirtual(name)) continue
  for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && isPrivate(a.address)) ips.push(a.address)
}
// Windows "Mobile hotspot" always gives the laptop 192.168.137.1: kept so the app works on the laptop's hotspot
// even when it was built on another network.
if (!ips.includes('192.168.137.1')) ips.push('192.168.137.1')
// An Android emulator on this laptop always reaches the laptop at 10.0.2.2, whatever the network.
ips.push('10.0.2.2')

const urls = ips.map((ip) => `http://${ip}/klik/api/v1`)
const body = `# Written by scripts/local-ip.mjs for the LOCAL TEST build. Do not edit: it is rewritten on every local build.
VITE_API_BASE=${urls[0]}
VITE_API_CANDIDATES=${urls.join(',')}
`
for (const f of ['.env.native.local', '.env.partner.local']) writeFileSync(f, body)
console.log(`Test apps will look for the laptop at: ${ips.join(', ')}`)
