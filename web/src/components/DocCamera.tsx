import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconCamera } from './icons'
import { useBackClose } from '../lib/back'

/**
 * Takes a document photo with the phone's back camera, inside the app. There is no gallery or file picker on purpose:
 * an old, edited or borrowed picture can't be used, only the document in front of the rider now.
 * shape: 'card' (licence, landscape guide) or 'page' (OR / CR, portrait guide).
 */
export function DocCamera({ title, hint, shape, onDone, onClose }: {
  title: string; hint: string; shape: 'card' | 'page'; onDone: (f: File) => void; onClose: () => void
}) {
  useBackClose(true, onClose)
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  const gone = useRef(false)
  const start = async () => {
    setErr(null); setReady(false)
    let s: MediaStream | null = null
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
      // Closed while the camera was starting: turn it straight off again.
      if (gone.current || !video.current) { s.getTracks().forEach((t) => t.stop()); return }
      stream.current = s
      const v = video.current
      v.srcObject = stream.current
      await v.play()
      setReady(true)
    } catch (e: any) {
      if (s && s !== stream.current) s.getTracks().forEach((t) => t.stop())
      if (gone.current) return
      setErr(e?.name === 'NotAllowedError' ? 'Allow the camera to take the photo.' : 'The camera could not start. Close other apps that use it and try again.')
    }
  }
  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null }
  useEffect(() => { gone.current = false; start(); return () => { gone.current = true; stop() } }, [])
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])

  const take = () => {
    const v = video.current!
    const c = document.createElement('canvas')
    const scale = Math.min(1, 2400 / Math.max(v.videoWidth, v.videoHeight))   // sharp enough to read, small enough to send
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale)
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    c.toBlob((b) => {
      if (!b) { setErr('The photo could not be taken. Try again.'); return }
      stop()
      setShot({ file: new File([b], `${shape}-${Date.now()}.jpg`, { type: 'image/jpeg' }), url: URL.createObjectURL(b) })
    }, 'image/jpeg', 0.9)
  }
  const retake = () => { setShot(null); start() }
  const guide = shape === 'card' ? 'aspect-[1.586] w-[88%]' : 'aspect-[0.75] h-[78%]'

  return createPortal(
    <div className="fixed inset-0 z-[200] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex items-center justify-between px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <div><p className="font-semibold">{title}</p><p className="text-xs text-white/70">{hint}</p></div>
        <button type="button" className="rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-white/10" onClick={() => { stop(); onClose() }}>Cancel</button>
      </div>
      <div className="relative flex-1 overflow-hidden">
        {shot
          ? <img src={shot.url} alt="" decoding="async" className="absolute inset-0 h-full w-full object-contain" />
          : <video ref={video} playsInline muted className="absolute inset-0 h-full w-full object-cover" />}
        {!shot && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className={`${guide} rounded-2xl border-2 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,.45)]`} />
          </div>
        )}
        {err && <p className="absolute inset-x-4 top-4 rounded-xl bg-red-500/90 px-3 py-2 text-sm">{err}</p>}
      </div>
      <div className="flex items-center justify-center gap-4 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
        {shot ? <>
          <button type="button" className="flex-1 rounded-xl border border-white/30 py-3 font-semibold" onClick={retake}>Retake</button>
          <button type="button" className="keep-white flex-1 rounded-xl bg-white py-3 font-semibold text-black" onClick={() => onDone(shot.file)}>Use photo</button>
        </> : err ? (
          <button type="button" className="keep-white rounded-xl bg-white px-6 py-3 font-semibold text-black" onClick={start}>Try again</button>
        ) : (
          <button type="button" aria-label="Take photo" disabled={!ready} onClick={take}
            className="grid h-[72px] w-[72px] place-items-center rounded-full border-4 border-white disabled:opacity-40"><span className="h-14 w-14 rounded-full bg-white" /></button>
        )}
      </div>
    </div>, document.body)
}

/** A document photo field: shows the photo taken, and opens the in-app camera (never the gallery). */
export function DocPhoto({ label, hint, shape, file, onPick, dark = true }: {
  label: string; hint: string; shape: 'card' | 'page'; file: File | null; onPick: (f: File) => void; dark?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { if (!file) { setUrl(null); return } const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) }, [file])
  const box = dark ? 'border-night-line bg-night-2 text-night-mute' : 'border-line bg-paper text-ink-3'
  return (
    <div>
      <span className={`mb-1 block text-xs ${dark ? 'text-night-mute' : 'text-ink-3'}`}>{label}</span>
      <button type="button" onClick={() => setOpen(true)} className={`relative grid w-full place-items-center overflow-hidden rounded-xl border border-dashed text-center text-sm ${box} ${shape === 'card' ? 'aspect-[1.586]' : 'aspect-[3/4]'}`}>
        {url ? <><img src={url} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" /><span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">Retake</span></> : <span className="flex flex-col items-center gap-2"><IconCamera size={24} />Take photo</span>}
      </button>
      {open && <DocCamera title={label} hint={hint} shape={shape} onClose={() => setOpen(false)} onDone={(f) => { onPick(f); setOpen(false) }} />}
    </div>
  )
}
