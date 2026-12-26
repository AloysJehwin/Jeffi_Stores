import Link from 'next/link'
import { Eye } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'
import { listTenants } from '@/lib/tenant-registry/tenants'

export const dynamic = 'force-dynamic'

export default async function ApprovalsPage() {
  await controllerPageArea('tenants')
  const t = await getTranslations('controller.console')
  const rows = await listTenants({ status: 'review' })
  return (
    <PageBody>
      <PageHeader title={t('approvals.title')} description={t('approvals.description')} />
      {rows.length === 0 ? (
        <EmptyState title={t('approvals.emptyTitle')} body={t('approvals.emptyBody')} />
      ) : (
        <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
          {rows.map(r => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-foreground break-words">{r.display_name || r.slug}</p>
                <p className="text-xs text-foreground-muted break-words">{r.owner_email ?? r.slug}</p>
              </div>
              <Link href={`/tenants/${r.id}?tab=kyc`} aria-label={t('approvals.review')} title={t('approvals.review')} className="inline-flex items-center justify-center rounded-lg p-1.5 max-md:h-control max-md:w-control max-md:p-0 text-foreground-secondary hover:bg-surface-secondary hover:text-foreground">
                <Eye className="h-4 w-4" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageBody>
  )
}
