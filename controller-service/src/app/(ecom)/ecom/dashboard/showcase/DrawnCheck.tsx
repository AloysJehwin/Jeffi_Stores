'use client'

import { motion, useReducedMotion } from 'motion/react'

/** A tick that is drawn as it appears. */
export default function DrawnCheck({ className, delay = 0 }: { className?: string; delay?: number }) {
  const reduce = useReducedMotion()
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay, ease: [0.2, 0.7, 0.2, 1] }} />
    </svg>
  )
}
