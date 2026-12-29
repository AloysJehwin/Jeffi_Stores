'use client'

import { createContext, useContext, type ReactNode } from 'react'

// The adjustable card a component stands in (widgets/WidgetArea gives each of its children one). A card component
// spreads cardProps on its outermost element, so a press on it opens its settings, and draws what was chosen.

export interface CardLook {
  /** Colour of the value (any CSS colour). */
  color?: string
  /** The card takes `color` softly as its background. */
  tint?: boolean
  size?: 's' | 'l'
  hideDelta?: boolean
  hideSub?: boolean
  hideIcon?: boolean
  icon?: ReactNode
  /** Text of an info mark beside the name. */
  note?: string
  /** Already-resolved path the card links to. */
  href?: string
  /** Under the value: further values, a small line, a goal. */
  after?: ReactNode
}

export interface CardSlot {
  id: string
  look?: CardLook
}

export const CardSlotContext = createContext<CardSlot | null>(null)

export const useCardSlot = () => useContext(CardSlotContext)

export const cardProps = (slot: CardSlot | null | undefined) => (slot ? { 'data-widget': slot.id } : undefined)

/** Background and edge of a tinted card. */
export const tintOf = (look: CardLook | undefined) =>
  look?.tint && look.color
    ? { backgroundColor: `color-mix(in srgb, ${look.color} 10%, var(--color-surface-elevated))`, borderColor: `color-mix(in srgb, ${look.color} 35%, var(--color-border))` }
    : undefined
