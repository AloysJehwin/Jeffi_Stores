import { useTranslations } from 'next-intl'
import { LoadingTable, LoadingTabs, LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('cashSale.title')} description={t('cashSale.description')}>
      <LoadingTabs tabs={[t('cashSale.tabs.newSale'), t('cashSale.tabs.held'), t('cashSale.tabs.overview')]} />
      <LoadingToolbar filters={2} />
      <LoadingTable columns={[t('cashSale.columns.receiptNo'), t('cashSale.columns.date'), t('cashSale.columns.customer'), t('cashSale.columns.amount'), t('cashSale.columns.payment'), t('cashSale.columns.actions')]} numeric={[t('cashSale.columns.amount')]} />
    </PageLoading>
  )
}
