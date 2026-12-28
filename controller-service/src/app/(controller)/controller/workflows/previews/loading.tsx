import { useTranslations } from 'next-intl'
import { LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const tx = useTranslations('controller.console')
  return (
    <PageLoading title={tx('outreach.previews.title')} description={tx('outreach.previews.description')} back={tx('outreach.shops.back')} actions={2}>
      <LoadingTable
        toolbar={2}
        columns={[tx('outreach.shops.cols.shop'), tx('outreach.previews.cols.state'), tx('outreach.previews.cols.opened'), tx('outreach.previews.cols.products'), tx('outreach.previews.cols.until')]}
      />
    </PageLoading>
  )
}
