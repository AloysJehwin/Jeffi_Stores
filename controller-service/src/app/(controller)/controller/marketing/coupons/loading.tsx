import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  const list = (k: string) => t(`coupons.list.${k}`)
  return (
    <PageLoading title={t('coupons.title')} description={t('coupons.description')} actions={1}>
      <LoadingKpis labels={['running', 'owners', 'discount', 'walletCredit'].map(k => t(`coupons.kpis.${k}`))} />
      <LoadingTable
        toolbar={1}
        columns={[list('coupon'), list('gives'), t('tables.columns.status'), list('taken'), list('used'), list('discount'), list('lastDay')]}
        numeric={[list('taken'), list('used'), list('discount')]}
      />
    </PageLoading>
  )
}
