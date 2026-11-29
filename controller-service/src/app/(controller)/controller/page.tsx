import Link from 'next/link'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { Kpi, KpiGrid, Section } from '@/components/admin/kit/core'
import { PlatformApps } from '@/components/admin/setup/guide-parts'
import { loadEcomRows } from '@controller/lib/ecom/rows'

export const dynamic = 'force-dynamic'

export default async function ControllerOverviewPage() {
  const { totals } = await loadEcomRows()
  return (
    <PageBody>
      <PageHeader title="Overview" description="The platform and its tenants at a glance." />
      <KpiGrid>
        <Kpi label="Tenants" value={String(totals.total)} />
        <Kpi label="Active" value={String(totals.active)} />
        <Kpi label="Provisioning" value={String(totals.provisioning)} />
        <Kpi label="In review" value={String(totals.review)} />
        <Kpi label="Inactive" value={String(totals.inactive)} />
      </KpiGrid>
      <p className="text-sm text-foreground-muted">
        <Link href="/tenants?tab=list" className="text-accent-600 hover:underline">
          All stores
        </Link>
        {' · '}
        <Link href="/store-status" className="text-accent-600 hover:underline">
          Store status
        </Link>
        {' · '}
        <Link href="/approvals" className="text-accent-600 hover:underline">
          Approvals
        </Link>
      </p>
      <Section title="Platform setup guide">
        <PlatformApps />
      </Section>
    </PageBody>
  )
}
