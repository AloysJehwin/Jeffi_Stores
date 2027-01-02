'use client'

import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

// Press and hold, on a touch screen. The handlers sit on an area; `find` says which part of it a press holds.

export const HOLD_MS = 500
/** A finger that moves further than this is scrolling. */
const SLOP = 10
/** Parts of a card that keep their own press. */
export const TYPED = 'input, textarea, select, [contenteditable="true"], [role="slider"], [data-no-adjust]'

/** `mouse`: a held mouse button counts too. */
export function useHold(find: (area: HTMLElement, target: EventTarget | null) => HTMLElement | null, onHold: (held: HTMLElement) => void, mouse = false) {
  const press = useRef<{ held: HTMLElement; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const hold = useRef(onHold)
  hold.current = onHold

  const cancel = useCallback(() => {
    const p = press.current
    if (!p) return
    clearTimeout(p.timer)
    p.held.removeAttribute('data-held')
    press.current = null
  }, [])
  useEffect(() => cancel, [cancel])

  const fire = useCallback(() => {
    const p = press.current
    if (!p) return
    cancel()
    // The finger is still down: neither the click its lifting makes nor the browser's own menu belongs to anybody,
<<<<<<< HEAD
    // least of all to a pop-up's backdrop.
=======
    // least of all to a pop-up's backdrop. On the window: React listens on the document, and was there first.
>>>>>>> claude/long-press-select
    const swallow = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
    }
<<<<<<< HEAD
    document.addEventListener('click', swallow, true)
    document.addEventListener('contextmenu', swallow, true)
=======
    window.addEventListener('click', swallow, true)
    window.addEventListener('contextmenu', swallow, true)
>>>>>>> claude/long-press-select
    const lifted = () => {
      document.removeEventListener('pointerup', lifted, true)
      document.removeEventListener('pointercancel', lifted, true)
      setTimeout(() => {
<<<<<<< HEAD
        document.removeEventListener('click', swallow, true)
        document.removeEventListener('contextmenu', swallow, true)
=======
        window.removeEventListener('click', swallow, true)
        window.removeEventListener('contextmenu', swallow, true)
>>>>>>> claude/long-press-select
      }, 350)
    }
    document.addEventListener('pointerup', lifted, true)
    document.addEventListener('pointercancel', lifted, true)
    navigator.vibrate?.(10)
    hold.current(p.held)
  }, [cancel])

  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      cancel()
      const counts = e.pointerType === 'touch' || (mouse && e.button === 0)
      if (!counts || !e.isPrimary || (e.target as Element).closest?.(TYPED)) return
      const held = find(e.currentTarget, e.target)
      if (!held) return
      press.current = { held, x: e.clientX, y: e.clientY, timer: setTimeout(fire, HOLD_MS) }
      held.setAttribute('data-held', '')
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
