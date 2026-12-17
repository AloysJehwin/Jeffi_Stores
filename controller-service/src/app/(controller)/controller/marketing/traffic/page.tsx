import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { adminReferralReport } from '@controller/lib/referrals/queries'
import TrafficClient from './TrafficClient'
import ReferralsClient from './ReferralsClient'

export const dynamic = 'force-dynamic'

// Marketing > Traffic: visits to ecom.jeffistores.in itself, from its own first-party tracker.
export default async function Page() {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  // The referral tables come with the release's schema; until then the section is simply absent.
  const referrals = await adminReferralReport().catch(() => null)
  return (
    <PageBody>
      <PageHeader title={t('traffic.title')} description={t('traffic.description')} />
      <TrafficClient />
      {referrals && (
        <div className="mt-5">
          <ReferralsClient report={referrals} />
        </div>
      )}
    </PageBody>
  )
}
