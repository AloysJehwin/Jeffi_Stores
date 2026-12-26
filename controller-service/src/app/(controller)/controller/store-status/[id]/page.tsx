import { getTranslations } from 'next-intl/server'
import { getTenantOwners } from '@/lib/tenant-registry'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { loadTenantDetail } from '@controller/lib/ecom/detail'
import TenantObjectHeader from '@controller/components/admin/ecom/TenantObjectHeader'
import { ApiOverview, Surfaces } from '@controller/components/admin/ecom/tabs/OverviewTab'
import HealthSummary from '@controller/components/admin/ecom/detail/HealthSummary'
import RunningNow from '@controller/components/admin/ecom/detail/RunningNow'
import ProvisioningLogsClient from '@controller/components/admin/ecom/ProvisioningLogsClient'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export const dynamic = 'force-dynamic'

/** Store-status detail page: is it healthy, what runs, and the provisioning timeline. */
export default async function StoreStatusDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('tenants')
  const { id } = await params
  const d = await loadTenantDetail(id)
  const t = await getTranslations('controller.console')

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4 w-full max-w-full min-w-0 overflow-x-clip">
      <TenantObjectHeader d={d} back={{ href: '/store-status', label: t('storeStatus.title') }} section="status" />

      {d.isStore ? (
        <>
          <WidgetArea area="console.store_status.store" kind="blocks" cols={1} outside className="space-y-5 max-md:space-y-4">
            <HealthSummary key="health" d={d} />
            <RunningNow key="running" d={d} />
            <Surfaces key="surfaces" t={d.t} />
          </WidgetArea>
          <section className="space-y-3 min-w-0">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('storeStatus.timeline')}</h2>
            <ProvisioningLogsClient tenantId={d.t.id} />
          </section>
        </>
      ) : (
        <ApiOverview tenant={d.t} owners={await getTenantOwners(id).catch(() => [])} approvals={d.approvals} />
      )}
    </div>
  )
}
