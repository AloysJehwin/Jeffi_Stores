'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { anchorClippedOut, clippingAncestors, fixedOrigin, focusBackTo, isVertical, placeFloating, shownTrigger, type Align, type PlaceOptions, type Side } from '@/lib/shared/anchor'
import { isRtl } from '@/lib/shared/reading-direction'

type Rectish = { top: number; left: number; width: number; height: number }

/** A ref to the trigger, the trigger itself, or a virtual anchor such as a cursor point. */
export type AnchorTarget = RefObject<Element | null> | Element | { getBoundingClientRect(): Rectish } | null | undefined

export interface AnchoredOptions extends PlaceOptions {
  /** true: exactly as wide as the trigger; 'min': at least as wide. */
  sameWidth?: boolean | 'min'
  /** Stay clear of a phone's on-screen keyboard, for a popup that is typed in. */
  aboveKeyboard?: boolean
}

export interface AnchoredInfo {
  side: Side
  align: Align
  /** Room on the open side, px: cap max-height with it. */
  room: number
  /** The trigger's centre, px from the popup's start edge (for an arrow). */
  arrow: number
  /** Positioned, and its trigger is on screen. */
  visible: boolean
}

const isRef = (a: unknown): a is RefObject<Element | null> => !!a && typeof a === 'object' && 'current' in a
export const resolveAnchor = (a: AnchorTarget) => (isRef(a) ? a.current : a) ?? null

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Keeps a position:fixed element against its trigger while `open`. It writes top/left (and the width for sameWidth)
 *  on the element itself, follows scroll, resize and size changes, and hides it (visibility) while the trigger is
 *  scrolled out of view. Put `ref` on the element and leave top/left/visibility to it. */
export function useAnchoredPosition<T extends HTMLElement = HTMLElement>(open: boolean, anchor: AnchorTarget, opts: AnchoredOptions = {}) {
  const [el, setEl] = useState<T | null>(null)
  const [info, setInfo] = useState<AnchoredInfo | null>(null)
  const anchorRef = useRef(anchor)
  anchorRef.current = anchor
  const optsRef = useRef(opts)
  optsRef.current = opts
  const updateRef = useRef<() => void>(() => {})

  useIsoLayoutEffect(() => {
    if (!open || !el) {
      setInfo(null)
      return
    }
    let frame = 0
    let tries = 0
    let clipFor: Element | null = null
    let clips: Element[] = []
    const update = () => {
      frame = 0
      const raw = resolveAnchor(anchorRef.current)
      // A trigger folded behind "…" hangs its popup on "…".
      const a = raw instanceof Element ? shownTrigger(raw) : raw
      const s = el.style
      if (!a) {
        s.visibility = 'hidden'
        // The trigger's ref can attach after this popup's effects: look again next frame.
        if (tries++ < 10) frame = requestAnimationFrame(update)
        return
      }
      const o = optsRef.current
      const r = a.getBoundingClientRect()
      if (o.sameWidth === true) s.width = `${r.width}px`
      else if (o.sameWidth === 'min') s.minWidth = `${r.width}px`
      // Measured at the origin, so a shrink-to-fit width isn't squeezed by where it sat last time.
      s.top = '0px'
      s.left = '0px'
      const size = { width: el.offsetWidth, height: el.offsetHeight }
      const de = document.documentElement
      const viewport = { width: de.clientWidth || window.innerWidth, height: de.clientHeight || window.innerHeight }
      // The keyboard covers the page without resizing it; what can still be seen starts at `top`. At another scale it is a pinch zoom.
      const vv = window.visualViewport
      let top = 0
      if (o.aboveKeyboard && vv && Math.abs(vv.scale - 1) < 0.01) {
        top = vv.offsetTop
        viewport.height = Math.min(viewport.height, vv.height)
      }
      const box = { top: r.top - top, left: r.left, width: r.width, height: r.height }
      const p = placeFloating(box, size, viewport, { rtl: isRtl(a instanceof Element ? a : el), ...o })
      const origin = fixedOrigin(el)
      s.top = `${Math.round(p.top + top - origin.y)}px`
      s.left = `${Math.round(p.left - origin.x)}px`
      let hidden = false
      if (a instanceof Element) {
        if (clipFor !== a) {
          clipFor = a
          clips = clippingAncestors(a)
        }
        hidden = !a.isConnected || a.getClientRects().length === 0 || anchorClippedOut(r, clips)
      }
      // Written here rather than through React, so the popup can take focus (autoFocus) from its first commit.
      s.visibility = hidden ? 'hidden' : ''
      const arrow = Math.round(isVertical(p.side) ? box.left + box.width / 2 - p.left : box.top + box.height / 2 - p.top)
      const next: AnchoredInfo = { side: p.side, align: p.align, room: Math.floor(p.room), arrow, visible: !hidden }
      setInfo(prev =>
        prev && prev.side === next.side && prev.align === next.align && prev.room === next.room && prev.arrow === next.arrow && prev.visible === next.visible ? prev : next
      )
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    updateRef.current = update
    update()
    window.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('scroll', schedule)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    ro?.observe(el)
    const a = resolveAnchor(anchorRef.current)
    if (a instanceof Element) ro?.observe(a)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule, { capture: true })
      window.removeEventListener('resize', schedule)
      window.visualViewport?.removeEventListener('resize', schedule)
      window.visualViewport?.removeEventListener('scroll', schedule)
      ro?.disconnect()
      updateRef.current = () => {}
    }
  }, [open, el])

  // A new anchor (a moved cursor point) or placement re-places at once.
  useIsoLayoutEffect(() => {
    if (open) updateRef.current()
  }, [open, anchor, opts.placement, opts.offset, opts.padding, opts.flip, opts.sameWidth, opts.aboveKeyboard])

  const update = useCallback(() => updateRef.current(), [])
  return { ref: setEl as (node: T | null) => void, info, update }
}

export type DismissReason = 'outside' | 'escape'

// An Escape already handled by a nested popup closes only that one.
const handledEscapes = new WeakSet<Event>()

/** Calls onDismiss on a press outside the popup and its trigger, and on Escape. "Inside" follows the React tree, so a
 *  popup nested in this one (portalled elsewhere) counts as inside. Spread the returned handlers on the popup. */
export function usePopoverDismiss(open: boolean, onDismiss: ((reason: DismissReason) => void) | undefined, anchor: AnchorTarget, floating?: RefObject<Element | null>) {
  const inside = useRef<Event | null>(null)
  const cb = useRef(onDismiss)
  cb.current = onDismiss
  const anchorRef = useRef(anchor)
  anchorRef.current = anchor
  const active = open && !!onDismiss
  // After Escape: focus on the trigger, or on what stands for it when it is folded away.
  const refocus = () => setTimeout(() => focusBackTo(resolveAnchor(anchorRef.current)), 0)

  useEffect(() => {
    if (!active) return
    let pendingTap: (() => void) | null = null
    const clearTap = () => {
      if (pendingTap) document.removeEventListener('click', pendingTap, true)
      pendingTap = null
    }
    const onDown = (e: PointerEvent) => {
      clearTap()
      if (inside.current === e) return
      const a = resolveAnchor(anchorRef.current)
      if (a instanceof Element && e.target instanceof Node && a.contains(e.target)) return
      // A copy for another breakpoint, its trigger hidden or not rendered, leaves the visible one to answer. A trigger
      // folded behind "…" answers through "…"; a press on "…" closes the popup, so the menu opens alone.
      if (!a || (a instanceof Element && shownTrigger(a).getClientRects().length === 0)) return
      if (e.pointerType === 'touch') {
        // A touch that turns into a scroll is not a tap: wait for its click.
        pendingTap = () => {
          clearTap()
          cb.current?.('outside')
        }
        document.addEventListener('click', pendingTap, true)
        return
      }
      cb.current?.('outside')
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || inside.current === e || handledEscapes.has(e)) return
      // From inside the popup it reaches onKeyDown unless a control in it (an open select) kept it.
      if (e.target instanceof Node && floating?.current?.contains(e.target)) return
      cb.current?.('escape')
      refocus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      clearTap()
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [active, floating])

  return {
    onPointerDownCapture: (e: ReactPointerEvent) => {
      inside.current = e.nativeEvent
    },
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (!active || e.key !== 'Escape' || e.defaultPrevented) return
      inside.current = e.nativeEvent
      handledEscapes.add(e.nativeEvent)
      // Kept from a dialog around the trigger, so Escape closes only the popup.
      e.stopPropagation()
      cb.current?.('escape')
      refocus()
    },
  }
}
