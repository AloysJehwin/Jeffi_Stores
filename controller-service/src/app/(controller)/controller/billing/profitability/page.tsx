import { controllerPageArea } from '@/lib/controller-auth/page'
import { PageHeader } from '@/components/admin/kit/layout'
import { parsePeriod } from '@/lib/overview/period'
import EcomTabs from '../../_components/EcomTabs'
import { ProfitabilityBody, ProfitabilityStorePicker } from '../_components/profitability/ProfitabilityBody'
import { DESCRIPTION, PROFITABILITY_TAB } from '../_components/profitability/groups'

export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function BillingProfitabilityPage({ searchParams }: { searchParams: Promise<SP> }) {
  await controllerPageArea('billing')
  const sp = await searchParams
  const raw = one(sp.tenant)
  const tenant = raw && UUID.test(raw) ? raw.toLowerCase() : ''
  return (
    <div className="p-4 sm:p-6 space-y-5">
      <PageHeader title="Billing" description={DESCRIPTION} />
      <EcomTabs base="/billing" active="profitability" listLabel="All stores" extra={[PROFITABILITY_TAB]} actions={<ProfitabilityStorePicker tenant={tenant} />} />
      <ProfitabilityBody period={parsePeriod(one(sp.from), one(sp.to))} tenant={tenant} />
    </div>
  )
}
