import { useEffect, useRef } from 'react'

// Live refresh, page side. LiveRefresh (components/admin) fires LIVE_EVENT when a change concerns the page on
// screen; server-drawn parts redraw through router.refresh, and whatever a client component loaded reloads
// quietly through useLiveRefresh: no skeleton, rows and scroll stay. A reload keeps what is on screen until the
// new data is in (never set it to null first), so a canvas, an open panel or the scroll never start over.

export const LIVE_EVENT = 'live:refresh'
export const LIVE_RELEASED = 'live:released'

let holds = 0

/** Live refreshes queued while held (a drag, an inline edit) run once nothing holds them. */
export function liveHeld(): boolean {
  return holds > 0
}

// Soft holds: the person is in the middle of something that ends on its own, so LiveRefresh looks again shortly.
// A pointer held down (a drag, a pan, a selection being made), a wheel, pinch, touch or key in the last moments
// (zooming a canvas, scrolling), typing in a field, or text left selected (about to be copied).
const GESTURE_MS = 1200
const TYPING_MS = 4000
// A pointer still down after this is a missed release, not a drag.
const POINTER_MAX_MS = 30_000

export type SoftHold = 'pointer' | 'gesture' | 'typing' | 'selection'

let downAt = 0
let lastGesture = 0
let lastTyping = 0
let watchers = 0
let unwatch: (() => void) | null = null

const editable = (el: EventTarget | Element | null) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable)

/** Starts tracking the pointer, wheel and keys for softHold; the returned function stops it. */
export function watchInteraction(): () => void {
  if (typeof window === 'undefined') return () => {}
  if (watchers++ === 0) {
    const down = () => { downAt = Date.now() }
    const up = () => { downAt = 0; lastGesture = Date.now() }
    const gesture = () => { lastGesture = Date.now() }
    const key = (e: KeyboardEvent) => {
      if (editable(e.target)) lastTyping = Date.now()
      else lastGesture = Date.now()
    }
    const opts = { capture: true, passive: true }
    window.addEventListener('pointerdown', down, opts)
    window.addEventListener('pointerup', up, opts)
    window.addEventListener('pointercancel', up, opts)
    window.addEventListener('blur', up)
    window.addEventListener('wheel', gesture, opts)
    window.addEventListener('touchmove', gesture, opts)
    window.addEventListener('keydown', key, opts)
    unwatch = () => {
      window.removeEventListener('pointerdown', down, opts)
      window.removeEventListener('pointerup', up, opts)
      window.removeEventListener('pointercancel', up, opts)
      window.removeEventListener('blur', up)
      window.removeEventListener('wheel', gesture, opts)
      window.removeEventListener('touchmove', gesture, opts)
      window.removeEventListener('keydown', key, opts)
      downAt = lastGesture = lastTyping = 0
    }
  }
  let stopped = false
  return () => {
    if (stopped) return
    stopped = true
    if (--watchers === 0) {
      unwatch?.()
      unwatch = null
    }
  }
}

/** What the person is in the middle of, if anything (watchInteraction must be running). */
export function softHold(now = Date.now()): SoftHold | null {
  if (typeof window === 'undefined') return null
  if (downAt && now - downAt < POINTER_MAX_MS) return 'pointer'
  if (now - lastGesture < GESTURE_MS) return 'gesture'
  if (editable(document.activeElement) && now - lastTyping < TYPING_MS) return 'typing'
  const sel = window.getSelection()
  if (sel && !sel.isCollapsed && sel.toString().trim()) return 'selection'
  return null
}

/** Holds live refresh while `on`. */
export function useLiveHold(on: boolean) {
  useEffect(() => {
    if (!on) return
    holds++
    return () => {
      holds--
      if (holds === 0) window.dispatchEvent(new Event(LIVE_RELEASED))
    }
  }, [on])
}

/** Runs `onChange` (with the changed tables) when live refresh fires on this page. Reload quietly in it. */
export function useLiveRefresh(onChange: (tables: string[]) => void, enabled = true) {
  const ref = useRef(onChange)
  ref.current = onChange
  useEffect(() => {
    if (!enabled) return
    const fn = (e: Event) => ref.current((e as CustomEvent<{ tables?: string[] }>).detail?.tables ?? [])
    window.addEventListener(LIVE_EVENT, fn)
    return () => window.removeEventListener(LIVE_EVENT, fn)
  }, [enabled])
}
