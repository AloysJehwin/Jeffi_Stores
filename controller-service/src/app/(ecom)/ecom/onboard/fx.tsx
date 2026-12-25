'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Check } from 'lucide-react'

// Onboarding's own motion pieces; the shared kit is in ../_ui/motion.
export const EASE = [0.2, 0.7, 0.2, 1] as const

/** Another step starts at its top, not where the last one was scrolled to. The first one stays where the browser put it. */
export function useStartAtTop(step: unknown) {
  const last = useRef(step)
  useEffect(() => {
    if (last.current === step) return
    last.current = step
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [step])
}

/** A step change: forward slides left, back slides right. It settles at `transform: none`, so fixed overlays inside still work. */
export function StepSlide({ index, children, room = '-mx-3 px-3' }: { index: number; children: ReactNode; room?: string }) {
  const reduce = useReducedMotion()
  const [nav, setNav] = useState({ index, dir: 1 })
  if (nav.index !== index) setNav({ index, dir: index > nav.index ? 1 : -1 })
  const variants = {
    enter: (dir: number) => ({ opacity: reduce ? 1 : 0, x: reduce ? 0 : dir * 28 }),
    center: { opacity: 1, x: 0 },
    exit: (dir: number) => ({ opacity: reduce ? 1 : 0, x: reduce ? 0 : dir * -20, transition: { duration: reduce ? 0 : 0.16 } }),
  }
  return (
    // The side room keeps focus rings and card shadows from being clipped while the width is.
    <div className={`min-w-0 overflow-x-clip ${room}`}>
      <AnimatePresence mode="wait" initial={false} custom={nav.dir}>
        <motion.div key={index} custom={nav.dir} variants={variants} initial="enter" animate="center" exit="exit" transition={{ duration: reduce ? 0 : 0.4, ease: EASE }}>
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

/** A check that pops in: finished steps, chosen cards, finished uploads. */
export function PopCheck({ className = '', iconClassName = 'h-3 w-3', delay = 0 }: { className?: string; iconClassName?: string; delay?: number }) {
  const reduce = useReducedMotion()
  return (
    <motion.span
      aria-hidden
      initial={{ scale: 0.4, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={reduce ? { duration: 0 } : { duration: 0.35, delay, ease: [0.3, 1.5, 0.6, 1] }}
      className={`flex shrink-0 items-center justify-center rounded-full ${className}`}
    >
      <Check className={iconClassName} strokeWidth={3} />
    </motion.span>
  )
}
