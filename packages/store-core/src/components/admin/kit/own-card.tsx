'use client'

import type { ReactNode } from 'react'
import { CardSlotContext, cardProps, tintOf, useCardSlot, type CardLook } from './card-slot'
import { NoteMark } from './core'

// A page's own card in an area (widgets/WidgetArea) draws what its settings chose, as the kit's Kpi, Section and
// ChartCard do. Outside an area there is no slot and nothing changes.

/** `attrs` go on the card's outermost element; a KPI-like card also draws `look` as Kpi in ./core does. */
export function useOwnCard() {
  const slot = useCardSlot()
  const look = slot?.look
  return {
    look,
    attrs: { ...cardProps(slot), style: tintOf(look) },
    /** On the value. */
    valueStyle: look?.color ? { color: look.color } : undefined,
    /** Beside the card's name. */
    note: look?.note ? <NoteMark text={look.note} /> : null,
  }
}

/** The value's text size: `[small, as written, large]`. */
export const sizeOf = (look: CardLook | undefined, [s, m, l]: readonly [string, string, string]) => (look?.size === 's' ? s : look?.size === 'l' ? l : m)

/** Cards inside a card are not cards of the area. */
export function InnerCards({ children }: { children: ReactNode }) {
  return <CardSlotContext.Provider value={null}>{children}</CardSlotContext.Provider>
}
