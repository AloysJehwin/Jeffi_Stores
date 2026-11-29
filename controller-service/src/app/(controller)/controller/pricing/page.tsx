import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import ServerPricingClient from './ServerPricingClient'
import MessagingAddonPricingClient from './MessagingAddonPricingClient'
import MessagePricingClient from './MessagePricingClient'
import AiPricingClient from './ai/AiPricingClient'

export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'server', label: 'Server', href: '/pricing' },
  { id: 'ai', label: 'AI', href: '/pricing?tab=ai' },
  { id: 'messaging', label: 'SMS & WhatsApp add-on', href: '/pricing?tab=messaging' },
  { id: 'message-pricing', label: 'Message prices', href: '/pricing?tab=message-pricing' },
] as const
type Tab = (typeof TABS)[number]['id']

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const h = await headers()
  if (!isPlatformAdmin(h.get('x-user-role') || '')) redirect('/')
  const { tab: raw } = await searchParams
  const tab: Tab = raw === 'ai' || raw === 'messaging' || raw === 'message-pricing' ? raw : 'server'
  return (
    <PageBody>
      <PageHeader
        title="Pricing"
        description="Server pricing and margins, AI unit prices (the flagship is never charged), the SMS & WhatsApp add-on fee and message prices."
      />
      <TabLinks tabs={TABS} value={tab} replace />
      {tab === 'ai' ? <AiPricingClient /> : tab === 'messaging' ? <MessagingAddonPricingClient /> : tab === 'message-pricing' ? <MessagePricingClient /> : <ServerPricingClient />}
    </PageBody>
  )
}
