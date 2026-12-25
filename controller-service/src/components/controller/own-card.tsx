'use client'

import type { CSSProperties, ReactNode } from 'react'
import type { CardLook } from '@/components/admin/kit/card-slot'
import { NoteMark } from '@/components/admin/kit/own-card'

// How the console's and the owner portal's own cards draw what an area chose for them (kit/own-card tells them).
export { useOwnCard, InnerCards as NoSlot } from '@/components/admin/kit/own-card'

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
