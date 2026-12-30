import type { ReactNode } from 'react'

/** Keeps a code (an order number, a postcode, a phone number, an SKU) or a chart left to right inside right-to-left text. */
export default function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <bdi dir="ltr" className={className}>
      {children}
    </bdi>
  )
}

/** A title or a field's value as data has it: plain text keeps its own direction ("#ORD-1", "10115 Berlin"). */
export const ownWay = (value: ReactNode) => (typeof value === 'string' ? <bdi>{value}</bdi> : value)
