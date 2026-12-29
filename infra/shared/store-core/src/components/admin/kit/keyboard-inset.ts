'use client'

import { useEffect, useState, type RefObject } from 'react'

// Phones: a sheet stands above the on-screen keyboard while a field in it is typed in, so its main button stays in
// sight (infra/docs/MOBILE_UI.md, dialogs). The browser shrinks only what can be seen, not the page the sheet is fixed to.

const PHONE = '(max-width: 767.98px)'
/** Less than this between the foot of the page and what can be seen is a browser bar, not a keyboard. */
const KEYBOARD = 120
const TYPED = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), textarea, select, [contenteditable="true"]'

export interface KeyboardFit {
  /** How far the keyboard reaches over the foot of the page. */
  bottom: number
  /** Height of what can still be seen. */
  height: number
}

/** Where the keyboard leaves room while a field inside `box` has the focus on a phone; null otherwise and from md up. */
export function useKeyboardFit(box: RefObject<HTMLElement | null>, open: boolean): KeyboardFit | null {
  const [fit, setFit] = useState<KeyboardFit | null>(null)
  useEffect(() => {
    const vv = typeof window === 'undefined' ? undefined : window.visualViewport
    if (!open || !vv || !window.matchMedia?.(PHONE).matches) return
    const read = () => {
      const el = document.activeElement
      const typing = !!el && !!box.current?.contains(el) && el.matches(TYPED)
      const bottom = Math.round(window.innerHeight - vv.height - vv.offsetTop)
      const next = typing && bottom > KEYBOARD ? { bottom, height: Math.round(vv.height) } : null
      setFit((f) => (f?.bottom === next?.bottom && f?.height === next?.height ? f : next))
    }
    // Between two fields the focus is nowhere for a moment: read once it has landed.
    const later = () => setTimeout(read, 0)
    read()
    vv.addEventListener('resize', read)
    vv.addEventListener('scroll', read)
    document.addEventListener('focusin', read)
    document.addEventListener('focusout', later)
    return () => {
      vv.removeEventListener('resize', read)
      vv.removeEventListener('scroll', read)
      document.removeEventListener('focusin', read)
      document.removeEventListener('focusout', later)
      setFit(null)
    }
  }, [open, box])
  return fit
}
