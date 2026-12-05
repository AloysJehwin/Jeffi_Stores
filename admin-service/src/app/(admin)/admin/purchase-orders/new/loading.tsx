import { useTranslations } from 'next-intl'
import { LoadingForm, LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading back={t('purchaseOrders.tabs.orders')} title={t('purchaseOrders.orderForm.title')} description={t('purchaseOrders.orderForm.description')}>
      <LoadingForm
        sections={[
          {
            title: t('purchaseOrders.orderForm.details'),
            cols: 3,
            fields: [
              t('purchaseOrders.orderForm.supplier'),
              t('purchaseOrders.orderForm.orderDate'),
              t('purchaseOrders.orderForm.expectedDate'),
              t('purchaseOrders.orderForm.status'),
              t('purchaseOrders.orderForm.notes'),
            ],
          },
        ]}
        footer={false}
      />
      <LoadingSection title={t('purchaseOrders.orderForm.lineItems')} lines={3} />
    </PageLoading>
  )
}
