import { useTranslations } from 'next-intl'
import { LoadingSection, Sk } from '@/components/admin/kit/skeleton'
import { LoadingOverviewBody } from '../products/_components/loading-parts'

/** Overview body while it loads: real KPI labels and the AI-fields panel with its field names. Server-safe. */
export default function EnrichmentOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  const kpis = [t('enrichment.overview.productsEnriched'), t('enrichment.overview.pendingApproval'), t('enrichment.overview.approvalRate'), t('enrichment.overview.failed'), t('enrichment.overview.coverage'), t('enrichment.overview.fieldsFilled')]
  const fields = [t('enrichment.fields.description'), t('enrichment.fields.useCases'), t('enrichment.fields.keywords'), t('enrichment.fields.whoUsesIt'), t('enrichment.fields.application'), t('enrichment.fields.productType'), t('enrichment.fields.features'), t('enrichment.fields.searchTags')]
  return (
    <LoadingOverviewBody
      kpis={kpis}
      panel={
        <LoadingSection title={t('enrichment.overview.aiFields')}>
          <div className="space-y-2">
            {fields.map(f => (
              <div key={f} className="flex items-center gap-3 text-xs">
                <span className="w-28 shrink-0 text-foreground-secondary">{f}</span>
                <Sk className="h-2 flex-1 rounded-full" />
                <Sk className="h-3 w-10" />
              </div>
            ))}
          </div>
        </LoadingSection>
      }
    />
  )
}
