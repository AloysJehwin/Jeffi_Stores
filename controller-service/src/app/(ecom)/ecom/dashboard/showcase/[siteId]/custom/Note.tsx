'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { focusRing } from '../../../../_ui'
import { noteCls } from '../../../../onboard/ui'

// A coloured note of two lines at most: "more" shows the rest, × closes it, and closed stays closed in this browser.
// Something that stops the work (a payment that failed) is never one of these: it stays until it is solved.

const CLOSED = 'showcase-custom-note-closed'
const gone = new Set<string>()
const key = (id: string) => `showcase-custom:note:${id}`

function closedNow(id: string): boolean {
  if (gone.has(id)) return true
  try {
    return window.localStorage.getItem(key(id)) === '1'
  } catch {
    return false
  }
}

function subscribe(changed: () => void) {
  window.addEventListener('storage', changed)
  window.addEventListener(CLOSED, changed)
  return () => {
    window.removeEventListener('storage', changed)
    window.removeEventListener(CLOSED, changed)
  }
}

export default function Note({ id, children, className = '' }: { id: string; children: ReactNode; className?: string }) {
  const t = useTranslations('controller.ecom.showcaseCustom.note')
  const tc = useTranslations('common')
  // Closed on the server and until the browser has said: a note closed before never flashes in.
  const closed = useSyncExternalStore(subscribe, () => closedNow(id), () => true)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const text = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    const el = text.current
    if (!el || open) return
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1)
    measure()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    watch?.observe(el)
    return () => watch?.disconnect()
  }, [open, closed])

  if (closed) return null

  function close() {
    gone.add(id)
    try {
      window.localStorage.setItem(key(id), '1')
    } catch {
      // Not kept: closed for this visit only.
    }
    window.dispatchEvent(new Event(CLOSED))
  }

  return (
    <div role="note" className={`${noteCls} org-sand flex items-start gap-2 text-foreground ${className}`}>
      <div className="min-w-0 flex-1 break-words">
        <p ref={text} className={open ? '' : 'line-clamp-2'}>{children}</p>
        {long && !open && (
          <button type="button" onClick={() => setOpen(true)} className={`relative mt-1 rounded text-sm font-semibold underline underline-offset-2 max-md:hit-44 ${focusRing}`}>
            {t('more')}
          </button>
        )}
      </div>
      <button type="button" onClick={close} aria-label={tc('actions.close')} title={tc('actions.close')}
        className={`relative -me-1 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-foreground-secondary transition-colors hover:text-foreground max-md:hit-44 ${focusRing}`}>
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  )
}
