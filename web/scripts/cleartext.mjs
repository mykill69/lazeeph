// Plain http in the Android apps: ON only for the local test builds (XAMPP on the laptop has no https),
// OFF for store builds. Capacitor turns it on for a local sync and never turns it off again, so we set it every time.
//   node scripts/cleartext.mjs on|off android|android-partner
import { writeFileSync } from 'node:fs'

const [mode, dir] = process.argv.slice(2)
if (!['on', 'off'].includes(mode) || !['android', 'android-partner'].includes(dir)) {
  console.error('usage: node scripts/cleartext.mjs on|off android|android-partner')
  process.exit(1)
}
const xml = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <!-- Set by scripts/cleartext.mjs: ${mode === 'on' ? 'LOCAL TEST BUILD, plain http allowed' : 'store build, https only'} -->
    <base-config cleartextTrafficPermitted="${mode === 'on'}" />
</network-security-config>
`
writeFileSync(`${dir}/app/src/main/res/xml/network_security_config.xml`, xml)
console.log(`${dir}: plain http ${mode === 'on' ? 'allowed (local test build)' : 'blocked (store build)'}`)
