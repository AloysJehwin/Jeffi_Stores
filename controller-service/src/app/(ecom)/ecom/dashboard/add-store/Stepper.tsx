'use client'

import { useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Check, ChevronDown } from 'lucide-react'

const EASE = [0.2, 0.7, 0.2, 1] as const

export type Step = { id: string; title: string; body?: ReactNode; more?: ReactNode }

function Node({ n, done, now }: { n: number; done: boolean; now: boolean }) {
  return (
    <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? 'org-accent-bg' : now ? 'org-amber-soft org-amber-text ring-2 ring-[color:var(--org-coral)]' : 'org-mist text-foreground-muted'}`}>
      {done ? <Check className="h-4 w-4" aria-hidden /> : n}
    </span>
  )
}

/**
 * The way to a live store: a bar that fills to the step in hand. Steps with a `body` are listed in full and open for
 * more; without one they sit in a row over `children`, which slides in.
 */
export default function Stepper({ steps, at, label, children }: { steps: Step[]; at: number; label: string; children?: ReactNode }) {
  const reduce = useReducedMotion()
  const [open, setOpen] = useState(at)
  const detailed = steps.some(s => s.body)
  const share = at >= steps.length ? 1 : (at + 0.5) / steps.length
  return (
    <div className="space-y-4">
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={Math.min(at + 1, steps.length)} className="org-mist h-2 overflow-hidden rounded-full">
        <motion.div
          className="h-full rounded-full"
          style={{ background: 'linear-gradient(90deg, var(--org-accent), var(--org-coral))' }}
          initial={reduce ? false : { width: '0%' }}
          animate={{ width: `${share * 100}%` }}
          transition={{ duration: 0.9, ease: EASE }}
        />
      </div>
      {detailed ? (
        <ol className="space-y-2">
          {steps.map((s, i) => {
            const isOpen = open === i
            return (
              <motion.li
                key={s.id}
                initial={reduce ? false : { opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.45, delay: i * 0.09, ease: EASE }}
                className={`rounded-2xl max-md:rounded-xl border bg-surface-elevated ${isOpen ? 'border-[color:var(--org-coral)]' : 'border-border-default'}`}
              >
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? -1 : i)} className="flex w-full min-w-0 items-center gap-3 rounded-2xl max-md:rounded-xl px-4 py-3 text-start">
                  <Node n={i + 1} done={i < at} now={i === at} />
                  <span className="min-w-0 flex-1 break-words text-sm font-semibold text-foreground">{s.title}</span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-foreground-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
                </button>
                <div className="break-words px-4 pb-3 text-sm text-foreground-secondary sm:ps-[3.75rem]">{s.body}</div>
                <AnimatePresence initial={false}>
                  {isOpen && s.more && (
                    <motion.div key="more" initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden">
                      <div className="org-amber-soft mx-4 mb-3 break-words rounded-xl px-3 py-2 text-xs text-foreground sm:ms-[3.75rem]">{s.more}</div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.li>
            )
          })}
        </ol>
      ) : (
        <ol className="grid auto-cols-fr grid-flow-col gap-1">
          {steps.map((s, i) => (
            <li key={s.id} aria-current={i === at ? 'step' : undefined} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
              <Node n={i + 1} done={i < at} now={i === at} />
              <span className={`min-w-0 max-w-full break-words text-xs ${i <= at ? 'font-medium text-foreground' : 'text-foreground-muted'}`}>{s.title}</span>
            </li>
          ))}
        </ol>
      )}
      {children && (
        <AnimatePresence mode="wait">
          <motion.div key={at} initial={reduce ? false : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, x: -24 }} transition={{ duration: 0.45, ease: EASE }}>
            {children}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  )
}
