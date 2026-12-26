import { runChannelAlerts, type Finding } from '@/lib/channels/alerts-engine'
import { errorText, withChannelLock } from '@/lib/channels/sync-run'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { queryOne } from '@/lib/shared/db'
import { marketplaceRules } from './alerts'
import { processEvents, recordEvents, retryPendingEvents } from './ingest'
import { pollListingTasks } from './listings'
import { getAdapter } from './registry'
import { pullDueSettlements } from './settlements'
import { pushMarketplaceStock } from './stock'
import type { MarketplaceChannel } from './types'

// The {myntra,ajio,flipkart}-sync cron (every 10 min): poll orders where the adapter polls, retry order
// events the push didn't finish, poll listing submissions, pull payouts daily, push stock, then run the alert rules.

const POLL_LOOKBACK_MS = 3 * 86_400_000
const MAX_LOOKBACK_MS = 30 * 86_400_000

/** Some filters go by order date, so the window reaches back to the oldest order still on its way. */
async function pollSince(channel: MarketplaceChannel): Promise<Date> {
  const now = Date.now()
  const row = await queryOne<{ placed_at: string | Date | null }>(
    `SELECT MIN(COALESCE(placed_at, created_at)) AS placed_at FROM marketplace_orders
      WHERE channel = $1 AND status IN ('created', 'accepted', 'packed', 'ready_to_dispatch', 'shipped') AND created_at > now() - interval '30 days'`,
    [channel]
  ).catch(() => null)
  const oldest = row?.placed_at ? new Date(row.placed_at).getTime() - 3_600_000 : now
  return new Date(Math.max(now - MAX_LOOKBACK_MS, Math.min(now - POLL_LOOKBACK_MS, oldest)))
}

export async function marketplaceSyncSkip(channel: MarketplaceChannel): Promise<string | null> {
  return (await resolveMarketplaceCreds(channel)) ? null : 'not_connected'
}

export async function runMarketplaceSync(channel: MarketplaceChannel) {
  const creds = await resolveMarketplaceCreds(channel)
  if (!creds) return { skipped: 'not_connected' }
  const adapter = getAdapter(channel, creds)
  const sync = await withChannelLock(channel, `${channel}_sync`, 'sync', async ({ step, counts, errors }) => {
    if (adapter.pollOrders) {
      await step('poll_orders', async () => {
        const events = await adapter.pollOrders!(await pollSince(channel))
        if (!events.length) return 0
        const { ids } = await recordEvents(channel, events, 'poll')
        await processEvents(ids, 30_000)
        // Stored, so received: replays too, in case an earlier acknowledgement was lost.
        const orders = [...new Set(events.map(e => e.externalOrderId).filter((id): id is string => !!id))]
        if (orders.length) await adapter.ack(orders)
        return ids.length
      })
    }
    await step('events', async () => {
      const t = await retryPendingEvents(channel, { budgetMs: 60_000 })
      if (t.failed) {
        counts.events_failed = (counts.events_failed ?? 0) + t.failed
        errors.push({ step: 'events', message: `${t.failed} order update(s) failed after every retry` })
      }
      return t.done
    })
    await step('listing_tasks', async () => (await pollListingTasks(channel, adapter)).completed)
    if (adapter.settlements) await step('settlements', async () => (await pullDueSettlements(channel, adapter))?.lines ?? 0)
  })
  let stock: { status: string; counts: Record<string, number>; errors: number } | { error: string } | null = null
  try {
    const r = await pushMarketplaceStock(channel, { adapter })
    if (r) stock = { status: r.status, counts: r.counts, errors: r.errors.length }
  } catch (e) {
    stock = { error: errorText(e) }
  }
  let own: { counts?: Record<string, number>; findings?: Finding[] } | { error: string } | null = null
  if (adapter.afterSync) {
    try {
      own = await adapter.afterSync()
    } catch (e) {
      own = { error: errorText(e) }
    }
  }
  const extra = own && 'findings' in own ? (own.findings ?? []) : []
  return { status: sync.status, counts: sync.counts, errors: sync.errors.length, stock, own, alerts: await runChannelAlerts(marketplaceRules(channel), undefined, extra) }
}
