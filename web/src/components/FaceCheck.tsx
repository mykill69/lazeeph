import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { CONSENT_VERSION, FacePrivacyNotice } from './PrivacyNotice'
import { IconArrowLeft, IconArrowRight, IconCrosshair } from './icons'

type Step = 'center' | 'left' | 'right'
const SAY: Record<Step, { text: string; arrow: React.ReactNode }> = {
  center: { text: 'Look straight at the camera', arrow: <IconCrosshair size={48} /> },
  left: { text: 'Turn your head to your LEFT', arrow: <IconArrowLeft size={48} /> },
  right: { text: 'Turn your head to your RIGHT', arrow: <IconArrowRight size={48} /> },
}
const TICKS = 72                      // ticks around the camera circle
const STEP_MS = 3500                  // time for each move (shown as the ring filling up)
const SHOTS_AT = [1400, 2300, 3200]   // three pictures per move, so a slow turn is still caught
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const ico = (d: string) => <svg viewBox="0 0 32 32" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
/** Things that hide the face, shown crossed out before the check. */
const REMOVE: [string, React.ReactNode][] = [
  ['Glasses / sunglasses', ico('M4 14h24M7 14a4 4 0 1 0 8 0M17 14a4 4 0 1 0 8 0')],
  ['Face mask', ico('M6 12c6-3 14-3 20 0v6c-6 5-14 5-20 0zM6 13H3M26 13h3')],
  ['Cap, hat or helmet', ico('M6 20a10 10 0 0 1 20 0zM26 20h4')],
  ['Hood or hair over the face', ico('M8 26V14a8 8 0 0 1 16 0v12M12 16h8')],
]

/** A live check that the applicant is a real person and the one on their licence (see backend FaceCheckController). */
export default function FaceCheck({ onPassed, move = false }: { onPassed: () => void; move?: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  // privacy (notice + consent) -> ready (what to remove, light) -> camera -> moving -> sending; failed goes back to "ready".
  const [phase, setPhase] = useState<'privacy' | 'ready' | 'camera' | 'moving' | 'sending' | 'failed'>('privacy')
  const [agree, setAgree] = useState(false)
  const [step, setStep] = useState<Step | null>(null)
  const [progress, setProgress] = useState(0)
  const [stepNo, setStepNo] = useState<[number, number]>([0, 0])
  const [problems, setProblems] = useState<string[]>([])

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null }
  useEffect(() => stop, [])

  const shot = (): Promise<Blob> => new Promise((resolve, reject) => {
    const v = video.current!
    const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale)
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)   // the real (not mirrored) camera picture
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('camera'))), 'image/jpeg', 0.88)
  })

  const run = async () => {
    setProblems([])
    try {
      setPhase('camera')
      await wait(60)   // let the camera view appear
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 960 } }, audio: false })
      video.current!.srcObject = stream.current
      await video.current!.play()
      await wait(1200)   // let the camera adjust to the light
      const { check } = await api<{ check: { id: number; steps: Step[] } }>(move ? '/rider/device/start' : '/rider/face/start', { method: 'POST', scope: 'rider', body: { consent: agree, consent_version: CONSENT_VERSION } })
      setPhase('moving')
      const frames: { step: Step; blob: Blob }[] = []
      for (const [i, s] of check.steps.entries()) {
        setStep(s); setProgress(0); setStepNo([i + 1, check.steps.length])
        const t0 = performance.now()
        const tick = setInterval(() => setProgress(Math.min(1, (performance.now() - t0) / STEP_MS)), 50)
        try {
          for (const at of SHOTS_AT) { await wait(at - (performance.now() - t0)); frames.push({ step: s, blob: await shot() }) }
          await wait(STEP_MS - (performance.now() - t0))
        } finally { clearInterval(tick) }
      }
      stop(); setStep(null); setPhase('sending')
      const f = new FormData()
      f.append('check_id', String(check.id))
      frames.forEach((x, i) => { f.append('steps[]', x.step); f.append('frames[]', x.blob, `f${i}.jpg`) })
      // Emulators can fake the camera; the server refuses them outside a developer laptop.
      f.append('device[virtual]', /sdk_gphone|Android SDK built for|Emulator|generic/i.test(navigator.userAgent) ? '1' : '0')
      f.append('device[platform]', /Android/i.test(navigator.userAgent) ? 'android' : 'web')
      await api('/rider/face/check', { method: 'POST', scope: 'rider', body: f })
      onPassed()
    } catch (e) {
      stop(); setStep(null)
      const err = e as ApiError
      const list = err?.data?.messages as string[] | undefined
      setProblems(list?.length ? list : [err?.name === 'NotAllowedError' ? 'Allow the camera to do the face check.' : err?.message || 'Something went wrong. Try again.'])
      setPhase('failed')
    }
  }

  // 1. Privacy notice and consent, before the camera is opened or its permission asked (Data Privacy Act, RA 10173).
  if (phase === 'privacy') {
    return (
      <div className="mx-auto flex h-full max-w-sm flex-col overflow-y-auto px-6 py-8">
        <p className="eyebrow text-amber-300">Privacy notice</p>
        <h1 className="t-title mt-1">{move ? 'Confirm it’s you on this phone' : 'Before we check your face'}</h1>
        <p className="mt-2 text-sm text-night-mute">
          {move ? 'Your rider account is linked to another phone. A quick face check moves it here and signs the old phone out. ' : ''}
          The face check is only for verifying who you are. Please read how LazeePH handles your data.
        </p>
        <div className="mt-6 rounded-2xl bg-white/5 p-4"><FacePrivacyNotice /></div>
        <label className="mt-6 flex items-start gap-3 rounded-2xl border border-white/15 p-3 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>I have read this notice. I freely agree that LazeePH collects and processes my face pictures and face data for identity verification, as described above.</span>
        </label>
        <button className="btn-night mt-6 w-full" disabled={!agree} onClick={() => setPhase('ready')}>I agree, continue</button>
        <p className="mt-3 text-center text-xs text-night-mute">If you don’t agree, you can’t become a LazeePH rider. Nothing is collected until you agree.</p>
      </div>
    )
  }

  // 2. What to remove and how to stand, then the camera. Also shown again after a failed try, with the reasons.
  if (phase === 'ready' || phase === 'failed') {
    return (
      <div className="mx-auto flex h-full max-w-sm flex-col justify-center overflow-y-auto px-6 py-8">
        <svg className="mx-auto" width="80" height="80" viewBox="0 0 80 80" fill="none" aria-hidden="true">
          <circle cx="40" cy="40" r="38" fill="rgb(59 130 246 / .15)" />
          <ellipse cx="40" cy="38" rx="17" ry="21" stroke="#FFB27A" strokeWidth="3" />
          <circle cx="33" cy="35" r="2.5" fill="#FFB27A" /><circle cx="47" cy="35" r="2.5" fill="#FFB27A" />
          <path d="M33 47c4 4 10 4 14 0" stroke="#FFB27A" strokeWidth="3" strokeLinecap="round" />
          <path d="M14 22V14h8M66 22V14h-8M14 58v8h8M66 58v8h-8" stroke="#fbbf24" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <h1 className="t-title mt-6 text-center">{phase === 'failed' ? 'Let’s try that again' : 'Get ready'}</h1>
        {phase === 'failed'
          ? <ul className="mt-4 space-y-2 rounded-2xl bg-red-500/10 p-4 text-sm text-red-100">{problems.map((p) => <li key={p}>• {p}</li>)}</ul>
          : <p className="mt-2 text-center text-night-mute">Your face must be fully visible. Before you start, please remove:</p>}
        <ul className="mt-6 grid grid-cols-2 gap-2 text-sm" aria-label="Remove before the face check">
          {REMOVE.map(([label, icon]) => (
            <li key={label} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
              <span className="relative grid h-8 w-8 shrink-0 place-items-center text-amber-300" aria-hidden="true">{icon}<svg viewBox="0 0 32 32" className="absolute inset-0"><path d="M5 27L27 5" stroke="#f87171" strokeWidth="2.5" strokeLinecap="round" /></svg></span>
              {label}
            </li>
          ))}
        </ul>
        <ul className="mt-4 space-y-2 text-sm text-night-mute">
          <li>• Find good light. Face a window or a lamp, not a light behind you.</li>
          <li>• Hold the phone at eye level. Only you in the picture, nobody behind you.</li>
          <li>• Look straight, then turn your whole head left and right when asked.</li>
        </ul>
        <button className="btn-night mt-6 w-full" onClick={run}>{phase === 'failed' ? 'Try again' : 'I’m ready, open the camera'}</button>
      </div>
    )
  }

  const s = step ? SAY[step] : null
  // Progress of the whole check (all moves), shown as ticks around the camera circle that turn green one by one.
  const done = phase === 'sending' ? 1 : phase === 'moving' && stepNo[1] ? (stepNo[0] - 1 + progress) / stepNo[1] : 0
  const secondsLeft = Math.max(0, Math.ceil(((1 - progress) * STEP_MS) / 1000))
  return (
    <div className="flex h-full flex-col items-center justify-center gap-8 overflow-hidden bg-night px-6 text-center">
      <div className="min-h-[96px]">
        <p className="text-2xl font-semibold text-white">{phase === 'sending' ? 'Checking your face…' : s ? s.text : 'Get ready…'}</p>
        {s && phase === 'moving' && <p className="mt-2 flex justify-center text-amber-300" aria-hidden="true">{s.arrow}</p>}
      </div>
      {/* A round window on the front camera, ringed by ticks that turn green as the check goes on; all green = done. */}
      <div className="relative aspect-square w-[min(78vw,340px)]">
        <div className="absolute inset-[10%] overflow-hidden rounded-full bg-black">
          {/* Shown like a mirror, so "your left" is on the left of the screen. The pictures sent are not mirrored. */}
          <video ref={video} playsInline muted className="h-full w-full object-cover" style={{ transform: 'scaleX(-1)' }} />
          {phase === 'sending' && <div className="absolute inset-0 grid place-items-center bg-black/60"><span className="h-10 w-10 animate-spin rounded-full border-4 border-white/30 border-t-white" /></div>}
        </div>
        <svg viewBox="0 0 100 100" className="absolute inset-0" role="progressbar" aria-label="Face check progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
          {Array.from({ length: TICKS }, (_, i) => {
            const on = i < Math.round(done * TICKS)
            const a = (i / TICKS) * 2 * Math.PI   // clockwise from the top
            const x = Math.sin(a), y = -Math.cos(a)
            return <line key={i} x1={50 + 42.5 * x} y1={50 + 42.5 * y} x2={50 + (on ? 48.5 : 47) * x} y2={50 + (on ? 48.5 : 47) * y}
              stroke={on ? '#34c759' : 'rgb(255 255 255 / .22)'} strokeWidth="1.3" strokeLinecap="round" style={{ transition: 'stroke .25s, all .25s' }} />
          })}
        </svg>
      </div>
      <div className="min-h-[48px] text-sm text-night-mute" aria-live="polite">
        {phase === 'moving' && stepNo[1] > 0 && <><p className="text-base font-semibold text-white tnum">{secondsLeft}s</p><p>Step {stepNo[0]} of {stepNo[1]}</p></>}
        {phase === 'camera' && <p>Starting the camera…</p>}
      </div>
    </div>
  )
}
