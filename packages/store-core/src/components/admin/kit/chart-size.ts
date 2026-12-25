'use client'

import { useEffect, useLayoutEffect, useState } from 'react'

const PHONE = '(max-width: 767.98px)'
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Chart text on phones: no label under 11 px (docs/MOBILE_UI.md). */
export const PHONE_LABEL = 11

/**
 * Phones: the width a chart's box has, so the chart draws at it one unit to a pixel and its labels keep their size
 * instead of shrinking with the drawing. Null from md up and until the box is measured: the chart keeps its own
 * viewBox, so nothing changes there. Give the returned ref to the box the chart fills.
 */
export function usePhoneWidth<T extends HTMLElement = HTMLDivElement>(): [(el: T | null) => void, number | null] {
  const [el, setEl] = useState<T | null>(null)
  const [width, setWidth] = useState<number | null>(null)
  useIsoLayoutEffect(() => {
    if (!el || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(PHONE)
    const read = () => setWidth(mq.matches ? Math.round(el.getBoundingClientRect().width) || null : null)
    read()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    ro?.observe(el)
    mq.addEventListener?.('change', read)
    return () => {
      ro?.disconnect()
      mq.removeEventListener?.('change', read)
    }
  }, [el])
  return [setEl, width]
}
