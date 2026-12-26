'use client'

import { useTranslations } from 'next-intl'
import { LoadingForm, LoadingTabs } from '@/components/admin/kit/skeleton'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

/** ProductForm on its Basics tab while the add / edit page loads. */
export default function ProductFormLoading({ edit }: { edit?: boolean }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const tabs = [
    t('products.formLoading.basics'),
    t('products.formLoading.pricing'),
    t('products.formLoading.media'),
    t('products.formLoading.details'),
    t('products.formLoading.seo'),
    ...(edit ? [t('products.formLoading.units')] : []),
  ]
  return (
    <div className="space-y-5 max-md:space-y-4">
      <LoadingTabs tabs={tabs} />
      <LoadingForm
        sections={[
          {
            title: t('products.formLoading.basics'),
            fields: [
              t('products.formLoading.productName'),
              t('products.columns.sku'),
              ...(india ? [t('products.formLoading.hsn')] : []),
              t('products.formLoading.mpn'),
              t('products.formLoading.gtin'),
              t('products.formLoading.category'),
              t('products.columns.brand'),
              t('products.detail.description'),
            ],
          },
        ]}
      />
    </div>
  )
}
