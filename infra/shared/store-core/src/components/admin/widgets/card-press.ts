'use client'

import { useHold } from '../kit/hold'

// Press and hold a card on a touch screen. The handlers sit on the area; a card is the nearest [data-widget] inside it.

export { HOLD_MS } from '../kit/hold'

/** The area's own card under `target`: not one in a pop-up React nests here, nor in an area inside this one. */
export function cardIn(area: Element, target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || !area.contains(target)) return null
  const card = target.closest<HTMLElement>('[data-widget]')
  return card && card.closest('[data-widget-area]') === area ? card : null
}

export const useCardPress = (onHold: (id: string) => void) => useHold(cardIn, card => onHold(card.dataset.widget!))
