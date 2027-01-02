// While the on-screen keyboard is up, bars fixed to the bottom of the screen (price cards, action bars, tab bars)
// ride up with it and cover the field being typed in. We mark <html class="kb-open"> then, and `.hide-on-kb` hides them.
// "Up" = a text field has focus AND the visible height shrank well below its tallest. Focus alone is not enough:
// Android's back button closes the keyboard but leaves the field focused, and the bars must come back then.
const TEXT = /^(text|search|email|tel|url|number|password|)$/

function isTextField(el: Element | null): boolean {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement) return !el.readOnly
  if (el instanceof HTMLInputElement) return TEXT.test(el.type) && !el.readOnly
  return (el as HTMLElement).isContentEditable === true
}

/** The nearest ancestor that scrolls on its own (a screen's <main>), or null when the page itself scrolls. */
function scroller(el: Element): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY
    if ((y === 'auto' || y === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return null
}

// Screens are fixed-height shells that scroll inside. To show a focused field the WebView scrolls the whole
// document instead, pushing the header (and its back button) off the top, and leaves it there after the keyboard
// closes. So: put the document back, and scroll the field into view inside its own screen.
function pin(field: Element | null) {
  const s = field && scroller(field)
  if (!s) return
  for (const el of [document.scrollingElement, document.body, document.getElementById('root')]) if (el && el.scrollTop) el.scrollTop = 0
  const r = field.getBoundingClientRect()
  const bottom = (window.visualViewport?.height ?? window.innerHeight) - 24
  if (r.bottom > bottom) s.scrollTop += r.bottom - bottom
  else if (r.top < 80) s.scrollTop -= 80 - r.top
}

export function watchKeyboard(): void {
  if (typeof window === 'undefined') return
  const vv = window.visualViewport
  const height = () => vv?.height ?? window.innerHeight
  let tallest = height()
  let frame = 0
  let last: Element | null = null   // the field the keyboard was last open for
  const update = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const h = height()
      if (h > tallest) tallest = h
      const field = document.activeElement
      const open = isTextField(field) && h < tallest * 0.8
      document.documentElement.classList.toggle('kb-open', open)
      pin(open ? field : last)
      last = open ? field : null
    })
  }
  // A turned phone has a new "tallest".
  window.addEventListener('orientationchange', () => { tallest = 0; setTimeout(update, 300) })
  window.addEventListener('resize', update)
  vv?.addEventListener('resize', update)
  document.addEventListener('focusin', update)
  document.addEventListener('focusout', () => setTimeout(update, 50))
}
