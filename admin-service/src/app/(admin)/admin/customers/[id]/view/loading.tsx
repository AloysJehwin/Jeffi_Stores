import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingLines, LoadingSection, LoadingSplit, LoadingTable, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading back={t('customers.title')}>
      <LoadingKpis
        labels={[t('customers.detail.totalOrders'), t('customers.detail.lifetimeSpend'), t('customers.detail.avgOrder'), t('customers.detail.memberSince')]}
      />
      <LoadingSplit
        main={
          <>
            <LoadingSection title={t('customers.ai.title')} lines={3} />
            <LoadingSection title={t('customers.conversations.title')}>
              <div className="mb-4 flex flex-wrap gap-1.5">
                {[0, 1, 2, 3].map(i => (
                  <Sk key={i} className="h-6 w-14 rounded-full" />
                ))}
              </div>
              <LoadingLines lines={4} />
            </LoadingSection>
            <LoadingSection title={t('customers.timeline.title')} lines={4} />
            <LoadingSection title={t('customers.field.orders')}>
              <LoadingTable
                bare
                rows={5}
                columns={[t('customers.detail.orderNo'), t('customers.detail.date'), t('customers.detail.total'), t('customers.detail.payment'), t('customers.field.status')]}
                numeric={[t('customers.detail.total')]}
              />
            </LoadingSection>
          </>
        }
        aside={
          <>
            <LoadingSection title={t('customers.health.title')} lines={3} />
            <LoadingSection title={t('customers.detail.accountActions')} lines={2} />
            <LoadingSection title={t('customers.field.tags')} lines={1} />
            <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
              <LoadingLines lines={3} />
            </div>
            <LoadingSection title={t('customers.tasks.title')} lines={3} />
          </>
        }
      />
    </PageLoading>
  )
}
