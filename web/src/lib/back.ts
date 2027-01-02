// Android's back button (and the browser's) should close the sheet on top, not change the page under it.
// Each open sheet adds one history entry with the same URL; back pops it, and we close that sheet only.
// A sheet closed another way (Close, a tap outside, saving) takes its entry back off, unless the app
// already moved on to another page (then the leftover entry just leads back to the page the sheet was on).
import { useEffect, useRef } from 'react'

type Entry = { id: number; close: () => void }
const stack: Entry[] = []
let seq = 0
let ignore = 0   // pops we caused ourselves (history.back() after a sheet closed on its own)

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (e) => {
    if (ignore) { ignore--; e.stopImmediatePropagation(); return }
    const top = stack.pop()
    if (!top) return
    e.stopImmediatePropagation()   // the page underneath stays as it is
    top.close()
  }, true)
}

/** While `open`, the back button calls `onClose` instead of leaving the page. */
export function useBackClose(open: boolean, onClose: () => void) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    const id = ++seq
    const entry: Entry = { id, close: () => { popped = true; close.current() } }
    let popped = false
    history.pushState({ ...(history.state ?? {}), sheet: id }, '')
    stack.push(entry)
    return () => {
      const i = stack.indexOf(entry)
      if (i >= 0) stack.splice(i, 1)
      if (!popped && history.state?.sheet === id) { ignore++; history.back() }
    }
  }, [open])
}
