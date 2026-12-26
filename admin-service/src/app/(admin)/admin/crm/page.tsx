import { cookies } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { verifyToken } from '@/lib/auth/jwt'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { getCrmDashboardData } from '@/lib/shared/admin-crm'
import { getCrmInsights } from '@/lib/shared/crm-insights'
import { getCrmOverview } from '@admin/app/api/(admin)/admin/crm/overview/summary'
import { istToday, parsePeriod } from './_lib/period'
import { insightsWindow } from './_board/data'
import CrmBoard from './CrmBoard'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { ErrorState, PageBody } from '@/components/admin/kit'

export const dynamic = 'force-dynamic'

export default async function CrmDashboardPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const t = await getTranslations('admin.customers')
  const sp = await searchParams
  const today = istToday(new Date(), (await getStoreRegion()).timeZone)
  const period = parsePeriod(sp.from, sp.to, today)
  const cookieStore = await cookies()
  const token = cookieStore.get(await adminCookieName())?.value
  let adminId = ''
  if (token) {
    try {
      adminId = (await verifyToken(token))?.adminId || ''
    } catch {}
  }

  let snapshot: Awaited<ReturnType<typeof getCrmDashboardData>>
  let overview: Awaited<ReturnType<typeof getCrmOverview>>
  let insights: Awaited<ReturnType<typeof getCrmInsights>> | null = null
  try {
    ;[snapshot, overview, insights] = await Promise.all([
      getCrmDashboardData(adminId),
      getCrmOverview(period),
      getCrmInsights({ range: insightsWindow(period, today).range, segment: 'all' }).catch(err => {
        console.error('getCrmInsights failed', err)
        return null
      }),
    ])
  } catch (err) {
    console.error('CRM dashboard failed', err)
    return (
      <PageBody>
        <ErrorState title={t('crm.loadFailed')} />
      </PageBody>
    )
  }

  return (
    <PageBody>
      <CrmBoard initial={overview} initialInsights={insights} initialSnapshot={snapshot} />
    </PageBody>
  )
}
