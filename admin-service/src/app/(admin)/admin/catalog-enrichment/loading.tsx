import { Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PageHeader } from '@/components/admin/kit/layout'
import { LoadingTabBar, LoadingPeriodBar } from '../products/_components/loading-parts'
import EnrichmentOverviewSkeleton from './EnrichmentOverviewSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <div className="space-y-5 p-4 sm:p-6" role="status" aria-busy="true" aria-label={t('enrichment.loading')}>
      <PageHeader
        media={<Sparkles className="w-5 h-5 text-accent-500" />}
        title={t('enrichment.title')}
        description={t('enrichment.description')}
      />
      <LoadingTabBar tabs={[t('enrichment.tabs.overview'), t('enrichment.tabs.suggestions'), t('enrichment.tabs.entities')]} />
      <div className="space-y-4">
        <LoadingPeriodBar />
        <EnrichmentOverviewSkeleton />
      </div>
    </div>
  )
}
