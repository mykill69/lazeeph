import { useEffect, useRef, useState } from 'react'

type Gsi = { accounts: { id: { initialize: (o: object) => void; renderButton: (el: HTMLElement, o: object) => void } } }
declare global { interface Window { google?: Gsi } }

let loading: Promise<void> | null = null
/** Google Identity Services, loaded once and only on the sign-in screen. */
function loadGsi(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve()
  loading ??= new Promise((ok, fail) => {
    const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true, defer: true })
    s.onload = () => ok(); s.onerror = () => { loading = null; fail(new Error('Google sign-in could not load.')) }
    document.head.appendChild(s)
  })
  return loading
}

/**
 * Google's own "Continue with Google" button (their rules require their button and wording).
 * Gives back an ID token; the server checks it. Nothing about the person is read here.
 */
export default function GoogleButton({ clientId, onCredential }: { clientId: string; onCredential: (credential: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const cb = useRef(onCredential)
  cb.current = onCredential
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    loadGsi().then(() => {
      if (!alive || !box.current || !window.google) return
      window.google.accounts.id.initialize({ client_id: clientId, callback: (r: { credential: string }) => cb.current(r.credential), ux_mode: 'popup', auto_select: false, itp_support: true })
      window.google.accounts.id.renderButton(box.current, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', logo_alignment: 'center', locale: 'en', width: Math.min(box.current.offsetWidth || 320, 400) })
    }).catch(() => alive && setFailed(true))
    return () => { alive = false }
  }, [clientId])
  if (failed) return <p className="text-center text-xs text-ink-3">Google sign-in is unavailable right now. Use your mobile number.</p>
  return <div ref={box} className="flex min-h-[44px] w-full justify-center" />
}
