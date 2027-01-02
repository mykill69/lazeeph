import { useEffect, useState } from 'react'
import { IconCheck, IconMore } from './icons'

/** Things to read while the application is checked (rotates every few seconds). */
const TIPS = [
  'Keep your phone charged and your data on when you go online.',
  'Pabakal: always ask for a receipt. Customers pay back what the receipt says.',
  'Padala: take a photo of the parcel at pickup. It protects you if there is a dispute.',
  'Customers rate every job. Friendly riders get more repeat customers.',
  'Wear your helmet. Safety first, every ride.',
  'Check the drop-off pin before you leave the store, and message the customer if it looks wrong.',
]

/** Waiting for approval: a rider on a moving road, the review steps, and rotating tips. */
export default function WaitingRide() {
  const [tip, setTip] = useState(0)
  useEffect(() => { const t = setInterval(() => setTip((i) => (i + 1) % TIPS.length), 6000); return () => clearInterval(t) }, [])
  const steps = [
    { label: 'Submitted', state: 'done' },
    { label: 'Checking your documents', state: 'now' },
    { label: 'Approved', state: 'next' },
  ] as const

  return (
    <div className="space-y-6">
      <div className="wait-scene relative mx-auto h-36 w-full max-w-xs overflow-hidden rounded-3xl bg-white/5" aria-hidden="true">
        <div className="wait-city absolute inset-x-0 bottom-10 flex items-end gap-2 opacity-30">
          {[34, 52, 26, 60, 40, 30, 56, 38, 48, 28, 34, 52, 26, 60, 40, 30, 56, 38, 48, 28].map((h, i) => (
            <span key={i} className="w-6 shrink-0 rounded-t bg-white/40" style={{ height: h }} />
          ))}
        </div>
        <div className="absolute inset-x-0 bottom-0 h-10 bg-white/10" />
        <div className="wait-lane absolute inset-x-0 bottom-[18px] h-1" />
        <svg className="wait-bike absolute bottom-6 left-1/2 -ml-10" width="80" height="56" viewBox="0 0 80 56" fill="none">
          <g className="wait-wheel" style={{ transformOrigin: '16px 44px' }}><circle cx="16" cy="44" r="10" stroke="currentColor" strokeWidth="4" /><path d="M16 36v16M8 44h16" stroke="currentColor" strokeWidth="2" /></g>
          <g className="wait-wheel" style={{ transformOrigin: '64px 44px' }}><circle cx="64" cy="44" r="10" stroke="currentColor" strokeWidth="4" /><path d="M64 36v16M56 44h16" stroke="currentColor" strokeWidth="2" /></g>
          <path d="M16 44l14-14h18l16 14" stroke="#EE6A12" strokeWidth="5" strokeLinejoin="round" />
          <rect x="22" y="16" width="16" height="14" rx="3" fill="#f59e0b" />
          <circle cx="46" cy="10" r="7" fill="#EE6A12" />
          <path d="M44 18l-4 12h10l4 4" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>

      <ol className="mx-auto max-w-xs space-y-3 text-left">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center gap-3">
            <span className={`relative grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${
              s.state === 'done' ? 'bg-emerald-500 text-white' : s.state === 'now' ? 'bg-amber-400 text-night' : 'bg-white/10 text-night-mute'}`}>
              {s.state === 'done' ? <IconCheck size={16} strokeWidth={2} /> : s.state === 'now' ? <IconMore size={16} className="relative" /> : null}
              {s.state === 'now' && <span className="wait-pulse absolute inset-0 rounded-full bg-amber-400" />}
            </span>
            <span className={s.state === 'next' ? 'text-night-mute' : 'font-semibold'}>{s.label}</span>
          </li>
        ))}
      </ol>

      <div className="mx-auto max-w-xs rounded-2xl bg-white/5 p-4 text-left" aria-live="polite">
        <p className="text-xs font-semibold uppercase tracking-wide text-amber-300">While you wait</p>
        <p key={tip} className="wait-tip mt-1 text-sm">{TIPS[tip]}</p>
        <div className="mt-3 flex gap-1">{TIPS.map((_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${i === tip ? 'bg-amber-300' : 'bg-white/10'}`} />)}</div>
      </div>
    </div>
  )
}
