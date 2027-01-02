'use client'

import { motion, useReducedMotion, type Variants } from 'motion/react'

const EASE = [0.2, 0.7, 0.2, 1] as const
const at = (i: number) => 0.1 + i * 0.5

const seal: Variants = { hidden: { opacity: 0, y: 16 }, shown: (i: number) => ({ opacity: 1, y: 0, transition: { duration: 0.5, delay: at(i), ease: EASE } }) }
const across: Variants = { hidden: { scaleX: 0 }, shown: (i: number) => ({ scaleX: 1, transition: { duration: 0.45, delay: at(i) + 0.2, ease: EASE } }) }
const down: Variants = { hidden: { scaleY: 0 }, shown: (i: number) => ({ scaleY: 1, transition: { duration: 0.45, delay: at(i) + 0.2, ease: EASE } }) }

const still = 'motion-reduce:!transform-none motion-reduce:!opacity-100'

/** Numbered steps joined by a line that draws itself from one to the next. */
export default function HowSteps({ steps }: { steps: { title: string; text: string }[] }) {
  const reduce = useReducedMotion()
  return (
    <motion.div initial={reduce ? false : 'hidden'} whileInView="shown" viewport={{ once: true, amount: 0.3 }}>
      <ol className="grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-6">
        {steps.map((s, i) => (
          <li key={s.title} className="relative flex gap-4 md:flex-col md:items-center md:text-center">
            {i < steps.length - 1 && (
              <>
                <motion.span aria-hidden custom={i} variants={down} className={`absolute start-6 top-12 -bottom-8 w-px origin-top bg-[var(--color-border-secondary)] md:hidden ${still}`} />
                <motion.span aria-hidden custom={i} variants={across} className={`absolute top-6 hidden h-px origin-left rtl:origin-right bg-[var(--color-border-secondary)] md:block md:start-[calc(50%+1.5rem)] md:w-[calc(100%-1.5rem)] ${still}`} />
              </>
            )}
            <motion.span custom={i} variants={seal} className={`grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--org-action)] text-white font-display text-lg font-black ${still}`}>
              {i + 1}
            </motion.span>
            <motion.div custom={i} variants={seal} className={`min-w-0 break-words md:w-full md:max-w-xs ${still}`}>
              <h3 className="font-display text-xl font-black text-foreground">{s.title}</h3>
              <p className="mt-1.5 text-sm sm:text-base text-foreground-secondary">{s.text}</p>
            </motion.div>
          </li>
        ))}
      </ol>
    </motion.div>
  )
}
