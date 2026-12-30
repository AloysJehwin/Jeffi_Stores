'use client'

import { useParams } from 'next/navigation'
import { ListSkeleton } from '@/components/admin/kit/states'
import { sharedRouteSpecs } from '@/lib/marketplace/channels'
import type { MarketplaceChannel } from '@/lib/marketplace/types'
import { MarketplaceLoadingPage } from './skeletons'

/** loading.tsx gets no params: the console's loading page for the channel in the address. */
export default function ChannelLoadingPage() {
  const { channel } = useParams<{ channel: string }>()
  const spec = sharedRouteSpecs().find(c => c.id === channel)
  return spec ? <MarketplaceLoadingPage channel={spec.id as MarketplaceChannel} /> : <ListSkeleton />
}
