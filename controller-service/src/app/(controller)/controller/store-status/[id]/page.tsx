import { redirect } from 'next/navigation'
import { getTenantOwners } from '@/lib/tenant-registry'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { loadTenantDetail } from '@controller/lib/ecom/detail'
import TenantObjectHeader from '@controller/components/admin/ecom/TenantObjectHeader'
import { ApiOverview, Surfaces } from '@controller/components/admin/ecom/tabs/OverviewTab'
import HealthSummary from '@controller/components/admin/ecom/detail/HealthSummary'
import RunningNow from '@controller/components/admin/ecom/detail/RunningNow'
import ProvisioningLogsClient from '@controller/components/admin/ecom/ProvisioningLogsClient'

export const dynamic = 'force-dynamic'

/** Store-status detail page: is it healthy, what runs, and the provisioning timeline. */
export default async function StoreStatusDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('tenants')
  const { id } = await params
  const d = await loadTenantDetail(id)
  // Jeffi Stores has no servers or provisioning here; its page is the customer one.
  if (d.t.kind === 'flagship') redirect(`/tenants/${id}`)

  return (
    <div className="p-4 sm:p-6 space-y-5 w-full max-w-full min-w-0 overflow-x-clip">
      <TenantObjectHeader d={d} back={{ href: '/store-status', label: 'Store Status' }} section="status" />

      {d.isStore ? (
        <>
          <HealthSummary d={d} />
          <RunningNow d={d} />
          <Surfaces t={d.t} />
          <section className="space-y-3 min-w-0">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">Provisioning timeline</h2>
            <ProvisioningLogsClient tenantId={d.t.id} />
          </section>
        </>
      ) : (
        <ApiOverview tenant={d.t} owners={await getTenantOwners(id).catch(() => [])} approvals={d.approvals} />
      )}
    </div>
  )
}
