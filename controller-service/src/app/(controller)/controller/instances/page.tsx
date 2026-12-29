import { controllerPageArea } from '@/lib/controller-auth/page'
import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { PageHeader } from '@/components/admin/kit/layout'
import { TabActionsHost } from '@/components/admin/channels/ui'
import { planSlugs } from '@/lib/tenant-registry'
import { loadEcomRows } from '@controller/lib/ecom/rows'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { EcomHero, EcomStatCard, EcomFilters } from '@controller/components/admin/ecom/EcomUI'
import { inr } from '@controller/components/admin/ecom/cells'
import EcomTabs, { ecomTab } from '../_components/EcomTabs'
import { EcomInstancesTable } from '../_components/EcomTables'
import EcomInstancesOverview from './_components/EcomInstancesOverview'

export const dynamic = 'force-dynamic'

type SP = { [k: string]: string | string[] | undefined }
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? (sp[k] as string[])[0] : (sp[k] as string | undefined))

export default async function EcomInstancesPage({ searchParams }: { searchParams: Promise<SP> }) {
  await controllerPageArea('infrastructure')
  const t = await getTranslations('controller.console')

  const sp = await searchParams
  const tab = ecomTab(sp)
  if (tab === 'overview')
    return (
      <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
        <PageHeader title={t('nav.instances')} description={t('instances.description')} />
        <TabActionsHost>
          <div className="space-y-5 max-md:space-y-4">
            <EcomTabs base="/instances" active="overview" listLabel={t('instances.listLabel')} />
            <Suspense>
              <EcomInstancesOverview />
            </Suspense>
          </div>
        </TabActionsHost>
      </div>
    )
  const filters = { status: one(sp, 'status'), plan: one(sp, 'plan'), q: one(sp, 'q'), product: 'store' as const }
  const [{ rows, fleet, totals }, plans] = await Promise.all([loadEcomRows(filters), planSlugs()])
  const pool = fleet?.pool
  const pods = totals.podsTotal == null ? '—' : `${totals.podsReady}/${totals.podsTotal}`

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:flex max-md:flex-col max-md:space-y-4">
      <PageHeader title={t('nav.instances')} description={t('instances.description')} />
      <EcomTabs base="/instances" active="list" listLabel={t('instances.listLabel')} />

      {/* On phones the list comes first, the cards below it. */}
      <div className="max-md:order-last">
        <WidgetArea area="console.instances.list.hero" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <EcomHero
            key="servers"
            label={t('instances.serversRunning')}
            value={String(totals.serversRunning ?? '—')}
            note={fleet ? t('instances.dedicatedNote') : t('overview.fleetUnknown')}
            tiles={[
              { value: pods, label: t('instances.tiles.podsReady') },
              { value: inr(totals.awsMonth), label: t('instances.tiles.awsCost') },
              { value: inr(totals.marginMonth), label: t('instances.tiles.margin') },
              { value: totals.total, label: t('instances.tiles.stores') },
            ]}
          />
          <EcomStatCard
            key="fleet"
            title={t('instances.sharedPool')}
            note={pool ? undefined : t('overview.fleetUnknown')}
            rows={[
              { label: t('instances.poolNodesReady'), value: pool ? `${pool.readyNodes}/${pool.nodes}` : '—' },
              { label: t('instances.storesOnPool'), value: pool ? t('instances.ofCapacity', { stores: pool.stores, capacity: pool.capacity }) : '—', tone: pool && pool.stores >= pool.capacity ? 'text-amber-600 dark:text-amber-400' : undefined },
              { label: t('instances.corePoolServers'), value: pool ? pool.servers.length : '—' },
            ]}
          />
        </WidgetArea>
      </div>

      <EcomFilters plans={plans} />

      <EcomInstancesTable rows={rows} fleetKnown={fleet !== null} />
    </div>
  )
}
