'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useFocusTrap, useScrollLock } from '@/components/admin/kit'

// A wide panel docked right over the list or board. The kit Sheet is narrow and has no header actions,
// so the issue view brings its own header and this is only the frame.

export default function IssueDrawer({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const [entered, setEntered] = useState(false)
  useScrollLock(open)
  useFocusTrap(open, panel)

  // The panel takes focus first, so the trap does not jump to the first select.
  useLayoutEffect(() => {
    if (open) panel.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return setEntered(false)
    const id = requestAnimationFrame(() => setEntered(true))
    return () => cancelAnimationFrame(id)
  }, [open])

  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div
      className={`fixed inset-0 z-[1000]${document.querySelector('.ecom-scope') ? ' ecom-scope' : ''}`}
      style={{ backgroundColor: 'transparent' }}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onKeyDown={e => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        // An open select or list closes itself first.
        if ((e.target as HTMLElement).getAttribute?.('aria-expanded') !== 'true') onClose()
      }}
    >
      <div className={`absolute inset-0 bg-black/40 transition-opacity duration-300 motion-reduce:transition-none ${entered ? 'opacity-100' : 'opacity-0'}`} onClick={onClose} />
      <div
        ref={panel}
        tabIndex={-1}
        className={`absolute inset-y-0 end-0 flex w-full flex-col overflow-y-auto bg-surface outline-none transition-transform duration-300 ease-out motion-reduce:transition-none md:max-w-5xl md:rounded-s-2xl md:shadow-2xl ${entered ? 'translate-x-0' : 'translate-x-full rtl:-translate-x-full'}`}
      >
        {children}
      </div>
    </div>,
    document.body
  )
}
