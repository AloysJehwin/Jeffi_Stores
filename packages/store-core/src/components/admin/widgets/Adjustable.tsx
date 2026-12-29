'use client'

import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type HTMLAttributes, type MutableRefObject, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cardIn, useCardPress } from './card-press'

// How the cards of an area open their settings: with a mouse, a button on the card under it; on a touch screen, a card
// held for a moment; by keyboard, a button of the area's own. A page shows none of them until then.

/**
 * `handlers` go on the area's element (data-widget-area), `hint` inside it before the cards, `ui` after them. `onOpen`
 * gets a card's id, or '' for the area.
 */
export function useAdjustable({ root, nameOf, onOpen }: { root: RefObject<HTMLElement>; nameOf: (id: string) => string; onOpen: (id: string) => void }): { handlers: HTMLAttributes<HTMLElement>; ui: ReactNode; hint: ReactNode } {
  const t = useTranslations('admin.adjust')
  const spot = useRef<((card: HTMLElement | null) => void) | null>(null)
  const openAt = (id: string) => {
    spot.current?.(null)
    onOpen(id)
  }
  const press = useCardPress((id) => {
    dismissHint()
    openAt(id)
  })
  const handlers: HTMLAttributes<HTMLElement> = {
    ...press,
    onPointerOver: (e: PointerEvent<HTMLElement>) => {
      const card = e.pointerType === 'mouse' && cardIn(e.currentTarget, e.target)
      if (card) spot.current?.(card)
    },
    onPointerLeave: () => spot.current?.(null),
    onFocus: (e: FocusEvent<HTMLElement>) => {
      const card = window.matchMedia?.('(hover: hover)').matches && cardIn(e.currentTarget, e.target)
      if (card) spot.current?.(card)
    },
  }
  const ui = (
    <>
      <AdjustButton spot={spot} root={root} nameOf={nameOf} onOpen={openAt} />
      <button
        type="button"
        data-adjust-ui=""
        onClick={() => onOpen('')}
        className="sr-only !m-0 rounded-lg border border-border-default bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground shadow-sm focus:not-sr-only focus:absolute focus:-top-3 focus:end-0 focus:z-10 print:hidden"
      >
        {t('customize')}
      </button>
    </>
  )
  return { handlers, ui, hint: <HoldHint /> }
}

/** The round button at the corner of the card under the mouse. Its place is its own state: moving the mouse redraws no card. */
function AdjustButton({ spot, root, nameOf, onOpen }: { spot: MutableRefObject<((card: HTMLElement | null) => void) | null>; root: RefObject<HTMLElement>; nameOf: (id: string) => string; onOpen: (id: string) => void }) {
  const t = useTranslations('admin.adjust')
  const [at, setAt] = useState<{ id: string; top: number; end: number } | null>(null)
  useEffect(() => {
    spot.current = (card) => {
      const box = root.current
      if (!card || !box) return setAt(null)
      const a = box.getBoundingClientRect()
      const c = card.getBoundingClientRect()
      const end = getComputedStyle(box).direction === 'rtl' ? c.left - a.left : a.right - c.right
      const next = { id: card.dataset.widget!, top: Math.round(c.top - a.top) - 10, end: Math.round(end) - 10 }
      setAt((was) => (was && was.id === next.id && was.top === next.top && was.end === next.end ? was : next))
    }
    return () => {
      spot.current = null
    }
  }, [spot, root])
  if (!at) return null
  const label = t('adjust', { name: nameOf(at.id) })
  // phone-controls: keep (a 28 px badge on the card's corner; 44 px tap area on phones)
  return (
    <button
      type="button"
      data-adjust-ui=""
      tabIndex={-1}
      onClick={() => onOpen(at.id)}
      aria-label={label}
      title={label}
      style={{ top: at.top, insetInlineEnd: at.end }}
      className="absolute z-10 !m-0 inline-flex h-7 w-7 max-md:hit-44 items-center justify-center rounded-full border border-border-default bg-surface-elevated text-foreground-muted shadow-sm hover:text-foreground print:hidden"
    >
      <SlidersHorizontal className="h-3.5 w-3.5" />
    </button>
  )
}

// ── "Press and hold a card": said once, by the first cards a phone shows ──

const HINT_KEY = 'jeffi.adjust-hint.v1'
const PHONE = '(max-width: 767.98px)'
let hintOwner: object | null = null
const hintSubs = new Set<() => void>()

function dismissHint() {
  try {
    localStorage.setItem(HINT_KEY, '1')
  } catch {}
  hintSubs.forEach((f) => f())
}

function HoldHint() {
  const t = useTranslations('admin.adjust')
  const [on, setOn] = useState(false)
  useEffect(() => {
    const me = {}
    let seen = true
    try {
      seen = !!localStorage.getItem(HINT_KEY)
    } catch {}
    if (seen || hintOwner || !window.matchMedia?.('(pointer: coarse)').matches) return
    hintOwner = me
    setOn(true)
    const off = () => setOn(false)
    hintSubs.add(off)
    return () => {
      hintSubs.delete(off)
      if (hintOwner === me) hintOwner = null
    }
  }, [])
  // On phones one line of text on the page, 16 to the first card in any area: a flex or grid area's own gap counts towards it.
  const ref = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const area = el?.parentElement
    if (!on || !el || !area) return
    const fit = () => {
      const s = getComputedStyle(area)
      const gap = /flex|grid/.test(s.display) ? parseFloat(s.rowGap) || 0 : 0
      el.style.marginBottom = window.matchMedia?.(PHONE).matches ? `${Math.max(0, 16 - gap)}px` : ''
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [on])
  if (!on) return null
  return (
    <p ref={ref} data-adjust-ui="" className="col-span-full mb-3 flex basis-full items-center justify-between gap-3 rounded-xl bg-surface-secondary px-3 py-1 text-xs text-foreground-secondary max-md:bg-transparent max-md:p-0 print:hidden [.flex>&]:mb-0 [.grid>&]:mb-0 [.space-y-4>&]:mb-0">
      {t('holdHint')}
      <button type="button" onClick={dismissHint} aria-label={t('close')} className="-me-2 inline-flex h-11 w-11 shrink-0 items-center justify-center text-foreground-muted max-md:relative max-md:-my-2 max-md:h-control max-md:w-control max-md:hit-44">
        <X className="h-4 w-4" />
      </button>
    </p>
  )
}
