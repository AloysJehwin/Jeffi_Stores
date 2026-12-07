'use client'

import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import DrawnCheck from '../../DrawnCheck'

const EASE = [0.2, 0.7, 0.2, 1] as const

/** The way to the owner's own domain, filling in as far as the site has got. */
export default function DomainSteps({ published, connected, live }: { published: boolean; connected: boolean; live: boolean }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const steps = [
    { id: 'publish', done: published },
    { id: 'connect', done: connected },
    { id: 'live', done: connected && live },
  ]
  const current = steps.findIndex(s => !s.done)

  return (
    // i18n-keys: controller.ecom.showcase.domain.steps.*
    <ol className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-0">
      {steps.map((s, i) => (
        <li key={s.id} aria-current={i === current ? 'step' : undefined} className="relative flex min-w-0 flex-1 items-center gap-3 sm:flex-col sm:px-2 sm:text-center">
          {i > 0 && (
            <span aria-hidden className="absolute right-1/2 top-5 hidden h-0.5 w-full overflow-hidden bg-surface-secondary sm:block">
              <motion.span
                className="block h-full ecom-accent-bg"
                style={{ originX: 0 }}
                initial={reduce ? false : { scaleX: 0 }}
                animate={{ scaleX: steps[i - 1].done ? 1 : 0 }}
                transition={{ duration: 0.5, delay: reduce ? 0 : i * 0.35, ease: EASE }}
              />
            </span>
          )}
          <motion.span
            aria-hidden
            className={`relative z-10 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 font-display text-sm font-black ${s.done ? 'ecom-accent-bg border-transparent text-white' : 'bg-surface-elevated text-foreground-secondary border-border-default'}`}
            style={i === current ? { borderColor: 'var(--org-burgundy)' } : undefined}
            initial={reduce ? false : { scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.4, delay: reduce ? 0 : i * 0.35, ease: EASE }}
          >
            {s.done ? <DrawnCheck className="h-5 w-5" delay={i * 0.35 + 0.2} /> : i + 1}
          </motion.span>
          <span className={`min-w-0 max-w-full break-words text-sm ${i === current ? 'font-bold text-foreground' : 'text-foreground-secondary'}`}>{t(`showcase.domain.steps.${s.id}`)}</span>
        </li>
      ))}
    </ol>
  )
}
