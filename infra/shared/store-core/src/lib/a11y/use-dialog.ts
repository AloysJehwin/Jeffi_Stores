'use client'

import { useEffect, useRef, type RefObject } from 'react'

export const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * A modal's keyboard contract (WCAG 2.1.1, 2.4.3, 4.1.2): focus moves into the panel when it opens, Tab and
 * Shift+Tab stay inside it, Esc closes it, and focus goes back to the element that opened it. Pair it with
 * role="dialog" aria-modal="true" and a title the dialog is labelled by.
 */
export function useDialogA11y(open: boolean, panel: RefObject<HTMLElement | null>, onClose?: () => void, initialFocus?: RefObject<HTMLElement | null>) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const items = () =>
      Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(el => el.getAttribute('aria-hidden') !== 'true' && !el.hasAttribute('inert'))
    const first = initialFocus?.current ?? items()[0] ?? panel.current
    if (first && first === panel.current && !panel.current?.hasAttribute('tabindex')) panel.current?.setAttribute('tabindex', '-1')
    first?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeRef.current) {
        e.preventDefault()
        e.stopPropagation()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const list = items()
      if (list.length === 0) {
        e.preventDefault()
        return
      }
      const a = list[0]
      const z = list[list.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === a || !panel.current?.contains(active))) {
        e.preventDefault()
        z.focus()
      } else if (!e.shiftKey && (active === z || !panel.current?.contains(active))) {
        e.preventDefault()
        a.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [open, panel, initialFocus])
}
