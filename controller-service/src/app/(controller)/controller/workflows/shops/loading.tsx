import { useTranslations } from 'next-intl'
import { LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const tx = useTranslations('controller.console')
  return (
    <PageLoading title={tx('outreach.shops.title')} description={tx('outreach.shops.description')} back={tx('outreach.shops.back')} actions={3}>
      <LoadingTable
        toolbar={2}
        columns={[tx('outreach.shops.cols.shop'), tx('outreach.shops.cols.trade'), tx('outreach.shops.cols.place'), tx('outreach.shops.cols.website'), tx('outreach.shops.cols.contact')]}
      />
    </PageLoading>
  )
}
