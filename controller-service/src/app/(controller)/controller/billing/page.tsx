import { controllerPageArea } from '@/lib/controller-auth/page'
import { Suspense } from 'react'
import { getLocale, getTranslations } from 'next-intl/server'
import { PageHeader } from '@/components/admin/kit/layout'
import { TabActionsHost } from '@/components/admin/channels/ui'
import { planSlugs } from '@/lib/tenant-registry'
import { loadEcomRows } from '@controller/lib/ecom/rows'
import { EcomHero, EcomFilters } from '@controller/components/admin/ecom/EcomUI'
import { EcomNoteCard } from '@controller/components/admin/ecom/EcomCards'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { inr, otherSales, otherSalesText } from '@controller/components/admin/ecom/cells'
import EcomTabs, { ecomTab } from '../_components/EcomTabs'
import { EcomBillingTable } from '../_components/EcomTables'
import EcomBillingOverview from './_components/EcomBillingOverview'
import { PROFITABILITY_TAB } from './_components/profitability/groups'

export const dynamic = 'force-dynamic'

type SP = { [k: string]: string | string[] | undefined }
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? (sp[k] as string[])[0] : (sp[k] as string | undefined))

export default async function EcomBillingPage({ searchParams }: { searchParams: Promise<SP> }) {
  await controllerPageArea('billing')

  const sp = await searchParams
  const tab = ecomTab(sp)
  const t = await getTranslations('controller.console')
  const profitability = { ...PROFITABILITY_TAB, label: t('profitability.tab') }
  if (tab === 'overview')
    return (
      <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
        <PageHeader title={t('nav.billing')} description={t('billing.description')} />
        <TabActionsHost>
          <div className="space-y-5 max-md:space-y-4">
            <EcomTabs base="/billing" active="overview" listLabel={t('billing.allStores')} extra={[profitability]} />
            <Suspense>
              <EcomBillingOverview />
            </Suspense>
          </div>
        </TabActionsHost>
      </div>
    )
  const filters = { status: one(sp, 'status'), plan: one(sp, 'plan'), q: one(sp, 'q'), product: 'store' as const }
  const [{ rows, totals }, plans, locale] = await Promise.all([loadEcomRows(filters), planSlugs(), getLocale()])
  const others = otherSales(rows)

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:flex max-md:flex-col max-md:space-y-4">
      <PageHeader title={t('nav.billing')} description={t('billing.description')} />
      <EcomTabs base="/billing" active="list" listLabel={t('billing.allStores')} extra={[profitability]} />

      {/* On phones the list comes first, the cards below it. */}
      <div className="max-md:order-last">
        <WidgetArea area="console.billing.list.hero" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <EcomHero
            key="mrr"
            label={t('billing.list.mrr')}
            value={inr(totals.mrr)}
            tiles={[
              { value: inr(totals.awsMonth), label: t('billing.list.awsCost') },
              { value: inr(totals.marginMonth), label: t('billing.list.margin') },
              { value: inr(totals.commission30), label: t('billing.list.commission30') },
              { value: inr(totals.gmv30), label: t('billing.list.gmv30'), hint: others.length ? otherSalesText(t, others, locale) : undefined },
            ]}
          />
          <EcomNoteCard key="settlement" title={t('billing.list.settlementTitle')}>
            <p className="text-sm text-foreground-muted">
              {t('billing.list.settlementBody')}
            </p>
          </EcomNoteCard>
        </WidgetArea>
      </div>

      <EcomFilters plans={plans} />

      <EcomBillingTable rows={rows} />
    </div>
  )
}
