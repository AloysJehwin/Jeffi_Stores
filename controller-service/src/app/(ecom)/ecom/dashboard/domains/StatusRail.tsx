'use client'

import { motion, useReducedMotion } from 'motion/react'
import { Check, Clock, Loader2 } from 'lucide-react'

const EASE = [0.2, 0.7, 0.2, 1] as const

/**
 * A domain's checks as a rail: passed steps fill in one after another, the one being worked on is gold (spinning while
 * `busy`), and once every step has passed the last one pulses. Down the side on a phone, across from sm up.
 */
export default function StatusRail({ steps, at, busy = false, className = '' }: {
  steps: { id: string; label: string }[]
  /** How many steps have passed; steps.length means live. */
  at: number
  busy?: boolean
  className?: string
}) {
  const reduce = useReducedMotion()
  const live = at >= steps.length
  return (
    <ol className={`flex flex-col sm:flex-row ${className}`}>
      {steps.map((s, i) => {
        const done = i < at
        const now = i === at
        const delay = reduce ? 0 : i * 0.12
        const Waiting = busy ? Loader2 : Clock
        return (
          <li key={s.id} aria-current={now ? 'step' : undefined} className="relative flex min-w-0 items-start gap-2.5 pb-3 last:pb-0 sm:flex-1 sm:flex-col sm:gap-1.5 sm:pb-0">
            {i < steps.length - 1 && (
              <span aria-hidden className="org-sand absolute bottom-0 start-[0.6875rem] top-6 w-0.5 overflow-hidden sm:bottom-auto sm:start-7 sm:end-1 sm:top-[0.6875rem] sm:h-0.5 sm:w-auto">
                {done && (
                  <motion.span
                    className="block h-full w-full origin-top sm:origin-left sm:rtl:origin-right"
                    style={{ background: 'var(--org-burgundy)' }}
                    initial={reduce ? false : { scaleX: 0, scaleY: 0 }}
                    animate={{ scaleX: 1, scaleY: 1 }}
                    transition={{ duration: 0.4, delay: delay + 0.1, ease: EASE }}
                  />
                )}
              </span>
            )}
            <motion.span
              key={done ? 'done' : now ? 'now' : 'next'}
              initial={reduce ? false : { scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.35, delay, ease: EASE }}
              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? 'org-burgundy-bg' : now ? 'org-gold-soft org-gold-text ring-1 ring-[color:var(--org-gold)]' : 'org-sand text-foreground-muted'}`}
            >
              {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : now ? <Waiting className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden /> : <span className="text-[10px] font-semibold">{i + 1}</span>}
            </motion.span>
            <span className={`flex min-w-0 max-w-full items-center gap-2 break-words pt-1 text-xs sm:pe-2 sm:pt-0 ${done || now ? 'text-foreground' : 'text-foreground-muted'}`}>
              <span className="min-w-0 break-words">{s.label}</span>
              {live && i === steps.length - 1 && <span aria-hidden className="ecom-live-dot shrink-0" />}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
