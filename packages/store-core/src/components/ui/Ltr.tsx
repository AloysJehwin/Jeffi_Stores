import type { ReactNode } from 'react'

/** Keeps a code (an order number, a postcode, a phone number, an SKU) or a chart left to right inside right-to-left text. */
export default function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <bdi dir="ltr" className={className}>
      {children}
    </bdi>
  )
}
