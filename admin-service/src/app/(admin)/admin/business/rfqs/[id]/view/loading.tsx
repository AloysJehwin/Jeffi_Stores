'use client'

import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { LoadingKpis, LoadingLines, LoadingSection, LoadingSplit, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { LoadingFields } from '../../../../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.customers')
  // Abroad a buyer's tax ID is not a GST number (a client skeleton, so it can read the region).
  const india = useStoreIsIndia()
  return (
    <PageLoading back={t('business.rfqs.title')} actions={2}>
      <LoadingKpis labels={[t('business.col.items'), t('business.rfqs.detail.customerPriceTotal'), t('business.rfqs.detail.requestedValue'), india ? t('business.gstNumber') : t('business.abroad.taxId')]} />
      <LoadingSplit
        main={
          <>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('business.rfqs.detail.requestedItems')}</h2>
            {[0, 1, 2].map(i => (
              <div key={i} className="flex items-start gap-3 rounded-xl border border-border-default bg-surface-elevated p-4">
                <Sk className="h-14 w-14 shrink-0 rounded-lg" />
                <div className="flex-1">
                  <LoadingLines lines={3} />
                </div>
              </div>
            ))}
          </>
        }
        aside={
          <>
            <LoadingSection title={t('business.rfqs.detail.from')}>
              <LoadingFields cols={1} labels={[t('business.col.company'), t('business.col.contact'), t('business.col.email'), t('business.col.phone'), india ? t('business.col.gst') : t('business.abroad.taxId')]} />
            </LoadingSection>
            <LoadingSection title={t('business.rfqs.detail.thread')} lines={4} />
            <LoadingSection title={t('business.recentChanges')} lines={3} />
          </>
        }
      />
    </PageLoading>
  )
}
