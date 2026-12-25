import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { getSmsDltConfig } from '@/lib/providers/sms-dlt'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { platformNumberMap } from '@controller/lib/messaging/number-roles-map'
import ProviderTabs from '@controller/components/controller/numbers/ProviderTabs'
import NumberRolesMap from '@controller/components/controller/numbers/NumberRolesMap'
import FlagshipNumbers from '@controller/components/controller/FlagshipNumbers'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export const dynamic = 'force-dynamic'

// Providers → Numbers: one row per number with every use that resolves to it, then the platform's own bindings.
export default async function ProviderNumbersPage() {
  await controllerPageArea('numbers')
  const t = await getTranslations('controller.console')
  const [{ map, senders }, dlt, storeName] = await Promise.all([
    platformNumberMap(),
    getSmsDltConfig(null).catch(() => null),
    currentBrandNameAsync(),
  ])
  return (
    <PageBody>
      <PageHeader title={t('nav.providers')} description={t('numbers.description')} />
      <ProviderTabs value="numbers" />
      <WidgetArea area="console.providers.numbers.map" kind="blocks" cols={1}>
        <NumberRolesMap key="number_roles" map={map} />
      </WidgetArea>
      <FlagshipNumbers senders={senders} storeName={storeName} dltHeaders={dlt?.senderIds ?? []} />
    </PageBody>
  )
}
