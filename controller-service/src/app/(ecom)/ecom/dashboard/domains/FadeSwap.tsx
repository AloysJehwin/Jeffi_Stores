'use client'

import type { ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

/** Crossfades a status chip when what it says changes (`id`); the first one is simply there. */
export default function FadeSwap({ id, children, className = '' }: { id: string; children: ReactNode; className?: string }) {
  const reduce = useReducedMotion()
  if (reduce) return <span className={`inline-flex max-w-full ${className}`}>{children}</span>
  return (
    <span className={`relative inline-flex max-w-full ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={id} className="inline-flex max-w-full" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.92 }} transition={{ duration: 0.3 }}>
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
