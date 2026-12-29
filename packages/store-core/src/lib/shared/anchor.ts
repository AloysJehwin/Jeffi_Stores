// Placement of a popup (menu, listbox, popover, tooltip) against its trigger: a side and an alignment, a flip to
// the side with more room, and a shift that keeps it inside the viewport. Used by useAnchoredPosition / <Popover>.

export type Side = 'top' | 'bottom' | 'left' | 'right'
export type Align = 'start' | 'center' | 'end'
export type Placement = Side | `${Side}-start` | `${Side}-end`

export interface Box {
  top: number
  left: number
  width: number
  height: number
}

export interface PlaceOptions {
  /** Preferred side and alignment; default bottom-start. `-end` lines up the far edges (right edge for top/bottom, see `rtl`). */
  placement?: Placement
  /** Gap between trigger and popup, px. Default 4. */
  offset?: number
  /** Least distance from the viewport edges, px. Default 8. */
  padding?: number
  /** Open on the opposite side when it has more room than the preferred one. Default true. */
  flip?: boolean
  /** Right-to-left text: `left` and `right` trade places, and so do `-start` and `-end` above and below the trigger. */
  rtl?: boolean
}

export interface Placed {
  top: number
  left: number
  side: Side
  align: Align
  /** Room on the chosen side, px: the most height (width for left/right) the popup can take and stay on screen. */
  room: number
}

export const POPOVER_OFFSET = 4
export const POPOVER_PADDING = 8

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }

export const isVertical = (s: Side) => s === 'top' || s === 'bottom'

export function parsePlacement(p: Placement = 'bottom-start'): { side: Side; align: Align } {
  const [side, align] = p.split('-') as [Side, 'start' | 'end' | undefined]
  return { side, align: align ?? 'center' }
}

const clamp = (v: number, min: number, max: number) => (max < min ? min : Math.min(Math.max(v, min), max))

export function placeFloating(anchor: Box, floating: { width: number; height: number }, viewport: { width: number; height: number }, opts: PlaceOptions = {}): Placed {
  const { offset = POPOVER_OFFSET, padding = POPOVER_PADDING, flip = true } = opts
  const want = parsePlacement(opts.placement)
  const swap = opts.rtl && isVertical(want.side)
  const align = swap && want.align !== 'center' ? (want.align === 'start' ? 'end' : 'start') : want.align
  let side = opts.rtl ? (isVertical(want.side) ? want.side : OPPOSITE[want.side]) : want.side
  const bottom = anchor.top + anchor.height
  const right = anchor.left + anchor.width
  const roomOf = (s: Side) =>
    s === 'bottom' ? viewport.height - padding - bottom - offset : s === 'top' ? anchor.top - offset - padding : s === 'right' ? viewport.width - padding - right - offset : anchor.left - offset - padding
  const need = isVertical(side) ? floating.height : floating.width
  if (flip && roomOf(side) < need && roomOf(OPPOSITE[side]) > roomOf(side)) side = OPPOSITE[side]

  let top: number
  let left: number
  if (isVertical(side)) {
    top = side === 'bottom' ? bottom + offset : anchor.top - offset - floating.height
    left = align === 'start' ? anchor.left : align === 'end' ? right - floating.width : anchor.left + (anchor.width - floating.width) / 2
  } else {
    left = side === 'right' ? right + offset : anchor.left - offset - floating.width
    top = align === 'start' ? anchor.top : align === 'end' ? bottom - floating.height : anchor.top + (anchor.height - floating.height) / 2
  }
  // Slide along the trigger to stay on screen; it only covers the trigger when neither side has the room.
  left = clamp(left, padding, viewport.width - padding - floating.width)
  top = clamp(top, padding, viewport.height - padding - floating.height)
  // Against a trigger that is itself off screen there is no more room than the screen.
  const most = (isVertical(side) ? viewport.height : viewport.width) - 2 * padding
  return { top, left, side, align, room: Math.max(0, Math.min(roomOf(side), most)) }
}

/** Where top/left 0 sits for a position:fixed element: the viewport, unless an ancestor's transform, filter or
 *  containment makes that ancestor its containing block. */
export function fixedOrigin(el: Element): { x: number; y: number } {
  for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    const s = getComputedStyle(p)
    const backdrop = s.backdropFilter || (s as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter
    if (
      (s.transform && s.transform !== 'none') ||
      (s.perspective && s.perspective !== 'none') ||
      (s.filter && s.filter !== 'none') ||
      (backdrop && backdrop !== 'none') ||
      /transform|perspective|filter/.test(s.willChange || '') ||
      /paint|layout|strict|content/.test(s.contain || '') ||
      (s.containerType && s.containerType !== 'normal')
    ) {
      const r = p.getBoundingClientRect()
      return { x: r.left + p.clientLeft - p.scrollLeft, y: r.top + p.clientTop - p.scrollTop }
    }
  }
  return { x: 0, y: 0 }
}

/** What stands for a trigger on screen: the trigger, or the "…" of the action row it is folded into while that menu is
 *  closed (ActionCorner on phones, kit/core.tsx). What the trigger opened hangs there, and focus goes back there. */
export function shownTrigger(el: Element): Element {
  if (el.getClientRects().length > 0) return el
  const corner = el.closest('[data-fold-panel]')?.parentElement
  const more = corner && Array.from(corner.children).find(c => c.hasAttribute('data-fold-more'))
  return more && more.getClientRects().length > 0 ? more : el
}

/** Focus back on a trigger whose popup closed, where the popup's own code could not put it: focus fell to the page, or
 *  onto a trigger now folded away. Focus already elsewhere (a tap on another field) stays. */
export function focusBackTo(trigger: Element | { getBoundingClientRect(): unknown } | null) {
  if (!(trigger instanceof HTMLElement) || typeof document === 'undefined') return
  const at = document.activeElement
  const shown = shownTrigger(trigger)
  if (at && at !== document.body && at.isConnected && !(at === trigger && shown !== trigger)) return
  ;(shown as HTMLElement).focus?.({ preventScroll: true })
}

/** Ancestors whose overflow can clip `el` (scroll panes, overflow-hidden boxes). */
export function clippingAncestors(el: Element): Element[] {
  const out: Element[] = []
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const s = getComputedStyle(p)
    if (/auto|scroll|hidden|clip/.test(`${s.overflow} ${s.overflowX} ${s.overflowY}`)) out.push(p)
  }
  return out
}

/** True when the trigger is scrolled out of one of its clipping ancestors. */
export function anchorClippedOut(rect: Box, ancestors: Element[]): boolean {
  const bottom = rect.top + rect.height
  const right = rect.left + rect.width
  return ancestors.some(a => {
    const r = a.getBoundingClientRect()
    // An empty box has no layout to clip by (no layout engine, or display: none).
    if (r.bottom <= r.top && r.right <= r.left) return false
    return bottom <= r.top || rect.top >= r.bottom || right <= r.left || rect.left >= r.right
  })
}
