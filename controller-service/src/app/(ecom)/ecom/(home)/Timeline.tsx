'use client'

import { useRef } from 'react'
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react'
import { Rocket, Settings2, Sprout, UserPlus, type LucideIcon } from 'lucide-react'

const ICONS: Record<string, LucideIcon> = { UserPlus, Settings2, Rocket, Sprout }
const EASE = [0.2, 0.7, 0.2, 1] as const

export interface TimelineStep {
  n: number
  title: string
  copy: string
  icon: string
}

/** Steps on a thread that draws itself as the section scrolls into view: down the side on a phone, across on wider screens. */
export default function Timeline({ steps }: { steps: TimelineStep[] }) {
  const ref = useRef<HTMLOListElement>(null)
  const reduce = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 75%', 'end 55%'] })
  const draw = useTransform(scrollYProgress, [0, 1], [0, 1])
  const full = reduce ? 1 : undefined
  return (
    <ol ref={ref} className="relative mt-10 grid grid-cols-1 gap-10 sm:mt-14 md:grid-cols-4 md:gap-6">
      <div aria-hidden className="absolute start-6 top-6 bottom-6 w-px bg-border-default md:hidden">
        <motion.div className="h-full w-full origin-top bg-[var(--org-coral)]" style={{ scaleY: full ?? draw }} />
      </div>
      <div aria-hidden className="absolute left-[12.5%] right-[12.5%] top-7 hidden h-px bg-border-default md:block">
        <motion.div className="h-full w-full origin-left rtl:origin-right bg-[var(--org-coral)]" style={{ scaleX: full ?? draw }} />
      </div>
      {steps.map((s, i) => {
        const Icon = ICONS[s.icon] ?? Rocket
        const last = i === steps.length - 1
        return (
          <motion.li
            key={s.n}
            className="relative flex items-start gap-5 md:flex-col md:items-center md:text-center"
            initial={reduce ? false : { opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.6, delay: i * 0.08, ease: EASE }}
          >
            <span
              className={`relative z-10 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full ring-4 ring-[var(--color-surface)] md:h-14 md:w-14 ${last ? 'ecom-accent-bg' : 'org-accent-bg'}`}
            >
              <Icon className="h-5 w-5" aria-hidden />
              <span className="absolute -top-1 -end-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--org-coral)] text-[11px] font-black text-[var(--org-band)]">{s.n}</span>
            </span>
            <div className="min-w-0 break-words md:mt-5">
              <h3 className="font-display font-black text-xl text-foreground">{s.title}</h3>
              <p className="mt-2 text-base leading-relaxed text-foreground-secondary">{s.copy}</p>
            </div>
          </motion.li>
        )
      })}
    </ol>
  )
}
