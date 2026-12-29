'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check } from 'lucide-react'
import { Zari } from '../../_ui/motion'
import { DOCUMENT_POINT_KEYS, DOCUMENT_POINT_KEYS_ABROAD, InvoicePreview } from '../../_ui/service-previews'
import { useIndiaStore, useStoreCurrency } from '@controller/components/ecom/StoreRegion'

const SHEET = 'absolute inset-x-0 inset-y-8 rounded-2xl max-md:rounded-xl border border-border-default transition-transform duration-500 motion-reduce:transition-none'

// i18n-keys: controller.ecom.site.apiPoints.documents.*
/** What the API renders: a sample invoice on a stack of papers that fans out on hover or tap. */
export default function DocumentsHero() {
  const t = useTranslations('controller.ecom')
  const india = useIndiaStore()
  const currency = useStoreCurrency()
  const [open, setOpen] = useState(false)
  return (
    <section className="overflow-hidden rounded-2xl max-md:rounded-xl org-sand">
      <Zari />
      <div className="grid grid-cols-1 gap-6 max-md:gap-4 p-5 max-md:p-4 sm:p-8 md:grid-cols-[minmax(0,1fr)_20rem] md:items-center">
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-black leading-tight text-foreground [overflow-wrap:anywhere] sm:text-3xl">{t('site.api.documentsTitle')}</h2>
          <ul className="mt-5 space-y-2.5 text-sm text-foreground-secondary">
            {(india ? DOCUMENT_POINT_KEYS : DOCUMENT_POINT_KEYS_ABROAD).map(k => (
              <li key={k} className="flex items-start gap-2.5">
                <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 org-burgundy-text" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{t(k)}</span>
              </li>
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
            <button type="button" aria-pressed={open} aria-label={t('documents.fanOut')} onClick={() => setOpen(v => !v)} className="absolute inset-0 rounded-2xl max-md:rounded-xl ecom-focus" />
          </div>
          <p className="text-center text-[11px] text-foreground-muted">{t('documents.sample')}</p>
        </div>
      </div>
    </section>
  )
}
