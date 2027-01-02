import { lazy, Suspense, useState } from 'react'
import { Modal, Spinner } from './ui'
import { IconChevronRight, IconFile, IconShield } from './icons'

/**
 * The legal documents in a sheet, for screens that must not navigate away (sign-up forms, Account).
 * The text itself lives in pages/Legal.tsx and is loaded only when a sheet opens, so it never grows the main bundle.
 */
export type LegalKey = 'terms' | 'privacy' | 'eula'
export const LEGAL_LABELS: Record<LegalKey, string> = { terms: 'Terms of Service', privacy: 'Privacy Policy', eula: 'End User License Agreement' }

const LegalDoc = lazy(() => import('../pages/Legal').then((m) => ({ default: m.LegalDoc })))

export function LegalSheet({ doc, onClose }: { doc: LegalKey | null; onClose: () => void }) {
  return (
    <Modal open={doc !== null} onClose={onClose} title={doc ? LEGAL_LABELS[doc] : ''}>
      {doc && (
        <div className="rounded-2xl bg-white">
          <Suspense fallback={<div className="grid place-items-center py-10 text-ink-3"><Spinner /></div>}>
            <LegalDoc doc={doc} hideTitle />
          </Suspense>
        </div>
      )}
      <button type="button" className="btn-brand mt-5 w-full" onClick={onClose}>Close</button>
    </Modal>
  )
}

/** A link-styled button that opens one document in a sheet. */
export function LegalLink({ doc, className, children }: { doc: LegalKey; className?: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className ?? 'font-semibold text-brand underline-offset-2 hover:underline'} onClick={() => setOpen(true)}>{children ?? LEGAL_LABELS[doc]}</button>
      <LegalSheet doc={open ? doc : null} onClose={() => setOpen(false)} />
    </>
  )
}

/** The three documents as list rows (Account screens). */
export function LegalRows({ onOpen }: { onOpen: (d: LegalKey) => void }) {
  const rows: [LegalKey, React.ReactNode, string][] = [
    ['terms', <IconFile key="t" size={20} />, 'Rules for using LazeePH'],
    ['privacy', <IconShield key="p" size={20} />, 'What data we keep and your rights'],
    ['eula', <IconFile key="e" size={20} />, 'Licence to use the app'],
  ]
  return (
    <>
      {rows.map(([k, icon, sub], i) => (
        <div key={k}>
          {i > 0 && <div className="mx-4 border-t border-line" />}
          <button type="button" className="row-btn" onClick={() => onOpen(k)}>
            <span className="icon-tile bg-paper text-ink-2">{icon}</span>
            <span className="min-w-0 flex-1"><span className="block font-semibold">{LEGAL_LABELS[k]}</span><span className="block truncate text-sm text-ink-3">{sub}</span></span>
            <IconChevronRight size={18} className="shrink-0 text-ink-4" />
          </button>
        </div>
      ))}
    </>
  )
}
