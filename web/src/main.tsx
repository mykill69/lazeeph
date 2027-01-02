import '@fontsource-variable/nunito'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { findServer, LOCAL_SCAN, serverCandidates } from './lib/api'
import { startNativeShell } from './lib/native'
import './index.css'
import { watchKeyboard } from './lib/keyboard'
import './lib/theme'   // light/dark classes before the first frame

// A new version went live while this tab was open, so the old page files it asks for are gone: reload once to get
// the new ones (the flag stops a loop if the server itself is down).
const UPDATED = 'lazee.reloaded-for-update'
window.addEventListener('vite:preloadError', (e) => {
  if (sessionStorage.getItem(UPDATED)) return
  sessionStorage.setItem(UPDATED, '1')
  e.preventDefault()
  window.location.reload()
})
setTimeout(() => sessionStorage.removeItem(UPDATED), 15000)

watchKeyboard()
const root = createRoot(document.getElementById('root')!)
const start = () => {
  root.render(<StrictMode><App /></StrictMode>)
  // The server marks dark pages boot-night for the loading screen; that rule also sets the page's text colour, so it
  // must go once the app is drawn (otherwise moving from /admin to the home page left headings cream on white).
  requestAnimationFrame(() => document.documentElement.classList.remove('boot-night', 'boot-light'))
}

/** LOCAL TEST BUILDS ONLY: shown when none of the laptop's known addresses answered. */
function FindLaptop() {
  const [ip, setIp] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const tried = serverCandidates().map((u) => u.replace(/^http:\/\/|\/klik\/api\/v1$/g, ''))
  const retry = async () => {
    setBusy(true)
    const typed = ip.trim() ? `http://${ip.trim()}/klik/api/v1` : undefined
    if (await findServer(typed)) start()
    else { setFailed(true); setBusy(false) }
  }
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-paper text-ink">
      <div className="w-full max-w-sm space-y-4">
        <h1 className="text-xl font-semibold">Can't reach the laptop</h1>
        <p className="text-sm text-ink-3">
          Test build. Put the phone on the same Wi-Fi as the laptop, or on the laptop's hotspot, and check XAMPP is running.
          Tried: {tried.join(', ')}.
        </p>
        <label className="block text-sm">
          Laptop address (from <code>ipconfig</code>, optional)
          <input value={ip} onChange={(e) => setIp(e.target.value)} inputMode="decimal" placeholder="192.168.1.5"
            className="field mt-1" />
        </label>
        {failed && <p className="text-sm text-red-600">Still no answer.</p>}
        <button onClick={retry} disabled={busy} className="btn-primary w-full">
          {busy ? 'Looking...' : 'Try again'}
        </button>
      </div>
    </div>
  )
}

if (LOCAL_SCAN) findServer().then((ok) => (ok ? start() : root.render(<FindLaptop />)))
else start()
startNativeShell()
