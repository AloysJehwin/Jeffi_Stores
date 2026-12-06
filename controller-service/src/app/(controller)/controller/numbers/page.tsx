import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PLATFORM_TENANT_ID } from '@/lib/messaging/audiences'
import { listTenantSenders } from '@/lib/messaging/tenant-senders'
import { getSmsDltConfig } from '@/lib/providers/sms-dlt'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import FlagshipNumbers from '@controller/components/controller/FlagshipNumbers'

export const dynamic = 'force-dynamic'

export default async function NumbersPage() {
  await controllerPageArea('numbers')
  const t = await getTranslations('controller.console')
  // Uncached read: Get a number's router.refresh() shows the bought number at once.
  const [senders, dlt, storeName] = await Promise.all([
    listTenantSenders(PLATFORM_TENANT_ID),
    getSmsDltConfig(null).catch(() => null),
    currentBrandNameAsync(),
  ])
  return (
    <PageBody>
      <PageHeader title={t('nav.numbers')} description={t('numbers.description')} />
      <FlagshipNumbers senders={senders} storeName={storeName} dltHeaders={dlt?.senderIds ?? []} />
    </PageBody>
  )
}
