import { useEffect, useState } from 'react'
import { registerPlugin } from '@capacitor/core'
import { appVariant, isNative, nativePlatform } from './native'

/**
 * Light / dark switch, saved on this phone or browser.
 *  auto:  the passenger app, store app and website follow the phone's setting; the partner apps and the console stay
 *         dark (their calm night design).
 *  light: everything light.   dark: everything dark.
 * Applied as classes on <html> before the first frame (index.css holds the colours).
 */
export type ThemePref = 'auto' | 'light' | 'dark'
const KEY = 'lazee.theme'
const mq = window.matchMedia('(prefers-color-scheme: dark)')
/** Native (both Android apps): the colour behind the app, seen around it on phones with an older WebView. */
const WindowColor = registerPlugin<{ set(o: { color: string }): Promise<void> }>('WindowColor')

export function themePref(): ThemePref {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' ? v : 'auto'
}

function resolved(p = themePref()) {
  return { lightDark: p === 'dark' || (p === 'auto' && mq.matches), nightLight: p === 'light' }
}

export function applyTheme() {
  const r = resolved()
  const html = document.documentElement
  html.classList.toggle('theme-dark', r.lightDark)
  html.classList.toggle('theme-light', r.nightLight)
  window.dispatchEvent(new CustomEvent('lazee:theme'))
  if (isNative && nativePlatform === 'android') {
    const dark = appVariant === 'partner' ? !r.nightLight : r.lightDark
    const color = dark ? '#16100C' : '#FBF6EF'
    import('@capacitor/status-bar').then(({ StatusBar, Style }) => {
      StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})   // Style.Dark = light icons
      StatusBar.setBackgroundColor({ color }).catch(() => {})
    }).catch(() => {})
    WindowColor.set({ color }).catch(() => {})   // older app builds don't have it: ignore
  }
}

export function setThemePref(p: ThemePref) {
  if (p === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p)
  applyTheme()
}

/** The current choice and what it means for this screen. */
export function useTheme() {
  const [, bump] = useState(0)
  useEffect(() => {
    const on = () => bump((n) => n + 1)
    window.addEventListener('lazee:theme', on)
    return () => window.removeEventListener('lazee:theme', on)
  }, [])
  return { pref: themePref(), ...resolved(), set: setThemePref }
}

mq.addEventListener?.('change', () => { if (themePref() === 'auto') applyTheme() })
applyTheme()
