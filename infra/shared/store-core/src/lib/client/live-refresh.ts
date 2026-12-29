import { useEffect, useRef } from 'react'
import { isTextField } from './keep-place'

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
let lastSeen = 0
// What the person did on the page on screen. A field they wrote in can be filled again after a full load; a panel
// they opened or a row they picked can't.
const typed = new Set<Element>()
let used = false
let watchers = 0
let unwatch: (() => void) | null = null

const editable = (el: EventTarget | Element | null) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable)

/** Starts tracking the pointer, wheel and keys for softHold; the returned function stops it. */
export function watchInteraction(): () => void {
  if (typeof window === 'undefined') return () => {}
  if (watchers++ === 0) {
    const seen = () => { lastSeen = Date.now() }
    const down = () => { downAt = lastSeen = Date.now() }
    const up = () => { downAt = 0; lastGesture = lastSeen = Date.now() }
    const gesture = () => { lastGesture = lastSeen = Date.now() }
    const key = (e: KeyboardEvent) => {
      if (editable(e.target)) lastTyping = lastSeen = Date.now()
      else gesture()
    }
    const click = (e: Event) => {
      const el = e.target
      if (!(el instanceof Element) || (!el.closest('a[href], nav') && !isTextField(el))) used = true
    }
    const input = (e: Event) => {
      const el = e.target
      if (el instanceof Element) typed.add(el)
      if (!(el instanceof HTMLInputElement && el.type === 'search')) used = true
    }
    const opts = { capture: true, passive: true }
    seen()
    window.addEventListener('pointermove', seen, opts)
    window.addEventListener('click', click, opts)
    window.addEventListener('input', input, opts)
    window.addEventListener('pointerdown', down, opts)
    window.addEventListener('pointerup', up, opts)
    window.addEventListener('pointercancel', up, opts)
    window.addEventListener('blur', up)
    window.addEventListener('wheel', gesture, opts)
    window.addEventListener('touchmove', gesture, opts)
    window.addEventListener('keydown', key, opts)
    unwatch = () => {
      window.removeEventListener('pointermove', seen, opts)
      window.removeEventListener('click', click, opts)
      window.removeEventListener('input', input, opts)
      window.removeEventListener('pointerdown', down, opts)
      window.removeEventListener('pointerup', up, opts)
      window.removeEventListener('pointercancel', up, opts)
      window.removeEventListener('blur', up)
      window.removeEventListener('wheel', gesture, opts)
      window.removeEventListener('touchmove', gesture, opts)
      window.removeEventListener('keydown', key, opts)
      downAt = lastGesture = lastTyping = 0
      newPage()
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

/** Another page is on screen: what was done on the one before no longer counts. */
export function newPage(): void {
  typed.clear()
  used = false
}

/** The fields the person wrote in on this page. */
export const typedFields = (): Iterable<Element> => typed

/** The person did more here than read, scroll, search and follow links: a full load would lose it. */
export const pageUsed = (): boolean => used

/** How long nobody has touched the page. */
export const quietFor = (now = Date.now()): number => now - lastSeen

/** Unsaved work, as the page's own guards against leaving (`beforeunload`) say. */
export function unsavedWork(): boolean {
  const e = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(e)
  return e.defaultPrevented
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
