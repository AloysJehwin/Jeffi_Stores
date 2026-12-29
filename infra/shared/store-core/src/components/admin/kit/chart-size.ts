'use client'

import { useEffect, useLayoutEffect, useState } from 'react'

const PHONE = '(max-width: 767.98px)'
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Chart text on phones: no label under 11 px (infra/docs/MOBILE_UI.md). */
export const PHONE_LABEL = 11

/**
 * How many points lie between two labels under a chart. Count from the last point back, so the newest date always has
 * its label: `(n - 1 - i) % step === 0`. `chars` is the longest label, `slot` the room one point has.
 */
export function labelStep(n: number, slot: number, chars: number, fontSize: number): number {
  const few = n <= 8 ? 1 : Math.ceil(n / 7)
  return Math.max(few, Math.ceil((chars * 0.6 + 1) * fontSize / Math.max(slot, 0.1)))
}

/** Where point `i`'s label stands: under its point, the last one ending at the drawing's edge so it isn't cut off. */
export const labelAt = (i: number, n: number, x: number, right: number) =>
  n > 1 && i === n - 1 ? { x: right, textAnchor: 'end' as const } : { x, textAnchor: 'middle' as const }

/**
 * Phones: the width a chart's box has, so the chart draws at it one unit to a pixel and its labels keep their size
 * instead of shrinking with the drawing. Null from md up and until the box is measured: the chart keeps its own
 * viewBox, so nothing changes there. Give the returned ref to the box the chart fills.
 */
export const usePhoneWidth = <T extends HTMLElement = HTMLDivElement>() => useWidth<T>(PHONE)

/** The same at every screen width, for a chart whose card can be much narrower than its viewBox. */
export const useBoxWidth = <T extends HTMLElement = HTMLDivElement>() => useWidth<T>('all')

function useWidth<T extends HTMLElement>(media: string): [(el: T | null) => void, number | null] {
  const [el, setEl] = useState<T | null>(null)
  const [width, setWidth] = useState<number | null>(null)
  useIsoLayoutEffect(() => {
    if (!el || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(media)
    const read = () => setWidth(mq.matches ? Math.round(el.getBoundingClientRect().width) || null : null)
    read()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    ro?.observe(el)
    mq.addEventListener?.('change', read)
    return () => {
      ro?.disconnect()
      mq.removeEventListener?.('change', read)
    }
  }, [el, media])
  return [setEl, width]
}
