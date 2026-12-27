import '@fontsource-variable/nunito'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { findServer, LOCAL_SCAN, serverCandidates } from './lib/api'
import { startNativeShell } from './lib/native'
import './index.css'
import './lib/theme'   // light/dark classes before the first frame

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
    <div className="keep-white min-h-screen flex items-center justify-center p-6 bg-white text-slate-900">
      <div className="w-full max-w-sm space-y-4">
        <h1 className="text-xl font-semibold">Can't reach the laptop</h1>
        <p className="text-sm text-slate-600">
          Test build. Put the phone on the same Wi-Fi as the laptop, or on the laptop's hotspot, and check XAMPP is running.
          Tried: {tried.join(', ')}.
        </p>
        <label className="block text-sm">
          Laptop address (from <code>ipconfig</code>, optional)
          <input value={ip} onChange={(e) => setIp(e.target.value)} inputMode="decimal" placeholder="192.168.1.5"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        {failed && <p className="text-sm text-red-600">Still no answer.</p>}
        <button onClick={retry} disabled={busy} className="w-full rounded-lg bg-slate-900 text-white py-2.5 font-medium disabled:opacity-60">
          {busy ? 'Looking...' : 'Try again'}
        </button>
      </div>
    </div>
  )
}

if (LOCAL_SCAN) findServer().then((ok) => (ok ? start() : root.render(<FindLaptop />)))
else start()
startNativeShell()
