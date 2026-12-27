export type NameParts = { first: string; mi: string; last: string }

/** Ready to send: first and last at least 2 characters; the middle initial is optional. */
export const nameReady = (n: NameParts) => n.first.trim().length >= 2 && n.last.trim().length >= 2
export const nameBody = (n: NameParts) => ({ first_name: n.first.trim(), middle_initial: n.mi.trim() || null, last_name: n.last.trim() })
/** Start values from an account: its saved parts, or (older accounts) the full name split at the last word. */
export function nameFrom(me: { name?: string | null; first_name?: string | null; middle_initial?: string | null; last_name?: string | null }): NameParts {
  if (me.first_name || me.last_name) return { first: me.first_name ?? '', mi: me.middle_initial ?? '', last: me.last_name ?? '' }
  const p = (me.name ?? '').trim().split(/\s+/).filter(Boolean)
  return p.length > 1 ? { first: p.slice(0, -1).join(' '), mi: '', last: p[p.length - 1] } : { first: p[0] ?? '', mi: '', last: '' }
}

/** First name, then middle initial (optional, one letter) and last name side by side. */
export default function NameFields({ value, onChange, idPrefix, autoFocus }: { value: NameParts; onChange: (n: NameParts) => void; idPrefix: string; autoFocus?: boolean }) {
  const set = (k: keyof NameParts) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value })
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={`${idPrefix}-first`} className="label">First name</label>
        <input id={`${idPrefix}-first`} className="field" autoComplete="given-name" placeholder="Maria Clara" value={value.first} onChange={set('first')} required minLength={2} maxLength={40} autoFocus={autoFocus} />
      </div>
      <div className="grid grid-cols-[96px_1fr] gap-3">
        <div>
          <label htmlFor={`${idPrefix}-mi`} className="label">M.I. <span className="font-normal text-ink-3">(optional)</span></label>
          <input id={`${idPrefix}-mi`} className="field text-center uppercase" autoComplete="additional-name" placeholder="R" aria-describedby={`${idPrefix}-mi-hint`} maxLength={1}
            value={value.mi} onChange={(e) => onChange({ ...value, mi: e.target.value.replace(/[^\p{L}]/gu, '').slice(0, 1).toUpperCase() })} />
          <span id={`${idPrefix}-mi-hint`} className="sr-only">Middle initial, one letter</span>
        </div>
        <div>
          <label htmlFor={`${idPrefix}-last`} className="label">Last name</label>
          <input id={`${idPrefix}-last`} className="field" autoComplete="family-name" placeholder="Lim" value={value.last} onChange={set('last')} required minLength={2} maxLength={40} />
        </div>
      </div>
    </div>
  )
}
