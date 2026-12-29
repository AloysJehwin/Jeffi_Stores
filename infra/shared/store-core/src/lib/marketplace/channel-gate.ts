import { NextResponse, type NextRequest } from 'next/server'
import { requireAdminScope, type AdminJWTPayload } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { channelScopes, offeredIn, salesChannel, type SalesChannelSpec } from './channels'
import type { MarketplaceChannel } from './types'

// The gate of the shared routes /api/admin/marketplaces/[channel]/…: a channel of the description without routes of
// its own, offered in the store's country (404 otherwise), then the channel's own scope and the plan.

export type ChannelNeed = 'read' | 'write' | 'orders'
export interface ChannelRoute {
  params: Promise<{ channel: string }>
}

/** A channel the shared routes and the shared webhook serve, or null. */
export function sharedSpec(id: string): SalesChannelSpec | null {
  const spec = salesChannel(id)
  return spec && !spec.own && !spec.ordersOnly ? spec : null
}

// A region that can't be read counts as India, as getStoreRegion's own fallback does.
export const storeInIndia = () => getStoreRegion().then(r => r.isIndia, () => true)

export async function channelGate(request: NextRequest, route: ChannelRoute, need: ChannelNeed): Promise<{ admin: AdminJWTPayload; channel: MarketplaceChannel } | NextResponse> {
  const spec = sharedSpec((await route.params).channel)
  if (!spec || !offeredIn(spec, await storeInIndia())) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const scope = channelScopes(spec.id)[need]
  const admin = await withPlan(await requireAdminScope(request, scope), scope, need === 'orders' ? `${spec.name} orders` : spec.name)
  return admin instanceof NextResponse ? admin : { admin, channel: spec.id as MarketplaceChannel }
}
