import { NextRequest, NextResponse } from 'next/server'
import { drainOrderQueue, orderQueue, storesForSeller, type SubscribedStore } from '@/lib/amazon/notifications'
import { getTenantPlan } from '@/lib/auth/plan-gate'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { internalRequest } from '@/lib/shared/internal-http'
import { cronFlagshipBase, flagshipCronHost, storeCronHost, storeCronTarget } from '@controller/lib/cron/targets'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// CRON_JOBS `amazon_notifications` (every minute): drains the platform's Amazon order-change queue and
// has each store read the orders named, on its own admin service (which owns the store's database).

const IMPORT_PATH = '/api/cron/amazon-orders'
const CALL_TIMEOUT_MS = 25_000

async function targetFor(store: SubscribedStore): Promise<{ host: string; base: string } | null> {
  if (!store.slug) return { host: flagshipCronHost(), base: cronFlagshipBase() }
  const plan = await getTenantPlan(store.tenantId)
  if (!plan.scopes.has('amazon:read')) return null
  const layouts = process.env.CRON_STORE_BASE
    ? await import('@controller/lib/compute/store').then(m => m.storeLayouts([store.tenantId])).catch(() => new Map())
    : new Map()
  const target = storeCronTarget(store.slug, layouts.get(store.tenantId) ?? 'services', IMPORT_PATH)
  return 'skip' in target ? null : { host: storeCronHost(store.slug), base: target.base }
}

async function deliver(sellerId: string, orderIds: string[]): Promise<boolean> {
  let ok = true
  for (const store of await storesForSeller(sellerId)) {
    // A store that can't take it keeps relying on its own poll.
    const target = await targetFor(store)
    if (!target) continue
    const res = await internalRequest(`${target.base}${IMPORT_PATH}`, {
      method: 'POST',
      host: target.host,
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderIds }),
      timeoutMs: CALL_TIMEOUT_MS,
    })
    if (!res.ok) ok = false
  }
  return ok
}

export async function GET(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const queue = orderQueue()
  if (!queue) return NextResponse.json({ skipped: 'not_configured' })
  try {
    return NextResponse.json(await drainOrderQueue(queue, deliver))
  } catch (e) {
    console.error('[amazon-notifications] queue read failed', e)
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : 'Queue read failed' }, { status: 502 })
  }
}
