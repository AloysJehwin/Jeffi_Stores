'use client'

import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react'

const EASE = [0.2, 0.7, 0.2, 1] as const

/** Sandal, gold and burgundy shapes behind the hero. They drift with the scroll at different speeds. */
export function HeroShapes() {
  const reduce = useReducedMotion()
  const { scrollY } = useScroll()
  const slow = useTransform(scrollY, [0, 900], [0, reduce ? 0 : -90])
  const mid = useTransform(scrollY, [0, 900], [0, reduce ? 0 : -160])
  const fast = useTransform(scrollY, [0, 900], [0, reduce ? 0 : 120])
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <motion.div style={{ y: slow }} className="absolute -top-24 -right-36 sm:-top-40 sm:-right-24">
        <div className="ecom-float-slow org-sand h-[300px] w-[300px] rounded-[58%_42%_52%_48%/46%_56%_44%_54%] sm:h-[560px] sm:w-[560px]" />
      </motion.div>
      <motion.div style={{ y: mid }} className="absolute top-40 right-4 sm:top-56 sm:right-[22%]">
        <div className="ecom-float h-24 w-24 rounded-full border-2 border-[var(--org-gold)] sm:h-40 sm:w-40" />
      </motion.div>
      <motion.div style={{ y: fast }} className="absolute top-[58%] -left-10 sm:-left-16">
        <div className="ecom-float-slow org-burgundy-bg h-28 w-28 rounded-[46%_54%_60%_40%/55%_45%_55%_45%] opacity-90 sm:h-44 sm:w-44" />
      </motion.div>
      <motion.div style={{ y: slow }} className="absolute top-28 left-[42%] hidden sm:block">
        <div className="ecom-float org-rose h-16 w-40 rounded-full" />
      </motion.div>
      <motion.div style={{ y: mid }} className="absolute bottom-8 right-10 hidden sm:block">
        <div className="ecom-float-slow org-gold-soft h-20 w-20 rounded-full" />
      </motion.div>
      <motion.div style={{ y: fast }} className="absolute top-[34%] left-[8%] hidden lg:block">
        <div className="ecom-float h-3 w-3 rounded-full bg-[var(--org-gold)]" />
      </motion.div>
    </div>
  )
}

/** A heading line whose words rise out of a mask one after another. Reads as plain text to assistive tech. */
export function WordReveal({ text, className, delay = 0 }: { text: string; className?: string; delay?: number }) {
  const reduce = useReducedMotion()
  const words = text.split(' ')
  if (reduce) return <span className={className}>{text}</span>
  return (
    <span className={className} aria-label={text}>
      {words.map((w, i) => (
        <span key={i} aria-hidden className="inline-block overflow-hidden align-bottom pb-[0.12em] -mb-[0.12em]">
          <motion.span
            className="inline-block"
            initial={{ y: '105%', opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.7, delay: delay + i * 0.08, ease: EASE }}
          >
            {w}
            {i < words.length - 1 ? ' ' : ''}
          </motion.span>
        </span>
      ))}
    </span>
  )
}
