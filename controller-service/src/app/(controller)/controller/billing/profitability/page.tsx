import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PageHeader } from '@/components/admin/kit/layout'
import { TabActionsHost } from '@/components/admin/channels/ui'
import { parsePeriod } from '@/lib/overview/period'
import EcomTabs from '../../_components/EcomTabs'
import { ProfitabilityBody, ProfitabilityStorePicker } from '../_components/profitability/ProfitabilityBody'
import { PROFITABILITY_TAB } from '../_components/profitability/groups'

export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function BillingProfitabilityPage({ searchParams }: { searchParams: Promise<SP> }) {
  await controllerPageArea('billing')
  const sp = await searchParams
  const raw = one(sp.tenant)
  const tenant = raw && UUID.test(raw) ? raw.toLowerCase() : ''
  const t = await getTranslations('controller.console')
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <PageHeader title={t('nav.billing')} description={t('profitability.description')} />
      <TabActionsHost keepLine={!!tenant}>
        <div className="space-y-5 max-md:space-y-4">
          <EcomTabs base="/billing" active="profitability" listLabel={t('billing.allStores')} extra={[{ ...PROFITABILITY_TAB, label: t('profitability.tab') }]} actions={<ProfitabilityStorePicker tenant={tenant} />} />
          <ProfitabilityBody period={parsePeriod(one(sp.from), one(sp.to))} tenant={tenant} />
        </div>
      </TabActionsHost>
    </div>
  )
}
