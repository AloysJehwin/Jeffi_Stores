'use client'

import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, TouchEvent as ReactTouchEvent } from 'react'
import {
  KeyboardCode,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  closestCorners,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DraggableNode,
  type KeyboardSensorOptions,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { isContainerId } from './board-logic'

// Drag setup shared by the board and the backlog.

// A press on a control inside a card (its key link, its menu, a checkbox) is that control's, not a drag.
const onControl = (t: EventTarget | null) => t instanceof Element && !!t.closest('a, button, input, textarea, select, [role="menu"]')

/** Mouse and pen only: touch goes to the TouchSensor, whose press delay keeps scrolling free. */
class DeskPointerSensor extends PointerSensor {
  static activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: ({ nativeEvent: e }: ReactPointerEvent) => e.isPrimary && e.button === 0 && e.pointerType !== 'touch' && !onControl(e.target),
    },
  ]
}

class PressTouchSensor extends TouchSensor {
  static activators = [
    {
      eventName: 'onTouchStart' as const,
      handler: ({ nativeEvent: e }: ReactTouchEvent) => e.touches.length <= 1 && !onControl(e.target),
    },
  ]
}

/** Only when the card itself has focus: Space on its checkbox or menu button is theirs. */
class CardKeyboardSensor extends KeyboardSensor {
  static activators = [
    {
      eventName: 'onKeyDown' as const,
      handler: (e: ReactKeyboardEvent, opts: KeyboardSensorOptions, ctx: { active: DraggableNode }) =>
        e.target === e.currentTarget && !!KeyboardSensor.activators[0]?.handler(e, opts, ctx),
    },
  ]
}

/** Space picks up and drops, arrows move, Escape cancels; Enter stays free to open the issue. */
export function useDragSensors() {
  return useSensors(
    useSensor(DeskPointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(PressTouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(CardKeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: [KeyboardCode.Space], cancel: [KeyboardCode.Esc], end: [KeyboardCode.Space, KeyboardCode.Enter] },
    })
  )
}

/** A card under the pointer wins over the column around it; an empty column is hit by its own box. */
export const collide: CollisionDetection = args => {
  const hits = pointerWithin(args)
  const pool = hits.length ? hits : rectIntersection(args)
  const items = pool.filter(c => !isContainerId(c.id))
  if (items.length) return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter(d => items.some(c => c.id === d.id)) })
  return pool.length ? pool : closestCorners(args)
}

/** Below the middle of the card it is over, the dragged card goes after it. */
export function droppedBelow(active: { rect: { current: { translated: { top: number; height: number } | null } } }, over: { rect: { top: number; height: number } }) {
  const r = active.rect.current.translated
  return !!r && r.top + r.height / 2 > over.rect.top + over.rect.height / 2
}
