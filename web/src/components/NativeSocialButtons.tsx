import { useState } from 'react'
import { nativeSignIn, type SocialProvider } from '../lib/native'
import { Spinner } from './ui'

const AppleLogo = () => (
  <svg width="17" height="20" viewBox="0 0 17 20" aria-hidden fill="currentColor">
    <path d="M14.07 10.62c-.02-2.13 1.74-3.16 1.82-3.21-1-1.45-2.54-1.65-3.08-1.67-1.31-.13-2.56.77-3.22.77-.67 0-1.69-.75-2.78-.73-1.43.02-2.75.83-3.48 2.11-1.49 2.58-.38 6.39 1.07 8.48.71 1.02 1.55 2.17 2.65 2.13 1.07-.04 1.47-.69 2.76-.69 1.29 0 1.65.69 2.78.67 1.15-.02 1.87-1.04 2.57-2.07.81-1.18 1.14-2.33 1.16-2.39-.03-.01-2.22-.85-2.25-3.4zM11.96 4.36c.59-.71.98-1.7.87-2.69-.84.03-1.86.56-2.47 1.27-.54.63-1.02 1.64-.89 2.61.94.07 1.9-.48 2.49-1.19z" />
  </svg>
)

const NAME: Record<SocialProvider, string> = { google: 'Google', apple: 'Apple', facebook: 'Facebook' }

const FacebookLogo = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden fill="currentColor">
    <path d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.25h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z" />
  </svg>
)

const GoogleLogo = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 0 1 9.5 24c0-1.59.28-3.14.76-4.59l-7.98-6.19A23.94 23.94 0 0 0 0 24c0 3.87.92 7.53 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
)

/**
 * Store apps only: the phone's own Google and Apple sign-in sheets (Google blocks its web sign-in inside apps).
 * Apple first and no smaller than Google, as Apple's guidelines ask.
 */
export default function NativeSocialButtons({ providers, onToken, onError }: {
  providers: SocialProvider[]
  onToken: (provider: SocialProvider, idToken: string) => void
  onError: (message: string) => void
}) {
  const [busy, setBusy] = useState<null | SocialProvider>(null)
  const go = async (p: SocialProvider) => {
    setBusy(p)
    try {
      const token = await nativeSignIn(p)
      if (token) onToken(p, token)
    } catch {
      onError(`${NAME[p]} sign-in did not finish. Try again, or use your mobile number.`)
    } finally { setBusy(null) }
  }
  const ordered = [...providers].sort((a) => (a === 'apple' ? -1 : 1))
  return (
    <div className="space-y-3">
      {ordered.map((p) => p === 'facebook' ? (
        <button key={p} type="button" onClick={() => go('facebook')} disabled={!!busy}
          className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-[#1877F2] text-[16px] font-semibold text-white active:opacity-80 disabled:opacity-60">
          {busy === 'facebook' ? <Spinner /> : <FacebookLogo />}Continue with Facebook
        </button>
      ) : p === 'apple' ? (
        <button key={p} type="button" onClick={() => go('apple')} disabled={!!busy}
          className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-black text-[16px] font-semibold text-white active:opacity-80 disabled:opacity-60">
          {busy === 'apple' ? <Spinner /> : <AppleLogo />}Sign in with Apple
        </button>
      ) : (
        <button key={p} type="button" onClick={() => go('google')} disabled={!!busy}
          className="flex h-12 w-full items-center justify-center gap-3 rounded-full border border-line-2 bg-white text-[16px] font-semibold text-ink active:bg-paper disabled:opacity-60">
          {busy === 'google' ? <Spinner className="h-5 w-5 text-ink-3" /> : <GoogleLogo />}Continue with Google
        </button>
      ))}
    </div>
  )
}
