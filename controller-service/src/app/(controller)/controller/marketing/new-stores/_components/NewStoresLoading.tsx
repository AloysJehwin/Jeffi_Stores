import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingLines, LoadingTable } from '@/components/admin/kit/skeleton'

/** The shape of the page below its tabs. */
export default function NewStoresLoading() {
  const t = useTranslations('controller.marketing.newStores')
  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 md:p-5">
        <LoadingLines lines={3} />
      </div>
      <LoadingKpis labels={[t('counts.signups'), t('counts.live'), t('counts.paid'), t('counts.cost')]} />
      <LoadingTable columns={[t('counts.way'), t('counts.contacts'), t('counts.signups'), t('counts.live'), t('counts.paid'), t('counts.cost')]} />
    </div>
  )
}
