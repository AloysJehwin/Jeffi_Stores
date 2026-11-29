import { PageBody } from '@/components/admin/kit/layout'
import { LoadingTable, LoadingToolbar, Sk } from '@/components/admin/kit/skeleton'
import AuditHeader, { AUDIT_COLUMNS } from './_components/AuditHeader'

export default function Loading() {
  return (
    <PageBody>
      <AuditHeader />
      <Sk className="h-9 w-full max-w-2xl" />
      <LoadingToolbar filters={1} />
      <LoadingTable columns={AUDIT_COLUMNS} />
    </PageBody>
  )
}
