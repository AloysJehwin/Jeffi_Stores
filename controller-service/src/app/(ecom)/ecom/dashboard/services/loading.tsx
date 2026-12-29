'use client'

import { useTranslations } from 'next-intl'
import { Check, FileText, MessageSquare } from 'lucide-react'
import { DOCUMENT_POINT_KEYS, DOCUMENT_POINT_KEYS_ABROAD, MESSAGING_POINT_KEYS } from '../../_ui/service-previews'
import { ConsoleLoading, PillLoading, Sk } from '../_components/Skeleton'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'

// i18n-keys: controller.ecom.services.cards.*
// i18n-keys: controller.ecom.site.apiPoints.*
const CARDS = [
  { id: 'messaging', icon: MessageSquare, points: MESSAGING_POINT_KEYS, prices: 4 },
  { id: 'documents', icon: FileText, points: DOCUMENT_POINT_KEYS, prices: 6 },
] as const

export default function Loading() {
  const t = useTranslations('controller.ecom')
  const india = useIndiaStore()
  return (
    <ConsoleLoading eyebrow={t('services.eyebrow')} title={t('services.title')} description={t('services.description', { reviewTime: t('shared.reviewTime') })}>
      <div className="mb-6 max-md:mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map(i => <Sk key={i} className="h-20 w-full rounded-2xl max-md:rounded-xl" />)}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {CARDS.map(c => (
          <section key={c.id} className="flex min-w-0 flex-col rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-5 max-md:p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap">
              <div className="flex min-w-0 items-center gap-3">
                <span className="org-burgundy-bg inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full"><c.icon className="h-5 w-5" /></span>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-black text-foreground">{t(`services.cards.${c.id}.title`)}</h2>
                  <p className="text-sm text-foreground-secondary">{c.id === 'documents' && !india ? t('services.cards.documents.blurbAbroad') : t(`services.cards.${c.id}.blurb`)}</p>
                </div>
              </div>
              <PillLoading className="w-24" />
            </div>
            <ul className="mt-5 space-y-2 text-sm text-foreground-secondary">
              {(c.id === 'documents' && !india ? DOCUMENT_POINT_KEYS_ABROAD : c.points).map(key => <li key={key} className="flex gap-2"><Check className="org-gold-text mt-0.5 h-4 w-4 shrink-0" />{t(key)}</li>)}
            </ul>
            <Sk className="mt-5 h-48 w-full rounded-2xl max-md:rounded-xl" />
            <div className="mt-5 flex flex-wrap gap-2">
              {Array.from({ length: c.prices }).map((_, i) => <Sk key={i} className="h-6 w-24 rounded-full" />)}
            </div>
          </section>
        ))}
      </div>
    </ConsoleLoading>
  )
}
