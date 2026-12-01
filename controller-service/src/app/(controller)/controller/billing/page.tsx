import { controllerPageArea } from '@/lib/controller-auth/page'
import { Suspense } from 'react'
import { PageHeader } from '@/components/admin/kit/layout'
import { planSlugs } from '@/lib/tenant-registry'
import { loadEcomRows } from '@controller/lib/ecom/rows'
import { EcomHero, EcomFilters } from '@controller/components/admin/ecom/EcomUI'
import { inr } from '@controller/components/admin/ecom/cells'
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
  if (tab === 'overview')
    return (
      <div className="p-4 sm:p-6 space-y-5">
        <PageHeader title="Billing" description={'Tenant transactions, splits & settlement. Click a store for detail.'} />
        <EcomTabs base="/billing" active="overview" listLabel="All stores" extra={[PROFITABILITY_TAB]} />
        <Suspense>
          <EcomBillingOverview />
        </Suspense>
      </div>
    )
  const filters = { status: one(sp, 'status'), plan: one(sp, 'plan'), q: one(sp, 'q'), product: 'store' as const }
  const [{ rows, totals }, plans] = await Promise.all([loadEcomRows(filters, { flagship: true }), planSlugs()])

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <PageHeader title="Billing" description={'Tenant transactions, splits & settlement. Click a store for detail.'} />
      <EcomTabs base="/billing" active="list" listLabel="All stores" extra={[PROFITABILITY_TAB]} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <EcomHero
          label="Monthly Recurring Revenue"
          value={inr(totals.mrr)}
          tiles={[
            { value: inr(totals.awsMonth), label: 'AWS cost/mo' },
            { value: inr(totals.marginMonth), label: 'Margin/mo' },
            { value: inr(totals.commission30), label: 'Commission 30d' },
            { value: inr(totals.gmv30), label: 'GMV 30d' },
          ]}
        />
        <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 lg:min-h-[14rem] flex flex-col justify-center min-w-0">
          <p className="text-sm font-semibold uppercase tracking-wide text-foreground mb-2">How settlement works</p>
          <p className="text-sm text-foreground-muted">
            Each order is split at payment via Razorpay Route: the seller&apos;s share to their linked account, your
            commission + the subscription + any Delhivery corrections netted into their settlement balance. COD is
            remitted separately. Margin is what Jeffi keeps each month: the infra markup plus the plan fee, net of GST.
            Click a store to see its ledger.
          </p>
        </div>
      </div>

      <EcomFilters plans={plans} />

      <EcomBillingTable rows={rows} />
    </div>
  )
}
