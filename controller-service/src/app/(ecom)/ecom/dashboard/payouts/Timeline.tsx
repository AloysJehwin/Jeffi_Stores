'use client'

import type { ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import Rise from '../wallet/Rise'

/** A thread that draws itself down the payouts, each appearing as it passes. */
export default function Timeline({ items }: { items: { key: string; dot: string; body: ReactNode }[] }) {
  const reduce = useReducedMotion()
  return (
    <ol className="relative">
      <motion.span
        aria-hidden
        className="absolute bottom-2 start-[5px] top-2 w-0.5 origin-top rounded-full"
        style={{ background: 'linear-gradient(180deg, var(--org-gold), var(--org-burgundy))' }}
        initial={{ scaleY: 0 }}
        animate={{ scaleY: 1 }}
        transition={reduce ? { duration: 0 } : { duration: Math.min(1.4, 0.4 + items.length * 0.08), ease: [0.2, 0.7, 0.2, 1] }}
      />
      {items.map((it, i) => (
        <Rise as="li" key={it.key} i={i} className="relative pb-5 ps-7 last:pb-0">
          <span aria-hidden className={`absolute start-0 top-1.5 h-3 w-3 rounded-full ring-4 ring-[var(--color-surface-elevated)] ${it.dot}`} />
          {it.body}
        </Rise>
      ))}
    </ol>
  )
}
