// A shopping list as bullet rows: one item per row, easy to read for the customer and the rider.
// The value is still plain text with one item per line (what the server and older orders keep), so nothing
// else changes: this only edits and shows it as rows.
import { useEffect, useRef, useState } from 'react'
import { IconPlus, IconX } from './icons'

/** The items of a list: one per line, bullets and blank lines removed. */
export const itemLines = (text?: string | null) =>
  (text ?? '').split('\n').map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').trim()).filter(Boolean)

/** Read-only: the list as bullet rows. */
export function BulletLines({ text, className = '', dark = false, empty = 'Nothing here' }: { text?: string | null; className?: string; dark?: boolean; empty?: string }) {
  const rows = itemLines(text)
  if (!rows.length) return <p className={`t-body ${dark ? 'text-night-mute' : 'text-ink-3'} ${className}`}>{empty}</p>
  return (
    <ul className={`space-y-1 ${className}`}>
      {rows.map((r, i) => (
        <li key={i} className="flex gap-2.5 t-body leading-snug">
          <span className={`mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full ${dark ? 'bg-night-mute' : 'bg-ink-3'}`} aria-hidden />
          <span className="min-w-0 break-words">{r}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Edit a list as rows. Enter adds a row below, Backspace on an empty row removes it, a pasted block of lines
 * becomes one row each. `max` caps the whole text (the server's limit).
 */
export default function ItemRows({ id, value, onChange, placeholder = 'e.g. 2 pcs chicken with rice', max = 1000, autoFocus = false, label, accent = 'text-brand-700' }: {
  id: string; value: string; onChange: (v: string) => void; placeholder?: string; max?: number; autoFocus?: boolean; label?: string
  /** Text colour of the Add item button, so it matches the screen it sits on. */
  accent?: string
}) {
  const rows = value === '' ? [''] : value.split('\n')
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const [focus, setFocus] = useState<number | null>(autoFocus ? 0 : null)
  useEffect(() => { if (focus != null) { refs.current[focus]?.focus(); setFocus(null) } }, [focus, value])

  const set = (next: string[]) => {
    const text = next.join('\n')
    onChange(text.length > max ? text.slice(0, max) : text)
  }
  const edit = (i: number, v: string) => {
    // Pasting several lines: each becomes its own row.
    if (v.includes('\n')) {
      const parts = v.split(/\r?\n/).map((p) => p.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, ''))
      set([...rows.slice(0, i), ...parts, ...rows.slice(i + 1)])
      setFocus(i + parts.length - 1)
      return
    }
    set(rows.map((r, j) => (j === i ? v : r)))
  }
  const add = (after: number) => { set([...rows.slice(0, after + 1), '', ...rows.slice(after + 1)]); setFocus(after + 1) }
  const remove = (i: number) => {
    const next = rows.filter((_, j) => j !== i)
    set(next.length ? next : [''])
    setFocus(Math.max(0, i - 1))
  }

  return (
    <div role="group" aria-label={label ?? 'Items to buy'} className="overflow-hidden rounded-2xl border border-line-2 bg-white focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/15">
      <ul className="divide-y divide-line">
        {rows.map((r, i) => (
          <li key={i} className="flex min-h-[48px] items-center gap-3 pl-4 pr-1">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-3" aria-hidden />
            <label htmlFor={`${id}-${i}`} className="sr-only">Item {i + 1}</label>
            <input id={`${id}-${i}`} ref={(el) => { refs.current[i] = el }} value={r} placeholder={i === 0 ? placeholder : 'Another item'} enterKeyHint="next"
              className="min-w-0 flex-1 bg-transparent py-3 t-body text-ink placeholder:text-ink-4 focus:outline-none"
              onChange={(e) => edit(i, e.target.value)}
              onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t.includes('\n')) { e.preventDefault(); edit(i, r + t) } }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); if (r.trim()) add(i) }
                else if (e.key === 'Backspace' && r === '' && rows.length > 1) { e.preventDefault(); remove(i) }
              }} />
            {(r !== '' || rows.length > 1) && (
              <button type="button" className="tap-44 relative grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-paper hover:text-ink" onClick={() => remove(i)} aria-label={`Remove ${r || 'this row'}`}><IconX size={16} /></button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={`flex min-h-[48px] w-full items-center gap-2 border-t border-line px-4 text-left text-sm font-semibold ${accent} hover:bg-paper disabled:text-ink-4`}
        disabled={rows[rows.length - 1].trim() === ''} onClick={() => add(rows.length - 1)}>
        <IconPlus size={18} />Add item
      </button>
    </div>
  )
}
