import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'

// The coupon's code shimmers; Edit and the other actions stand top right with its state below them.
export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading back={t('coupons.title')} actions={3} states={1}>
      <LoadingKpis labels={[t('coupons.list.taken'), t('coupons.list.used'), t('coupons.list.discount'), t('coupons.kpis.walletCredit')]} />
      <LoadingSection title={t('coupons.view.link')} lines={1} />
      <LoadingSection title={t('coupons.view.rules')} lines={4} />
    </PageLoading>
  )
}
