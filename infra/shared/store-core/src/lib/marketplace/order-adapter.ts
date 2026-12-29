import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { amazonConfigured, AMAZON_PUSH_DISABLED } from '@/lib/amazon/client'
import type { MarketplaceAdapter } from './adapter'
import { amazonOrdersMode, amazonOrderAdapter } from './amazon'
import { mockAdapter } from './mock'
import { getAdapter } from './registry'
import { ORDER_CHANNELS, type MarketplaceMode, type OrderChannel } from './types'

// The adapter that acts on a channel's orders. Amazon's mode is the amazon_orders_mode setting
// (live, sandbox, mock); AMAZON_PUSH_DISABLED=true makes its writes mock. Others come from the
// registry. Null = not connected (Amazon in mock mode needs no connection).

export async function resolveOrderAdapter(channel: OrderChannel): Promise<MarketplaceAdapter | null> {
  if (channel === 'amazon') {
    const mode = await amazonOrdersMode()
    if (mode === 'mock') return mockAdapter('amazon')
    if (!AMAZON_PUSH_DISABLED && !(await amazonConfigured())) return null
    if (AMAZON_PUSH_DISABLED && !(await amazonConfigured())) return mockAdapter('amazon')
    return amazonOrderAdapter({ mode })
  }
  const creds = await resolveMarketplaceCreds(channel)
  return creds ? getAdapter(channel, creds) : null
}

export async function orderChannelMode(channel: OrderChannel): Promise<MarketplaceMode | null> {
  return (await resolveOrderAdapter(channel).catch(() => null))?.mode ?? null
}

/** Each connected channel's resolved mode. */
export async function orderChannelModes(): Promise<Partial<Record<OrderChannel, MarketplaceMode>>> {
  const modes = await Promise.all(ORDER_CHANNELS.map(async c => [c, await orderChannelMode(c)] as const))
  const out: Partial<Record<OrderChannel, MarketplaceMode>> = {}
  for (const [c, m] of modes) if (m) out[c] = m
  return out
}
