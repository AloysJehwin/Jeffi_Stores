import { NextRequest } from 'next/server'
import { channelCron } from '@/lib/channels/route'
import { errorText } from '@/lib/channels/sync-run'
import { runChannelAlerts } from '@/lib/channels/alerts-engine'
import { adsRuleSet } from '@/lib/marketplace-ads/alerts'
import { pullFlipkartSettlements } from '@/lib/marketplace/flipkart-reports'
import { marketplaceSyncSkip, runMarketplaceSync } from '@/lib/marketplace/sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

// Order events, listing tasks, stock, alerts and settlement reports; the ads alerts run too (they need no connection).
export async function GET(req: NextRequest) {
  return channelCron(
    req,
    async () => null,
    async () => {
      const adsAlerts = await runChannelAlerts(adsRuleSet('flipkart_ads'))
      const skip = await marketplaceSyncSkip('flipkart')
      if (skip) return { skipped: skip, adsAlerts }
      const sync = await runMarketplaceSync('flipkart')
      const settlements = await pullFlipkartSettlements({ manual: false }).catch(e => ({ status: 'failed', message: errorText(e) }))
      return { ...sync, adsAlerts, settlements }
    }
  )
}
