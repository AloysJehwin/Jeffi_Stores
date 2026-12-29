import { useTranslations } from 'next-intl'
import { LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const tx = useTranslations('controller.console')
  return (
    <PageLoading title={tx('outreach.mails.title')} description={tx('outreach.mails.description')} back={tx('outreach.shops.title')} actions={2}>
      <LoadingTable
        toolbar={2}
        columns={[tx('outreach.mails.cols.business'), tx('outreach.mails.cols.state'), tx('outreach.shops.country'), tx('outreach.mails.cols.sent'), tx('outreach.mails.cols.last')]}
      />
    </PageLoading>
  )
}
