import { useTranslations } from 'next-intl'
import { LoadingTable, Sk } from '@/components/admin/kit/skeleton'
import { PageHeader } from '@/components/admin/kit/layout'
import { GADS_COLUMNS, GADS_NUMERIC, gadsColumns } from './columns'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <div className="p-4 sm:p-6 w-full space-y-5 max-md:space-y-4" role="status" aria-busy="true" aria-label={t('googleAds.loading')}>
      <PageHeader title={t('nav.googleAds')} meta={<Sk className="h-3 w-96 max-w-full" />} actions={<Sk className="h-8 w-8 rounded-lg" />} share={false} />
      <LoadingTable columns={gadsColumns(t, GADS_COLUMNS)} numeric={gadsColumns(t, GADS_NUMERIC)} rows={5} />
    </div>
  )
}
