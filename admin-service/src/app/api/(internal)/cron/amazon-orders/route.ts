import { NextRequest } from 'next/server'
import { channelCron, readJson } from '@/lib/channels/route'
import { runChannelAlerts } from '@/lib/channels/alerts-engine'
import { amazonConfigured } from '@/lib/amazon/client'
import { AMAZON_RULES } from '@/lib/amazon/alerts'
import { ORDER_ID } from '@/lib/amazon/notifications'
import { importAmazonOrders, importAmazonOrdersById, ordersEnabled } from '@/lib/amazon/orders'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

const ready = async () => (!(await amazonConfigured()) ? 'not_connected' : !(await ordersEnabled()) ? 'disabled' : null)

export async function GET(req: NextRequest) {
  return channelCron(
    req,
    ready,
    async () => {
      const r = await importAmazonOrders()
      return { status: r.status, counts: r.counts, errors: r.errors.length, alerts: await runChannelAlerts(AMAZON_RULES) }
    }
  )
}

/** Order-change notifications: the controller names the orders; read just those. A failure answers 500,
 * so the message stays on the queue. */
export async function POST(req: NextRequest) {
  return channelCron(req, ready, async () => {
    const body = await readJson(req)
    const ids: string[] = (Array.isArray(body?.orderIds) ? body.orderIds : []).filter((id: unknown) => typeof id === 'string' && ORDER_ID.test(id))
    const r = await importAmazonOrdersById(ids.slice(0, 10))
    if (r.error) throw new Error(r.error)
    return r
  })
}
