import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import TrafficClient from './TrafficClient'

export const dynamic = 'force-dynamic'

// Marketing > Traffic: visits to ecom.jeffistores.in itself, from its own first-party tracker.
export default async function Page() {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  return (
    <PageBody>
      <PageHeader title={t('traffic.title')} description={t('traffic.description')} />
      <TrafficClient />
    </PageBody>
  )
}
