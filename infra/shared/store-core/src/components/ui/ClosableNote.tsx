'use client'

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export type NoteTone = 'amber' | 'orange' | 'blue' | 'red' | 'green' | 'purple' | 'muted'

const TONE: Record<NoteTone, string> = {
  amber: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200',
  orange: 'border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-900/20 dark:text-orange-200',
  blue: 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-200',
  red: 'border-red-200 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200',
  green: 'border-green-200 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-900/20 dark:text-green-200',
  purple: 'border-purple-200 bg-purple-50 text-purple-900 dark:border-purple-800 dark:bg-purple-900/20 dark:text-purple-200',
  muted: 'border-border-default bg-surface-secondary text-foreground-secondary',
}

const KEY = 'closed-note:'
const EVENT = 'closed-note'
// Closed in this tab even where storage is off (private windows).
const closedHere = new Set<string>()

export function noteClosed(id: string): boolean {
  if (closedHere.has(id)) return true
  try {
    return localStorage.getItem(KEY + id) === '1'
  } catch {
    return false
  }
}

function rememberClosed(id: string) {
  closedHere.add(id)
  try {
    localStorage.setItem(KEY + id, '1')
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange)
  window.addEventListener(EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(EVENT, onChange)
  }
}

/** A coloured note: two lines at most, "More" opens the rest, "×" closes it, and a closed note stays closed on this
 *  device (`id`: one per note and record, e.g. `order-cod:<id>`). A note that blocks the work (`blocking`) has no "×";
 *  with `onClose` the "×" calls that and remembers nothing (a note about what just happened, due again the next time).
 *  `actions` (a pay button) stay under the text, never cut. infra/docs/MOBILE_UI.md, "Notes". */
export default function ClosableNote({
  id,
  tone = 'amber',
  icon,
  title,
  children,
  actions,
  blocking,
  onClose,
  className = '',
}: {
  id: string
  tone?: NoteTone
  icon?: ReactNode
  title?: ReactNode
  children?: ReactNode
  actions?: ReactNode
  blocking?: boolean
  onClose?: () => void
  className?: string
}) {
  const t = useTranslations('ui.note')
  const closed = useSyncExternalStore(subscribe, () => !blocking && noteClosed(id), () => false)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  const text = useRef<HTMLDivElement>(null)
  useIsoLayoutEffect(() => {
    const el = text.current
    if (!el || open || closed) return
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1)
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [open, closed, title, children])
  if (closed) return null
  return (
    <div role="note" data-note={blocking ? 'blocking' : ''} className={`flex items-start gap-2 rounded-lg border py-2 ps-3 pe-1.5 text-sm ${TONE[tone]} ${className}`}>
      {icon && <span aria-hidden className="mt-0.5 shrink-0 [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
      <div className="min-w-0 flex-1">
        <div ref={text} className={`leading-5 [overflow-wrap:anywhere] ${open ? '' : 'line-clamp-2'}`}>
          {title && <span className="font-semibold">{title}</span>}
          {title && children ? ' ' : null}
          {children}
        </div>
        {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {(cut || open) && (
        <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className="-my-1 h-control shrink-0 whitespace-nowrap rounded-md px-1.5 text-xs font-semibold hover:underline max-md:relative max-md:hit-44">
          {open ? t('less') : t('more')}
        </button>
      )}
      {!blocking && (
        <button
          type="button"
          onClick={() => (onClose ? onClose() : rememberClosed(id))}
          aria-label={t('close')}
          title={t('close')}
          className="-my-1 flex h-control w-control shrink-0 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 max-md:relative max-md:hit-44"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
