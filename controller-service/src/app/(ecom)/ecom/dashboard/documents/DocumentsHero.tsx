'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowRight, Check } from 'lucide-react'
import { Zari } from '../../_ui/motion'
import { DOCUMENT_POINT_KEYS, DOCUMENT_POINT_KEYS_ABROAD, InvoicePreview } from '../../_ui/service-previews'
import { useIndiaStore, useStoreCurrency } from '@controller/components/ecom/StoreRegion'

const SHEET = 'absolute inset-x-0 inset-y-8 rounded-2xl border border-border-default transition-transform duration-500 motion-reduce:transition-none'

// i18n-keys: controller.ecom.site.apiPoints.documents.*
/** What the API renders: a sample invoice on a stack of papers that fans out on hover or tap. */
export default function DocumentsHero() {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const india = useIndiaStore()
  const currency = useStoreCurrency()
  const [open, setOpen] = useState(false)
  return (
    <section className="overflow-hidden rounded-[2rem] org-sand">
      <Zari />
      <div className="grid grid-cols-1 gap-6 max-md:gap-4 p-5 max-md:p-4 sm:p-8 md:grid-cols-[minmax(0,1fr)_20rem] md:items-center">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest org-burgundy-text">{t('site.api.documentsEyebrow')}</p>
          <h2 className="mt-2 font-display text-2xl font-black leading-tight text-foreground [overflow-wrap:anywhere] sm:text-3xl">{t('site.api.documentsTitle')}</h2>
          <ul className="mt-5 space-y-2.5 text-sm text-foreground-secondary">
            {(india ? DOCUMENT_POINT_KEYS : DOCUMENT_POINT_KEYS_ABROAD).map((k, i) => (
              <motion.li key={k} className="flex items-start gap-2.5"
                initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.1 + i * 0.07, ease: [0.2, 0.7, 0.2, 1] }}>
                <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 org-burgundy-text" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{t(k)}</span>
              </motion.li>
            ))}
          </ul>
          <Link href="/dashboard/api-keys" className="ecom-sheen mt-6 inline-flex min-h-11 max-md:min-h-control max-w-full items-center gap-2 rounded-full ecom-accent-bg px-5 text-sm font-semibold ecom-focus">
            <span className="truncate">{t('site.api.getKey')}</span>
            <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
          </Link>
        </div>

        <div className="mx-auto w-full min-w-0 max-w-[20rem] px-4">
          <div className="group relative py-8">
            <div aria-hidden className={`${SHEET} org-gold-soft ${open ? '-translate-x-4 -rotate-[9deg]' : '-rotate-3 group-hover:-translate-x-4 group-hover:-rotate-[9deg]'}`} />
            <div aria-hidden className={`${SHEET} org-rose ${open ? 'translate-x-4 rotate-[9deg]' : 'rotate-3 group-hover:translate-x-4 group-hover:rotate-[9deg]'}`} />
            <InvoicePreview currency={india ? undefined : currency} className={`relative transition-transform duration-500 motion-reduce:transition-none ${open ? '-translate-y-2' : 'group-hover:-translate-y-2'}`} />
            <button type="button" aria-pressed={open} aria-label={t('documents.fanOut')} onClick={() => setOpen(v => !v)} className="absolute inset-0 rounded-2xl ecom-focus" />
          </div>
          <p className="text-center text-[11px] text-foreground-muted">{t('documents.sample')}</p>
        </div>
      </div>
    </section>
  )
}
