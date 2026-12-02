import { controllerPageArea } from '@/lib/controller-auth/page'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import ServerPricingClient from './ServerPricingClient'
import MessagingAddonPricingClient from './MessagingAddonPricingClient'
import MessagePricingClient from './MessagePricingClient'
import AiPricingClient from './ai/AiPricingClient'
import MarginCard from './MarginCard'

export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'server', label: 'Server', href: '/pricing' },
  { id: 'ai', label: 'AI', href: '/pricing?tab=ai' },
  { id: 'messaging', label: 'SMS & WhatsApp add-on', href: '/pricing?tab=messaging' },
  { id: 'message-pricing', label: 'Message prices', href: '/pricing?tab=message-pricing' },
] as const
type Tab = (typeof TABS)[number]['id']

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await controllerPageArea('pricing')
  const { tab: raw } = await searchParams
  const tab: Tab = raw === 'ai' || raw === 'messaging' || raw === 'message-pricing' ? raw : 'server'
  return (
    <PageBody>
      <PageHeader
        title="Pricing"
        description="Server pricing and margins, AI margin and unit costs, the SMS & WhatsApp add-on fee, message prices and the shipping margin."
      />
      <TabLinks tabs={TABS} value={tab} replace />
      {tab === 'ai' ? <AiPricingClient /> : tab === 'messaging' ? <MessagingAddonPricingClient /> : tab === 'message-pricing' ? (
        <div className="space-y-4">
          <MarginCard kind="shipping" />
          <MessagePricingClient />
        </div>
      ) : <ServerPricingClient />}
    </PageBody>
  )
}
