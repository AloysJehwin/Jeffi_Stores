import { controllerPageArea } from '@/lib/controller-auth/page'
import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { PageHeader } from '@/components/admin/kit/layout'
import { TabActionsHost } from '@/components/admin/channels/ui'
import { planMix, planSlugs } from '@/lib/tenant-registry'
import { loadEcomRows } from '@controller/lib/ecom/rows'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { EcomHero, PlanMixChart, EcomFilters } from '@controller/components/admin/ecom/EcomUI'
import { inr } from '@controller/components/admin/ecom/cells'
import EcomTabs, { ecomTab } from '../_components/EcomTabs'
import { EcomCustomersTable } from '../_components/EcomTables'
import EcomCustomersOverview from './_components/EcomCustomersOverview'
import SameCustomers from '@controller/components/admin/ecom/SameCustomers'

export const dynamic = 'force-dynamic'

type SP = { [k: string]: string | string[] | undefined }
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? (sp[k] as string[])[0] : (sp[k] as string | undefined))

export default async function EcomCustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  await controllerPageArea('tenants')
  const t = await getTranslations('controller.console')

  const sp = await searchParams
  // One person found as two customers: "Same customer?" lists them with Merge.
  const extra = [{ id: 'same', label: t('tenants.same.tab'), href: '/tenants?tab=same' }]
  if (one(sp, 'tab') === 'same')
    return (
      <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
        <PageHeader title={t('tenants.title')} description={t('tenants.description')} />
        <EcomTabs base="/tenants" active="same" listLabel={t('tenants.listLabel')} extra={extra} />
        <SameCustomers />
      </div>
    )
  const tab = ecomTab(sp)
  if (tab === 'overview')
    return (
      <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
        <PageHeader title={t('tenants.title')} description={t('tenants.description')} />
        <TabActionsHost>
          <div className="space-y-5 max-md:space-y-4">
            <EcomTabs base="/tenants" active="overview" listLabel={t('tenants.listLabel')} extra={extra} />
            <Suspense>
              <EcomCustomersOverview />
            </Suspense>
          </div>
        </TabActionsHost>
      </div>
    )
  const filters = { status: one(sp, 'status'), plan: one(sp, 'plan'), q: one(sp, 'q') }
  const [{ rows, fleet, totals }, mix, plans] = await Promise.all([loadEcomRows(filters), planMix(), planSlugs()])

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:flex max-md:flex-col max-md:space-y-4">
      <PageHeader title={t('tenants.title')} description={t('tenants.description')} />
      <EcomTabs base="/tenants" active="list" listLabel={t('tenants.listLabel')} extra={extra} />

      {/* On phones the list comes first, the cards below it. */}
      <div className="max-md:order-last">
        <WidgetArea area="console.tenants.list.hero" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <EcomHero
            key="customers"
            label={t('tenants.mrr')}
            value={inr(totals.mrr)}
            note={fleet ? undefined : t('overview.fleetUnknown')}
            tiles={[
              { value: totals.total, label: t('tenants.tiles.customers') },
              { value: totals.active, label: t('tenants.tiles.active') },
              { value: totals.provisioning, label: t('tenants.tiles.provisioning') },
              { value: totals.review, label: t('tenants.tiles.needsReview') },
              { value: totals.serversRunning ?? '—', label: t('tenants.tiles.serversRunning') },
              { value: inr(totals.awsMonth), label: t('tenants.tiles.awsCost') },
            ]}
          />
          <PlanMixChart key="plan_mix" mix={mix} title={t('tenants.planMix.title')} />
        </WidgetArea>
      </div>

      <EcomFilters plans={plans} />

      <EcomCustomersTable rows={rows} fleetKnown={fleet !== null} />
    </div>
  )
}
