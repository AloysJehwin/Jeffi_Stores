import { notFound } from 'next/navigation'
import MarketplaceConsole from '@/components/admin/marketplace/MarketplaceConsole'
import { pageChannel, rememberOpened } from '@/lib/marketplace/channel-offers'
import type { MarketplaceChannel } from '@/lib/marketplace/types'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// The console of a channel without pages of its own; opening it puts it in the menu.
export default async function ChannelPage({ params }: { params: Promise<{ channel: string }> }) {
  const spec = await pageChannel((await params).channel)
  if (!spec) notFound()
  await rememberOpened(spec.id).catch(() => {})
  return (
    <div className="p-4 sm:p-6">
      <MarketplaceConsole channel={spec.id as MarketplaceChannel} />
    </div>
  )
}
