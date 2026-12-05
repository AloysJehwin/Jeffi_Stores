import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection } from '@/components/admin/kit/skeleton'

/** The Customers overview body while its data loads. */
export default function CustomersOverviewSkeleton() {
  const t = useTranslations('admin.customers')
  const labels = (['newAccounts', 'activeBuyers', 'repeatBuyers', 'accountOrders', 'guestOrders', 'revenue'] as const).map(k => t(`customers.overview.${k}`))
  return (
    <>
      <LoadingKpis labels={labels} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingSection title={t('customers.overview.needsAttention')} lines={3} />
        <LoadingSection title={t('customers.overview.topStates')} lines={5} />
      </div>
    </>
  )
}
