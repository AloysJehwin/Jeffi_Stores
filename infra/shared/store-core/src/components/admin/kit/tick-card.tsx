'use client'

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Check, X } from 'lucide-react'
import { TYPED, useHold } from './hold'

const HINT_KEY = 'jeffi.pick-hint.v1'
const learned = () => {
  try {
    localStorage.setItem(HINT_KEY, '1')
  } catch {}
}

/** The part of the card under a press; nothing in a pop-up React nests in it. */
const own = (card: HTMLElement, target: EventTarget | null) => (target instanceof Node && card.contains(target) ? card : null)

/**
 * A phone card whose row can be ticked, chosen like a picture in a gallery: press and hold picks it. While anything is
 * picked (`picking`) a tap anywhere on a card picks or drops it, also on its links and menu. The box itself stays for
 * the keyboard and screen readers. `inRow`: a line of a list that brings its own box, shown from sm up.
 */
export function TickCard({ on, picking, onToggle, inRow, children }: { on: boolean; picking: boolean; onToggle: () => void; inRow?: boolean; children: ReactNode }) {
  const t = useTranslations('admin.kit')
  const hold = useHold(
    own,
    () => {
      learned()
      onToggle()
    },
    !inRow
  )
  const phone = inRow ? 'sm:hidden' : ''
  const tap = (e: MouseEvent<HTMLElement>) => {
    if (!picking || !own(e.currentTarget, e.target) || (e.target as Element).closest(TYPED)) return
    e.preventDefault()
    e.stopPropagation()
    onToggle()
  }
  return (
    <div {...hold} onClickCapture={tap} data-tick-card={on ? 'on' : picking ? 'off' : ''} className="relative rounded-xl">
      {children}
      {on && <span aria-hidden data-tick-ring="" className={`pointer-events-none absolute rounded-xl bg-accent-500/10 ring-2 ring-accent-500 ${inRow ? '-inset-2' : 'inset-0'} ${phone}`} />}
      {!inRow && <input type="checkbox" aria-label={t('table.selectRow')} checked={on} onChange={onToggle} className="peer sr-only" />}
      <span
        aria-hidden
        data-tick-mark=""
        className={`pointer-events-none absolute -start-2 -top-2 z-10 h-6 w-6 place-items-center rounded-full border-2 shadow-sm peer-focus-visible:grid peer-focus-visible:ring-2 peer-focus-visible:ring-accent-500 ${on || picking ? 'grid' : 'hidden'} ${
          on ? 'border-surface-elevated bg-accent-500 text-white' : 'border-border-default bg-surface-elevated text-transparent'
        } ${phone}`}
      >
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
    </div>
  )
}

/** Said above the cards on a touch screen until it is closed or someone has held a card (then gone from the next page). */
export function PickHint() {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const [on, setOn] = useState(false)
  useEffect(() => {
    try {
      if (!localStorage.getItem(HINT_KEY)) setOn(!!window.matchMedia?.('(pointer: coarse)').matches)
    } catch {}
  }, [])
  if (!on) return null
  return (
    <p className="flex items-center justify-between gap-3 text-xs text-foreground-secondary">
      {t('table.holdToSelect')}
      <button
        type="button"
        onClick={() => {
          learned()
          setOn(false)
        }}
        aria-label={tc('actions.close')}
        className="relative -my-2 -me-2 inline-flex h-control w-control shrink-0 items-center justify-center text-foreground-muted hit-44"
      >
        <X className="h-4 w-4" />
      </button>
    </p>
  )
}
