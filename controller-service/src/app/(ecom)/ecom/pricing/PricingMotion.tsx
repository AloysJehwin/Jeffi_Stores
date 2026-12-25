'use client'

import { useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Plus } from 'lucide-react'

const EASE = [0.2, 0.7, 0.2, 1] as const

/** A comparison-table row that fades in as it scrolls into view. */
export function ScrollRow({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion()
  if (reduce) return <tr className={className}>{children}</tr>
  return (
    <motion.tr
      className={className}
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.4 }}
      transition={{ duration: 0.45, ease: EASE }}
    >
      {children}
    </motion.tr>
  )
}

/** The same for the stacked (mobile) rows. */
export function ScrollItem({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion()
  if (reduce) return <li className={className}>{children}</li>
  return (
    <motion.li
      className={className}
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.4 }}
      transition={{ duration: 0.45, ease: EASE }}
    >
      {children}
    </motion.li>
  )
}

/** Questions that open with a smooth height animation; one open at a time. */
export function FaqList({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const reduce = useReducedMotion()
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {items.map(({ q, a }, i) => {
        const isOpen = open === i
        return (
          <div key={q} className="rounded-3xl sm:rounded-[2rem] org-sand">
            <h3>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={`faq-${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
                className="flex min-h-[44px] w-full items-center justify-between gap-4 px-5 py-4 text-start font-display text-lg font-black text-foreground sm:px-8 sm:py-5"
              >
                {q}
                <Plus aria-hidden className={`h-5 w-5 shrink-0 text-foreground-muted transition-transform duration-300 ${isOpen ? 'rotate-45' : ''}`} />
              </button>
            </h3>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  id={`faq-${i}`}
                  initial={reduce ? false : { height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  transition={{ duration: reduce ? 0 : 0.35, ease: EASE }}
                  className="overflow-hidden"
                >
                  <p className="px-5 pb-5 text-sm text-foreground-secondary sm:px-8">{a}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )
      })}
    </div>
  )
}

/** A small decorative page illustration for Showcase. */
export function ShowcaseArt() {
  const reduce = useReducedMotion()
  return (
    <svg aria-hidden viewBox="0 0 160 100" className="h-24 w-40" fill="none">
      <rect x="6" y="6" width="148" height="88" rx="14" fill="var(--org-sand)" />
      <rect x="6" y="6" width="148" height="18" rx="9" fill="var(--org-burgundy)" />
      <circle cx="18" cy="15" r="3" fill="var(--org-gold-soft)" />
      <circle cx="28" cy="15" r="3" fill="var(--org-gold-soft)" />
      <motion.rect
        x="16" y="34" width="60" height="50" rx="8" fill="var(--org-gold-soft)"
        animate={reduce ? undefined : { y: [34, 30, 34] }}
        transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
      />
      <rect x="86" y="36" width="56" height="7" rx="3.5" fill="var(--org-burgundy)" />
      <rect x="86" y="50" width="44" height="5" rx="2.5" fill="var(--org-rose-deep)" />
      <rect x="86" y="60" width="50" height="5" rx="2.5" fill="var(--org-rose-deep)" />
      <motion.rect
        x="86" y="72" width="30" height="12" rx="6" fill="var(--org-gold)"
        animate={reduce ? undefined : { opacity: [1, 0.6, 1] }}
        transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
      />
    </svg>
  )
}

/** A small decorative message-bubbles-and-document illustration for the API. */
export function ApiArt() {
  const reduce = useReducedMotion()
  const bob = (delay: number) => (reduce ? {} : { animate: { y: [0, -4, 0] }, transition: { duration: 4, repeat: Infinity, ease: 'easeInOut' as const, delay } })
  return (
    <svg aria-hidden viewBox="0 0 160 100" className="h-24 w-40" fill="none">
      <motion.g {...bob(0)}>
        <rect x="8" y="10" width="74" height="26" rx="13" fill="var(--org-burgundy)" />
        <rect x="20" y="20" width="40" height="5" rx="2.5" fill="var(--org-gold-soft)" />
      </motion.g>
      <motion.g {...bob(0.8)}>
        <rect x="52" y="44" width="70" height="24" rx="12" fill="var(--org-gold-soft)" />
        <rect x="64" y="54" width="36" height="5" rx="2.5" fill="var(--org-burgundy)" />
      </motion.g>
      <motion.g {...bob(1.6)}>
        <rect x="110" y="8" width="42" height="56" rx="8" fill="var(--org-sand)" />
        <rect x="118" y="18" width="26" height="4" rx="2" fill="var(--org-burgundy)" />
        <rect x="118" y="28" width="20" height="4" rx="2" fill="var(--org-rose-deep)" />
        <rect x="118" y="38" width="24" height="4" rx="2" fill="var(--org-rose-deep)" />
        <circle cx="140" cy="54" r="5" fill="var(--org-gold)" />
      </motion.g>
      <path d="M10 88h140" stroke="var(--org-gold)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}
