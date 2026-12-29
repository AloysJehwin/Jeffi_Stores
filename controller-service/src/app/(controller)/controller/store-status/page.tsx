import { controllerPageArea } from '@/lib/controller-auth/page'
import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { PageHeader } from '@/components/admin/kit/layout'
import { TabActionsHost } from '@/components/admin/channels/ui'
import { planSlugs } from '@/lib/tenant-registry'
import { loadEcomRows } from '@controller/lib/ecom/rows'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { EcomHero, EcomStatCard, EcomFilters } from '@controller/components/admin/ecom/EcomUI'
import EcomTabs, { ecomTab } from '../_components/EcomTabs'
import { EcomStoreStatusTable } from '../_components/EcomTables'
import EcomStoreStatusOverview from './_components/EcomStoreStatusOverview'

export const dynamic = 'force-dynamic'

type SP = { [k: string]: string | string[] | undefined }
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? (sp[k] as string[])[0] : (sp[k] as string | undefined))

export default async function EcomStoreStatusPage({ searchParams }: { searchParams: Promise<SP> }) {
  await controllerPageArea('tenants')
  const t = await getTranslations('controller.console')

  const sp = await searchParams
  const tab = ecomTab(sp)
  if (tab === 'overview')
    return (
      <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
        <PageHeader title={t('storeStatus.title')} description={t('storeStatus.description')} />
        <TabActionsHost>
          <div className="space-y-5 max-md:space-y-4">
            <EcomTabs base="/store-status" active="overview" listLabel={t('storeStatus.listLabel')} />
            <Suspense>
              <EcomStoreStatusOverview />
            </Suspense>
          </div>
        </TabActionsHost>
      </div>
    )
  const filters = { status: one(sp, 'status'), plan: one(sp, 'plan'), q: one(sp, 'q'), product: 'store' as const }
  const [{ rows, fleet, totals }, plans] = await Promise.all([loadEcomRows(filters), planSlugs()])
  const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length
  const amber = (n: number) => (n ? 'text-amber-600 dark:text-amber-400' : undefined)
  // Active stores whose pods aren't all Ready, or that run none (only knowable in-cluster).
  const degraded = fleet ? count(r => r.status === 'active' && (!r.fleet?.pods.total || r.fleet.pods.ready < r.fleet.pods.total)) : 0
  const failed = count(r => r.job_status === 'failed')

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:flex max-md:flex-col max-md:space-y-4">
      <PageHeader title={t('storeStatus.title')} description={t('storeStatus.description')} />
      <EcomTabs base="/store-status" active="list" listLabel={t('storeStatus.listLabel')} />

      {/* On phones the list comes first, the cards below it. */}
      <div className="max-md:order-last">
        <WidgetArea area="console.store_status.list.hero" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <EcomHero
            key="stores"
            label={t('storeStatus.fleetHealth')}
            value={t('storeStatus.activeOfTotal', { active: totals.active, total: totals.total })}
            tiles={[
              { value: totals.provisioning, label: t('storeStatus.tiles.provisioning') },
              { value: failed, label: t('storeStatus.tiles.failedJobs') },
              { value: totals.review, label: t('storeStatus.tiles.needsReview') },
              { value: count(r => r.status === 'suspended'), label: t('storeStatus.tiles.suspended') },
            ]}
          />
          <EcomStatCard
            key="states"
            title={t('storeStatus.serving')}
            note={fleet ? undefined : t('overview.fleetUnknown')}
            rows={[
              { label: t('storeStatus.podsReady'), value: totals.podsTotal == null ? '—' : `${totals.podsReady}/${totals.podsTotal}`, tone: amber((totals.podsTotal ?? 0) - (totals.podsReady ?? 0)) },
              { label: t('storeStatus.notFullyServing'), value: fleet ? degraded : '—', tone: amber(degraded) },
              { label: t('storeStatus.serversRunning'), value: totals.serversRunning ?? '—' },
              { label: t('storeStatus.customDomainsLive'), value: count(r => !!r.custom_domain) },
            ]}
          />
        </WidgetArea>
      </div>

      <EcomFilters plans={plans} />

      <EcomStoreStatusTable rows={rows} fleetKnown={fleet !== null} />
    </div>
  )
}
