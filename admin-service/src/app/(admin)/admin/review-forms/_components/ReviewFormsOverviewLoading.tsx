import { useTranslations } from 'next-intl'
import { LoadingKpis } from '@/components/admin/kit/skeleton'
import { LoadingAttention, LoadingTableCard } from '../../products/_components/loading-parts'

/** The review forms overview body (below the period bar and filters) while its data loads. */
export default function ReviewFormsOverviewLoading() {
  const t = useTranslations('admin.customers')
  const submissions = t('reviewForms.submissions')
  const approved = t('reviewForms.overview.approved')
  const numeric = [submissions, t('reviewForms.overview.cols.pending'), approved, t('reviewForms.overview.cols.allTime')]
  const kpis = [t('reviewForms.overview.activeForms'), submissions, t('reviewForms.overview.requestsSent'), t('reviewForms.overview.conversion'), approved, t('reviewForms.overview.couponsIssued')]
  return (
    <div className="space-y-4">
      <LoadingKpis labels={kpis} />
      <LoadingAttention />
      <LoadingTableCard title={t('reviewForms.forms')} columns={[t('reviewForms.overview.cols.form'), t('reviewForms.overview.cols.reward'), ...numeric]} numeric={numeric} section />
    </div>
  )
}
