// Sideways movement that follows the reading direction. In right-to-left text a scroller starts at scrollLeft 0 and
// runs to a negative end, and its first item sits at the right. In a class or style use `--forward` (globals.css).

export const isRtl = (el: Element) => getComputedStyle(el).direction === 'rtl'

/** 1 where "next" is to the right, -1 where it is to the left. */
export const forward = (el: Element): 1 | -1 => (isRtl(el) ? -1 : 1)

/** What an arrow key means in a row of things: 1 next, -1 previous, 0 for any other key. */
export function arrowStep(key: string, el: Element): 1 | -1 | 0 {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return 0
  return (key === 'ArrowRight') !== isRtl(el) ? 1 : -1
}

/** How far a scroller has moved from its first item, px. */
export const scrolled = (el: Element) => Math.abs(el.scrollLeft)

/** An item's distance from the edge its scroller starts at, before any scrolling, px. */
export const fromStart = (track: HTMLElement, item: HTMLElement) =>
  isRtl(track) ? track.clientWidth - item.offsetLeft - item.offsetWidth : item.offsetLeft
