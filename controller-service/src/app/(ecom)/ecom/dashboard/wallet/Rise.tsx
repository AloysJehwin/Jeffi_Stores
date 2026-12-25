'use client'

import type { ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'

const TAGS = { div: motion.div, li: motion.li, tr: motion.tr }

/** Rises in on mount, the `i`th a beat after the one before; a new `key` replays it (the page crossfade). Server and
 *  client pass the same styles (reduced motion only zeroes the timing), so a server-rendered row never stays hidden. */
export default function Rise({ as = 'div', i = 0, y = 10, className, listCard, children }: { as?: keyof typeof TAGS; i?: number; y?: number; className?: string; listCard?: boolean; children: ReactNode }) {
  const reduce = useReducedMotion()
  const Tag = TAGS[as] as typeof motion.div
  return (
    <Tag
      data-list-card={listCard ? '' : undefined}
      className={className}
      initial={{ opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduce ? { duration: 0 } : { duration: 0.45, delay: Math.min(i, 12) * 0.05, ease: [0.2, 0.7, 0.2, 1] }}
    >
      {children}
    </Tag>
  )
}
