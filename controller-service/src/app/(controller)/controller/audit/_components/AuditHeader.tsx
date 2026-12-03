import { ScrollText } from 'lucide-react'
import { PageHeader } from '@/components/admin/kit/layout'
import { PageIcon } from '@/components/admin/kit/page-icon'

export const AUDIT_COLUMNS = ['When', 'Actor', 'Action', 'Summary', 'Store']

export default function AuditHeader() {
  return (
    <PageHeader
      title="Audit"
      description="Who did what across the platform: controller, ecom and store-admin actions, sign-ins, provisioning, wallets and approvals."
      media={
        <PageIcon>
          <ScrollText className="h-5 w-5" />
        </PageIcon>
      }
    />
  )
}
