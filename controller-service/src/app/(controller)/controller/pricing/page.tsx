import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import ServerPricingClient from './ServerPricingClient'
import MessagingAddonPricingClient from './MessagingAddonPricingClient'
import MessagePricingClient from './MessagePricingClient'
import CountryPricesClient from './CountryPricesClient'
import AiPricingClient from './ai/AiPricingClient'
import MarginCard from './MarginCard'

export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'server', labelKey: 'pricing.tabs.server', href: '/pricing' },
  { id: 'ai', labelKey: 'pricing.tabs.ai', href: '/pricing?tab=ai' },
  { id: 'messaging', labelKey: 'pricing.tabs.messaging', href: '/pricing?tab=messaging' },
  { id: 'message-pricing', labelKey: 'pricing.tabs.messagePrices', href: '/pricing?tab=message-pricing' },
  { id: 'countries', labelKey: 'pricing.tabs.countries', href: '/pricing?tab=countries' },
] as const
type Tab = (typeof TABS)[number]['id']

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await controllerPageArea('pricing')
  const t = await getTranslations('controller.console')
  const { tab: raw } = await searchParams
  const tab: Tab = raw === 'ai' || raw === 'messaging' || raw === 'message-pricing' || raw === 'countries' ? raw : 'server'
  return (
    <PageBody>
      <PageHeader
        title={t('pricing.title')}
        description={t('pricing.description')}
      />
      <TabLinks tabs={TABS.map(({ labelKey, ...x }) => ({ ...x, label: t(labelKey) }))} value={tab} replace />
      {tab === 'countries' ? <CountryPricesClient /> : tab === 'ai' ? <AiPricingClient /> : tab === 'messaging' ? <MessagingAddonPricingClient /> : tab === 'message-pricing' ? (
        <div className="space-y-4">
          <MarginCard kind="shipping" />
          <MessagePricingClient />
        </div>
      ) : <ServerPricingClient />}
    </PageBody>
  )
}
