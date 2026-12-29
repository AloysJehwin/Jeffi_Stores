'use client'

import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, SkeletonRows, Sk } from '../_components/Skeleton'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'

// i18n-keys: controller.ecom.domains.subdomains.*
const SUBDOMAINS = ['storefront', 'adminPanel', 'invoices', 'purchaseOrders', 'quotations', 'reviewForms', 'b2b']

export default function Loading() {
  const t = useTranslations('controller.ecom')
  const india = useIndiaStore()
  return (
    <ConsoleLoading
      eyebrow={t('domains.eyebrow')}
      title={t('domains.title')}
      description={t('domains.description')}
    >
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map(i => (
          <div key={i} className="flex items-start gap-3 rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-4">
            <Sk className="h-9 w-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Sk className="h-3.5 w-2/3" />
              <Sk className="h-3 w-full" />
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-6 max-md:space-y-4">
        <CardLoading title={t('domains.subdomainsTitle')}>
          <div className="space-y-2">
            {SUBDOMAINS.map((l, i) => (
              <div key={l} data-list-card="" className="flex items-start gap-3 px-4 py-2.5 rounded-xl border border-border-default bg-surface text-sm sm:items-center">
                <span className="org-sand mt-1.5 w-2 h-2 rounded-full flex-shrink-0 sm:mt-0" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                  <span className="text-foreground-secondary text-xs font-medium sm:w-28 sm:flex-shrink-0">{l === 'invoices' && !india ? t('domains.hosts.invoices') : t(`domains.subdomains.${l}`)}</span>
                  <Sk className={`h-3 ${i % 2 ? 'w-40' : 'w-52'} max-w-full`} />
                </div>
              </div>
            ))}
          </div>
        </CardLoading>
        <CardLoading title={t('domains.buy.title')}>
          <SkeletonRows rows={2} cols={3} />
        </CardLoading>
        <CardLoading title={t('domains.connect.title')}>
          <SkeletonRows rows={2} cols={3} />
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
