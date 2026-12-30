'use client'

import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
import Tooltip from '@/components/ui/Tooltip'
import { CardSlotContext, cardProps, tintOf, useCardSlot, type CardLook } from './card-slot'

// A page's own card in an area (widgets/WidgetArea) draws what its settings chose, as the kit's Kpi, Section and
// ChartCard do. Outside an area there is no slot and nothing changes.

/** An info mark that shows `text`. */
export function NoteMark({ text }: { text: string }) {
  return (
    <Tooltip content={text}>
      <span role="img" aria-label={text} tabIndex={0} className="ms-1 inline-flex align-middle text-foreground-muted">
        <Info className="h-3 w-3" aria-hidden />
      </span>
    </Tooltip>
  )
}

/** The icon chosen for a card, before its title. */
export const TitleIcon = ({ look }: { look?: CardLook }) => (look?.icon && !look.hideIcon ? <span className="me-1.5 inline-flex align-[-0.15em] text-foreground-muted [&_svg]:h-4 [&_svg]:w-4">{look.icon}</span> : null)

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
    /** Before a titled card's title, as Section draws it. */
    titleIcon: <TitleIcon look={look} />,
    /** A KPI tile's chosen icon, for LabelRow. */
    icon: look?.icon && !look.hideIcon ? look.icon : null,
  }
}

/** The value's text size: `[small, as written, large]`. */
export const sizeOf = (look: CardLook | undefined, [s, m, l]: readonly [string, string, string]) => (look?.size === 's' ? s : look?.size === 'l' ? l : m)

/** How many sizes smaller a card draws a figure of this length: it stays whole on one line. */
export const figureStep = (value: string) => (value.length >= 12 ? 2 : value.length >= 9 ? 1 : 0)

/** The figure's type: its size (`--kpi`), or less in a card too narrow for it (the nearest `[container-type:inline-size]`). */
export const figureFit = (value: string) => ({ fontSize: `min(var(--kpi, 22px), ${(100 / (Math.max(value.length, 1) * 0.62)).toFixed(2)}cqi)` })

/** A KPI tile's name line, with the chosen icon at its end as Kpi draws it; as written while none is chosen. */
export function LabelRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  if (!icon) return <>{children}</>
  return (
    <div className="flex items-center justify-between gap-2">
      {children}
      <span className="shrink-0 text-foreground-muted [&_svg]:w-4 [&_svg]:h-4">{icon}</span>
    </div>
  )
}

/** Cards inside a card are not cards of the area. */
export function InnerCards({ children }: { children: ReactNode }) {
  return <CardSlotContext.Provider value={null}>{children}</CardSlotContext.Provider>
}
