'use client'

import { forwardRef, useCallback, useRef, type CSSProperties, type ForwardedRef, type HTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAnchoredPosition, usePopoverDismiss, type AnchoredOptions, type AnchorTarget, type DismissReason } from '@/hooks/useAnchoredPosition'
import { OnePopupScope, useOnePopup } from '@/hooks/useOnePopup'
import { isVertical } from '@/lib/shared/anchor'
import { portalRoot } from '@/lib/shared/portal-root'

export interface PopoverProps extends AnchoredOptions, Omit<HTMLAttributes<HTMLElement>, 'style' | 'children'> {
  open: boolean
  /** The trigger (ref or element), or a virtual anchor such as a cursor point. */
  anchor: AnchorTarget
  /** Press outside the popup and its trigger, or Escape. Leave it out when the caller closes the popup itself. */
  onDismiss?: (reason: DismissReason) => void
  /** Portal to the page root (default), so scroll panes and stacking contexts can't clip or cover it. */
  portal?: boolean
  /** Cap the height to the room on the open side; the popup scrolls. */
  fit?: boolean
  /** Default 9999, above dialogs. Pass less than 1000 when the popup stays open under a dialog it opened. */
  zIndex?: number
  as?: 'div' | 'ul' | 'span'
  style?: CSSProperties
  children?: ReactNode | ((side: 'top' | 'bottom' | 'left' | 'right', arrow: number) => ReactNode)
}

function setRefs<T>(el: T, ...refs: (ForwardedRef<T> | ((el: T) => void) | undefined)[]) {
  for (const r of refs) {
    if (typeof r === 'function') r(el)
    else if (r) r.current = el
  }
}

/** A popup anchored to its trigger: placed by side and alignment with a small gap, flipped to the side with room,
 *  kept on screen, following scroll and resize. Carries data-popover and data-side. One with onDismiss is one pop-up at
 *  a time (useOnePopup): opening it closes the others, except those it sits in. */
const Popover = forwardRef<HTMLElement, PopoverProps>(function Popover(
  { open, anchor, placement, offset, padding, flip, sameWidth, aboveKeyboard, onDismiss, portal = true, fit, zIndex = 9999, as = 'div', style, children, onPointerDownCapture, onKeyDown, ...rest },
  ref
) {
  const pos = useAnchoredPosition(open, anchor, { placement, offset, padding, flip, sameWidth, aboveKeyboard })
  const elRef = useRef<HTMLElement | null>(null)
  const dismiss = usePopoverDismiss(open, onDismiss, anchor, elRef)
  const one = useOnePopup(open, onDismiss && (() => onDismiss('outside')))
  const setRef = useCallback((el: HTMLElement | null) => setRefs(el, pos.ref, ref, elRef), [pos.ref, ref])
  if (!open || typeof document === 'undefined') return null
  const info = pos.info
  const Tag = as as 'div'
  const node = (
    <Tag
      ref={setRef}
      data-popover=""
      data-side={info?.side}
      {...rest}
      style={{
        position: 'fixed',
        zIndex,
        ...(fit && info && isVertical(info.side) ? { maxHeight: info.room, overflowY: 'auto' } : null),
        ...style,
      }}
      onPointerDownCapture={e => {
        dismiss.onPointerDownCapture(e)
        onPointerDownCapture?.(e)
      }}
      onKeyDown={e => {
        onKeyDown?.(e)
        dismiss.onKeyDown(e)
      }}
    >
      <OnePopupScope value={one}>{typeof children === 'function' ? children(info?.side ?? 'bottom', info?.arrow ?? 0) : children}</OnePopupScope>
    </Tag>
  )
  return portal ? createPortal(node, portalRoot()) : node
})

export default Popover
