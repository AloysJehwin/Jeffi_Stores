'use client'

import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

// Press and hold a card on a touch screen. The handlers sit on the area; a card is the nearest [data-widget] inside it.

export const HOLD_MS = 500
/** A finger that moves further than this is scrolling. */
const SLOP = 10
const TYPED = 'input, textarea, select, [contenteditable="true"], [role="slider"], [data-no-adjust]'

/** The area's own card under `target`: not one in a pop-up React nests here, nor in an area inside this one. */
export function cardIn(area: Element, target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || !area.contains(target)) return null
  const card = target.closest<HTMLElement>('[data-widget]')
  return card && card.closest('[data-widget-area]') === area ? card : null
}

export function useCardPress(onHold: (id: string) => void) {
  const press = useRef<{ card: HTMLElement; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const hold = useRef(onHold)
  hold.current = onHold

  const cancel = useCallback(() => {
    const p = press.current
    if (!p) return
    clearTimeout(p.timer)
    p.card.removeAttribute('data-held')
    press.current = null
  }, [])
  useEffect(() => cancel, [cancel])

  const fire = useCallback(() => {
    const p = press.current
    if (!p) return
    const id = p.card.dataset.widget!
    cancel()
    // The finger is still down: neither the click its lifting makes nor the browser's own menu belongs to anybody,
    // least of all to the pop-up's backdrop.
    const swallow = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
    }
    document.addEventListener('click', swallow, true)
    document.addEventListener('contextmenu', swallow, true)
    const lifted = () => {
      document.removeEventListener('pointerup', lifted, true)
      document.removeEventListener('pointercancel', lifted, true)
      setTimeout(() => {
        document.removeEventListener('click', swallow, true)
        document.removeEventListener('contextmenu', swallow, true)
      }, 350)
    }
    document.addEventListener('pointerup', lifted, true)
    document.addEventListener('pointercancel', lifted, true)
    navigator.vibrate?.(10)
    hold.current(id)
  }, [cancel])

  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      cancel()
      if (e.pointerType !== 'touch' || !e.isPrimary || (e.target as Element).closest?.(TYPED)) return
      const card = cardIn(e.currentTarget, e.target)
      if (!card) return
      press.current = { card, x: e.clientX, y: e.clientY, timer: setTimeout(fire, HOLD_MS) }
      card.setAttribute('data-held', '')
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const p = press.current
      if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP) cancel()
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    // The browser's own menu for a held link or picture; some phones ask for it before our time is up.
    onContextMenu(e: MouseEvent<HTMLElement>) {
      if (!press.current) return
      e.preventDefault()
      clearTimeout(press.current.timer)
      fire()
    },
  }
}
