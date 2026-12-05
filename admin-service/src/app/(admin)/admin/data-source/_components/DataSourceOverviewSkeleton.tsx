import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingLines, LoadingSection } from '@/components/admin/kit/skeleton'

/** The Data source overview tab while it loads. */
export default function DataSourceOverviewSkeleton() {
  const t = useTranslations('admin.core')
  return (
    <div className="space-y-4">
      <LoadingKpis
        labels={[
          t('dataSource.overview.kpi.products'),
          t('dataSource.overview.kpi.changed'),
          t('dataSource.overview.kpi.lastImport'),
          t('dataSource.overview.kpi.lastSync'),
          t('dataSource.overview.kpi.skipped'),
          t('dataSource.overview.kpi.sheet'),
        ]}
      />
      <LoadingSection title={t('dataSource.overview.needsAttention')} lines={3} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="bg-surface-elevated border border-border-default rounded-xl p-4 flex flex-col gap-2">
          <p className="text-sm font-semibold text-foreground">{t('dataSource.overview.upload.title')}</p>
          <p className="text-sm text-foreground-muted">{t('dataSource.overview.upload.text')}</p>
          <p className="text-sm text-accent-500">{t('dataSource.overview.upload.cta')}</p>
        </div>
        <div className="bg-surface-elevated border border-border-default rounded-xl p-4 flex flex-col gap-2">
          <p className="text-sm font-semibold text-foreground">{t('dataSource.overview.sheet.title')}</p>
          <LoadingLines lines={2} />
        </div>
      </div>
    </div>
  )
}
