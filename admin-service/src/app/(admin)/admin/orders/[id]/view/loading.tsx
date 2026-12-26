import { useTranslations } from 'next-intl'
import { LoadingFacts, LoadingLines, LoadingSection, LoadingSplit, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading back={t('orders.page.title')} actions={3} states={2}>
      <LoadingSplit
        main={
          <>
            <LoadingSection title={t('orders.view.orderItems')}>
              <div className="space-y-4">
                {[0, 1, 2].map(i => (
                  <div key={i} className="flex items-start gap-3">
                    <Sk className="h-14 w-14 shrink-0 rounded-lg" />
                    <div className="flex-1">
                      <LoadingLines lines={2} />
                    </div>
                  </div>
                ))}
              </div>
            </LoadingSection>
            <LoadingSection title={t('orders.view.updateStatus')} lines={3} />
            <LoadingSection title={t('orders.view.orderNotes')} lines={2} />
            <LoadingSection title={t('orders.view.changeLog')} lines={3} />
          </>
        }
        aside={
          <>
            <LoadingSection title={t('orders.view.statusHistory')} lines={4} />
            <LoadingSection title={t('orders.columns.customer')}>
              <LoadingFacts labels={[t('orders.view.name'), t('orders.view.email'), t('orders.view.phone')]} />
            </LoadingSection>
            <LoadingSection title={t('orders.view.billingAddress')} lines={3} />
            <LoadingSection title={t('orders.view.shippingAddress')} lines={3} />
            <LoadingSection title={t('orders.columns.payment')}>
              <LoadingFacts labels={[t('orders.columns.status'), t('orders.view.method'), t('orders.view.transactionId')]} />
            </LoadingSection>
          </>
        }
      />
    </PageLoading>
  )
}
