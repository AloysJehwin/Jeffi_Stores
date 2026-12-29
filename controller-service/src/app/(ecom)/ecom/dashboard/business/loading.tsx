'use client'

import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, FieldLoading, LinesLoading, Sk } from '../_components/Skeleton'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'

// i18n-keys: controller.ecom.business.fields.*
// i18n-keys: controller.ecom.business.items.*
export default function Loading() {
  const t = useTranslations('controller.ecom')
  const india = useIndiaStore()
  return (
    <ConsoleLoading
      eyebrow={t('business.eyebrow')}
      title={t('business.title')}
      description={t('business.description')}
    >
      <div className="space-y-6 max-md:space-y-4">
        <div className="grid grid-cols-1 gap-3 max-md:gap-4 sm:grid-cols-3">
          {[0, 1, 2].map(i => <Sk key={i} className="h-28 w-full rounded-2xl max-md:rounded-xl" />)}
        </div>
        <CardLoading title={t('business.checklist.title')}>
          <LinesLoading lines={3} />
        </CardLoading>
        <CardLoading title={t('business.items.profile')}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {(['legalName', 'tradeName', 'entityType', 'mobile'] as const).map(k => (
              <FieldLoading key={k} label={t(`business.fields.${k}`)} />
            ))}
            <FieldLoading label={t('business.fields.address')} className="sm:col-span-2" />
          </div>
        </CardLoading>
        {india ? (
          <>
            <CardLoading title={t('business.items.pan')}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FieldLoading label={t('business.items.pan')} />
              </div>
            </CardLoading>
            <CardLoading title={t('business.items.gst')} />
            <CardLoading title={t('business.items.website')} />
            <CardLoading title={t('business.items.messaging_use')} />
          </>
        ) : (
          (['tax_id', 'photo_id', 'address_proof', 'registration'] as const).map(k => <CardLoading key={k} title={t(`business.items.${k}`)} />)
        )}
      </div>
    </ConsoleLoading>
  )
}
