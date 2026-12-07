'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Eyebrow, Display } from '../_ui'
import { ChevronDown } from 'lucide-react'
import clsx from 'clsx'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Reveal } from '../_ui/motion'

interface QA {
  q: string
  a: string
}

// The domain and pricing answers come from the plans (the page passes them in).
const faqs = (t: (key: any, values?: any) => string, domainAnswer: string, pricingNote: string): QA[] => [
  { q: t('site.faq.domainQ'), a: domainAnswer },
  { q: t('site.faq.pricingQ'), a: t('site.faq.pricingA', { note: pricingNote }) },
  { q: t('site.faq.paymentsQ'), a: t('site.faq.paymentsA') },
  { q: t('site.faq.invoicesQ'), a: t('site.faq.invoicesA') },
  { q: t('site.faq.deliveryQ'), a: t('site.faq.deliveryA') },
  { q: t('site.faq.catalogueQ'), a: t('site.faq.catalogueA') },
  { q: t('site.faq.supportQ'), a: t('site.faq.supportA') },
]

export default function Faq({ domainAnswer, pricingNote }: { domainAnswer: string; pricingNote: string }) {
  const t = useTranslations('controller.ecom')
  const [open, setOpen] = useState<number | null>(0)
  const FAQS = faqs(t, domainAnswer, pricingNote)
  const reduce = useReducedMotion()
  return (
    <section className="w-full px-4 sm:px-6 lg:px-12 py-12 sm:py-20">
      <Reveal>
        <Eyebrow>{t('site.faq.eyebrow')}</Eyebrow>
        <Display className="mt-3 text-3xl sm:text-4xl lg:text-5xl max-w-xl">{t('site.faq.title')}</Display>
      </Reveal>
      <div className="mt-8 sm:mt-10 max-w-3xl space-y-3">
        {FAQS.map((item, i) => {
          const isOpen = open === i
          return (
            <Reveal key={item.q} delay={Math.min(i, 5) * 0.05}>
              <div className={clsx('rounded-3xl sm:rounded-[2rem] overflow-hidden transition-colors duration-300', isOpen ? 'bg-surface-elevated border border-[var(--org-gold)]' : 'org-sand border border-transparent')}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="org-square flex w-full items-center justify-between gap-4 px-5 py-4 sm:px-8 sm:py-5 text-left"
                >
                  <span className="min-w-0 font-display font-black text-lg text-foreground">{item.q}</span>
                  <ChevronDown aria-hidden className={clsx('h-5 w-5 shrink-0 org-burgundy-text transition-transform duration-300', isOpen && 'rotate-180')} />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={reduce ? false : { height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
                      transition={{ duration: reduce ? 0 : 0.35, ease: [0.2, 0.7, 0.2, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="px-5 pb-5 sm:px-8 sm:pb-6 text-base text-foreground-secondary leading-relaxed break-words max-w-2xl">{item.a}</div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </Reveal>
          )
        })}
      </div>
    </section>
  )
}
