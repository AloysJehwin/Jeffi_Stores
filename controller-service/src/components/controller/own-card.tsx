'use client'

import type { CSSProperties, ReactNode } from 'react'
import { NoteMark } from '@/components/admin/kit/core'
import { CardSlotContext, cardProps, tintOf, useCardSlot, type CardLook } from '@/components/admin/kit/card-slot'

// Our own cards in the console and the owner portal, told by an area who they are and how to look (kit/card-slot).

export interface OwnCard {
  look: CardLook | undefined
  /** For the outermost element: the card's name in its area and its tint. */
  attrs: { 'data-widget'?: string; style?: CSSProperties }
}

export function useOwnCard(): OwnCard {
  const slot = useCardSlot()
  return { look: slot?.look, attrs: { ...cardProps(slot), style: tintOf(slot?.look) } }
}

/** The value's classes: the card's own, or the smaller or larger size chosen for it. */
export const valueSize = (look: CardLook | undefined, own: string, small: string, large: string) => (look?.size === 's' ? small : look?.size === 'l' ? large : own)

export const valueStyle = (look: CardLook | undefined): CSSProperties | undefined => (look?.color ? { color: look.color } : undefined)

/** The icon a KPI shows: the chosen one, its own, or none. */
export const iconOf = (look: CardLook | undefined, own?: ReactNode) => (look?.hideIcon ? null : (look?.icon ?? own))

/** The icon before a KPI's name: the chosen one, its own, or none. */
export function LookIcon({ look, own }: { look: CardLook | undefined; own?: ReactNode }) {
  const icon = iconOf(look, own)
  return icon ? <span className="me-1 inline-flex align-middle [&_svg]:h-3.5 [&_svg]:w-3.5">{icon}</span> : null
}

/** The info mark beside the name. */
export function LookNote({ look }: { look: CardLook | undefined }) {
  return look?.note ? <NoteMark text={look.note} /> : null
}

/** What a card holds stands in no slot of its own. */
export function NoSlot({ children }: { children: ReactNode }) {
  return <CardSlotContext.Provider value={null}>{children}</CardSlotContext.Provider>
}
