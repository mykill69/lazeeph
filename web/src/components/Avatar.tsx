import { useEffect, useState } from 'react'
import { privateImage, type Scope } from '../lib/api'
import { initials } from '../lib/format'

// One object URL per picture version, shared by every avatar on screen (Home header, Account).
const cache = new Map<string, Promise<string>>()

/** The signed-in user's picture as an object URL, or null (none yet, still loading, or failed). */
export function useAvatarUrl(version: number | null | undefined, scope: Scope): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!version) { setUrl(null); return }
    const k = `${scope}:${version}`
    if (!cache.has(k)) cache.set(k, privateImage(`/me/avatar?v=${version}`, scope).catch((e) => { cache.delete(k); throw e }))
    let live = true
    cache.get(k)!.then((u) => live && setUrl(u)).catch(() => live && setUrl(null))
    return () => { live = false }
  }, [version, scope])
  return url
}

/** A round picture, or the initials when there is none. `preview` shows a just-picked photo while it uploads. */
export function Avatar({ name, version, scope, preview, className = '' }: { name: string | null; version?: number | null; scope: Scope; preview?: string | null; className?: string }) {
  const url = useAvatarUrl(version, scope)
  const src = preview ?? url
  return src
    ? <img src={src} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />
    : <span className={`grid shrink-0 place-items-center rounded-full font-bold ${className}`}>{initials(name)}</span>
}

/**
 * Shrink a picked photo before upload (long side 1024 px, JPEG). Phones make 5-12 MB photos; this keeps uploads quick on
 * mobile data. The server re-encodes again and drops all camera/GPS data either way.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file)
    const s = Math.min(1, 1024 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close?.()
    return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', 0.88))
  } catch {
    return file // old WebView: send the original, the server handles it
  }
}
