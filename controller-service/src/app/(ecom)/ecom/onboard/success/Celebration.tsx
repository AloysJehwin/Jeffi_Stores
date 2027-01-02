'use client'

import { motion, useReducedMotion } from 'motion/react'
import { EASE } from '../fx'

/** A gold ring, then a check, each drawing itself once. */
export function DrawCheck() {
  const reduce = useReducedMotion()
  const draw = (delay: number, duration: number) => ({
    initial: { pathLength: 0, opacity: 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: reduce ? { duration: 0 } : { pathLength: { delay, duration, ease: EASE }, opacity: { delay, duration: 0.1 } },
  })
  return (
    <svg viewBox="0 0 64 64" className="h-16 w-16 shrink-0 sm:h-20 sm:w-20" fill="none" aria-hidden>
      <motion.circle cx="32" cy="32" r="29" stroke="var(--org-accent)" strokeWidth="2.5" {...draw(0.15, 0.8)} />
      <motion.path d="M20 33.5l8 8 16-17" stroke="var(--org-action)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" {...draw(0.7, 0.45)} />
    </svg>
  )
}
