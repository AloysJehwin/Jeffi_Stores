import { useTranslations } from 'next-intl'
import { PageBody } from '@/components/admin/kit/layout'
import { LoadingTable, LoadingToolbar } from '@/components/admin/kit/skeleton'
import { PeriodBarLoading } from '../_components/skeletons'
import AuditHeader, { AUDIT_COLUMNS } from './_components/AuditHeader'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageBody>
      <AuditHeader />
      <PeriodBarLoading />
      <LoadingToolbar filters={1} />
      {/* i18n-keys: controller.console.audit.columns.* */}
      <LoadingTable columns={AUDIT_COLUMNS.map(c => t(`audit.columns.${c.toLowerCase()}`))} />
    </PageBody>
  )
}
