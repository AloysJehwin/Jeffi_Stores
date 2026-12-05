'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Eyebrow, Display } from '../_ui'
import { ChevronDown } from 'lucide-react'
import clsx from 'clsx'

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
  return (
    <section className="w-full px-4 sm:px-6 lg:px-12 py-12 sm:py-20">
      <Eyebrow>{t('site.faq.eyebrow')}</Eyebrow>
      <Display className="mt-3 text-3xl sm:text-4xl lg:text-5xl max-w-xl">{t('site.faq.title')}</Display>
      <div className="mt-8 sm:mt-10 max-w-3xl space-y-3">
        {FAQS.map((item, i) => {
          const isOpen = open === i
          return (
            <div key={item.q} className="org-sand rounded-3xl sm:rounded-[2rem] overflow-hidden">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : i)}
                className="org-square flex w-full items-center justify-between gap-4 px-5 py-4 sm:px-8 sm:py-5 text-left"
              >
                <span className="min-w-0 font-display font-black text-lg text-foreground">{item.q}</span>
                <ChevronDown aria-hidden className={clsx('h-5 w-5 shrink-0 text-foreground transition-transform', isOpen && 'rotate-180')} />
              </button>
              <div className={clsx('px-5 pb-5 sm:px-8 sm:pb-6 text-base text-foreground-secondary leading-relaxed max-w-2xl', !isOpen && 'hidden')}>{item.a}</div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
