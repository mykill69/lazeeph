import { registerPlugin } from '@capacitor/core'
import { useEffect } from 'react'
import { nativePlatform } from './native'

/**
 * Android only: the "LazeePH is on" notification (KeepAliveService.java). While it shows, Android doesn't freeze the
 * app in the background, so ride requests and order updates still arrive as phone banners after switching apps.
 * Turned on only while it matters (online, on a job, store open, active ride or order); off otherwise, so it never
 * drains the battery for nothing. A fully closed app gets nothing until Firebase push is set up.
 */
const KeepAlive = registerPlugin<{ start(o: { title: string; text: string }): Promise<void>; stop(): Promise<void> }>('KeepAlive')

let owner: string | null = null   // one notification for the whole app; the last screen that asked owns it

export function useKeepAlive(on: boolean, title: string, text: string) {
  useEffect(() => {
    if (nativePlatform !== 'android' || !on) return
    const me = `${title}|${text}|${Math.random()}`
    owner = me
    // Android only lets it start while the app is on screen: if that failed, try again when the user is back.
    const start = () => { if (owner === me && !document.hidden) KeepAlive.start({ title, text }).catch(() => {}) }
    start()
    document.addEventListener('visibilitychange', start)
    return () => {
      document.removeEventListener('visibilitychange', start)
      if (owner === me) { owner = null; KeepAlive.stop().catch(() => {}) }
    }
  }, [on, title, text])
}
