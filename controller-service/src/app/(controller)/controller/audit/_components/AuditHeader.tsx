import { ScrollText } from 'lucide-react'
import { PageHeader } from '@/components/admin/kit/layout'

export const AUDIT_COLUMNS = ['When', 'Actor', 'Action', 'Summary', 'Store']

export default function AuditHeader() {
  return (
    <PageHeader
      title="Audit"
      description="Who did what across the platform: controller, ecom and store-admin actions, sign-ins, provisioning, wallets and approvals."
      media={
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-500">
          <ScrollText className="h-5 w-5 text-white" />
        </div>
      }
    />
  )
}
