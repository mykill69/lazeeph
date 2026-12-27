// Stops a store build that would talk to the laptop or to the placeholder domain.
// Vite also reads .env.<mode>.local, so a forgotten local file would put the laptop's address in a Play Store app.
//   node scripts/store-guard.mjs dist-native|dist-partner
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
// Any plain-http address (a store app allows https only), plus the placeholder domain.
const bad = [/["'`]http:\/\/[^"'`\s]*\/api\/v1/, /http:\/\/(?:192\.168|10\.|172\.(?:1[6-9]|2\d|3[01])\.|127\.|localhost|\[::1\])/, /klik\.example\.ph/]
const files = readdirSync(join(dir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => join(dir, 'assets', f))
for (const f of files) {
  const text = readFileSync(f, 'utf8')
  const hit = bad.find((re) => re.test(text))
  if (hit) {
    console.error(`\nStore build refused: ${f} contains ${text.match(hit)[0]}.`)
    console.error('Set the live server in .env.native / .env.partner and rename .env.native.local / .env.partner.local while building for the store.\n')
    process.exit(1)
  }
}
console.log(`${dir}: API address OK for a store build`)
