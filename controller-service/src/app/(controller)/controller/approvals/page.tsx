import Link from 'next/link'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'
import { listTenants } from '@/lib/tenant-registry/tenants'

export const dynamic = 'force-dynamic'

export default async function ApprovalsPage() {
  await controllerPageArea('tenants')
  const rows = await listTenants({ status: 'review' })
  return (
    <PageBody>
      <PageHeader title="Approvals" description="Stores waiting for a KYC or service decision. Open one to review its documents." />
      {rows.length === 0 ? (
        <EmptyState title="Nothing to approve" body="Stores that need a decision appear here." />
      ) : (
        <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
          {rows.map(r => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-foreground">{r.display_name || r.slug}</p>
                <p className="text-xs text-foreground-muted">{r.owner_email ?? r.slug}</p>
              </div>
              <Link href={`/tenants/${r.id}?tab=kyc`} className="text-accent-600 hover:underline">
                Review
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageBody>
  )
}
