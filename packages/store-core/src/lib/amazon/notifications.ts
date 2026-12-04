import { resolveAmazonCreds } from '@/lib/integrations/resolve'
import { signedAwsFetch } from '@/lib/shared/aws-signing'
import { controlPlanePool } from '@/lib/tenant-registry'
import { FLAGSHIP_TENANT_ID, resolveTenant } from '@/lib/tenancy/tenant-context'
import { grantlessToken, spApiRequest } from './client'

// ORDER_CHANGE notifications (Notifications API v1) into one platform SQS queue, named by
// AMAZON_SP_SQS_ARN. Each store's seller is subscribed with its own authorisation; the controller
// drains the queue and tells the store which orders changed. The 15-minute order poll stays as the
// fallback, so without the queue nothing here runs.

const SCOPE = 'sellingpartnerapi::notifications'
const SUBSCRIPTION = '/notifications/v1/subscriptions/ORDER_CHANGE'
const DESTINATIONS = '/notifications/v1/destinations'
/** BuyerRequestedChange is only sent when listed. */
const CHANGE_TYPES = ['OrderStatusChange', 'BuyerRequestedChange']
export const ORDER_ID = /^\d{3}-\d{7}-\d{7}$/

export interface OrderQueue {
  arn: string
  region: string
  host: string
  url: string
}

export function orderQueue(arn = process.env.AMAZON_SP_SQS_ARN): OrderQueue | null {
  const m = /^arn:aws:sqs:([a-z0-9-]+):(\d{12}):([A-Za-z0-9_-]{1,80})$/.exec(arn?.trim() ?? '')
  if (!m) return null
  const host = `sqs.${m[1]}.amazonaws.com`
  return { arn: m[0], region: m[1], host, url: `https://${host}/${m[2]}/${m[3]}` }
}

/** The app's destination for the queue, created once (a destination belongs to the app, not a seller). */
async function ensureDestination(queue: OrderQueue): Promise<string> {
  const token = await grantlessToken(SCOPE)
  const list = await spApiRequest('GET', DESTINATIONS, { token })
  const found = (list?.payload ?? []).find((d: any) => d?.resource?.sqs?.arn === queue.arn)
  if (found) return String(found.destinationId)
  const res = await spApiRequest('POST', DESTINATIONS, {
    token,
    body: { name: 'jeffi-order-changes', resourceSpecification: { sqs: { arn: queue.arn } } },
  })
  if (!res?.payload?.destinationId) throw new Error('Amazon returned no destination id')
  return String(res.payload.destinationId)
}

async function ensureSellerSubscription(destinationId: string): Promise<string> {
  let current: any = null
  try {
    current = (await spApiRequest('GET', SUBSCRIPTION, { query: { payloadVersion: '1.0' } }))?.payload
  } catch (e: any) {
    if (e?.status !== 404) throw e
  }
  if (current?.subscriptionId) {
    // Not ours to remove: a seller's own app may feed another system of theirs.
    if (current.destinationId !== destinationId) throw new Error('This Amazon app already sends order changes somewhere else; delete that subscription to receive them here.')
    return String(current.subscriptionId)
  }
  const res = await spApiRequest('POST', SUBSCRIPTION, {
    body: {
      payloadVersion: '1.0',
      destinationId,
      processingDirective: { eventFilter: { eventFilterType: 'ORDER_CHANGE', orderChangeTypes: CHANGE_TYPES } },
    },
  })
  if (!res?.payload?.subscriptionId) throw new Error('Amazon returned no subscription id')
  return String(res.payload.subscriptionId)
}

/** Subscribes the current store's seller; asks Amazon again once a day in case it was dropped. */
export async function ensureOrderSubscription(): Promise<'off' | 'current' | 'subscribed'> {
  const queue = orderQueue()
  if (!queue) return 'off'
  const { sellerId } = await resolveAmazonCreds()
  if (!sellerId) return 'off'
  const tenantId = (await resolveTenant())?.tenantId ?? FLAGSHIP_TENANT_ID
  const pool = controlPlanePool()
  const have = await pool.query(
    `SELECT 1 FROM amazon_notification_subscriptions WHERE tenant_id = $1 AND seller_id = $2 AND queue_arn = $3 AND updated_at > now() - interval '1 day'`,
    [tenantId, sellerId, queue.arn]
  )
  if (have.rows.length) return 'current'
  const destinationId = await ensureDestination(queue)
  const subscriptionId = await ensureSellerSubscription(destinationId)
  await pool.query(
    `INSERT INTO amazon_notification_subscriptions (tenant_id, seller_id, destination_id, subscription_id, queue_arn)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tenant_id) DO UPDATE SET seller_id = EXCLUDED.seller_id, destination_id = EXCLUDED.destination_id,
       subscription_id = EXCLUDED.subscription_id, queue_arn = EXCLUDED.queue_arn, updated_at = now()`,
    [tenantId, sellerId, destinationId, subscriptionId, queue.arn]
  )
  return 'subscribed'
}

export interface SubscribedStore {
  tenantId: string
  /** Null for the flagship. */
  slug: string | null
}

/** Active stores connected to this seller account. */
export async function storesForSeller(sellerId: string): Promise<SubscribedStore[]> {
  const res = await controlPlanePool().query<{ tenant_id: string; slug: string | null; kind: string | null }>(
    `SELECT s.tenant_id, t.slug, t.kind FROM amazon_notification_subscriptions s
       LEFT JOIN tenants t ON t.id = s.tenant_id
      WHERE s.seller_id = $1 AND (s.tenant_id = $2 OR t.status = 'active')`,
    [sellerId, FLAGSHIP_TENANT_ID]
  )
  return res.rows.map(r => ({ tenantId: r.tenant_id, slug: r.tenant_id === FLAGSHIP_TENANT_ID || r.kind === 'flagship' ? null : r.slug }))
}

export function parseOrderChange(body: string): { sellerId: string; orderId: string } | null {
  try {
    const message = JSON.parse(body)
    if (message?.NotificationType !== 'ORDER_CHANGE') return null
    const change = message.Payload?.OrderChangeNotification
    const sellerId = String(change?.SellerId ?? '')
    const orderId = String(change?.AmazonOrderId ?? '')
    return sellerId && ORDER_ID.test(orderId) ? { sellerId, orderId } : null
  } catch {
    return null
  }
}

async function sqs(queue: OrderQueue, action: 'ReceiveMessage' | 'DeleteMessageBatch', input: object): Promise<any> {
  const res = await signedAwsFetch({
    service: 'sqs',
    region: queue.region,
    method: 'POST',
    hostname: queue.host,
    path: '/',
    headers: { host: queue.host, 'content-type': 'application/x-amz-json-1.0', 'x-amz-target': `AmazonSQS.${action}` },
    body: JSON.stringify({ QueueUrl: queue.url, ...input }),
  })
  if (!res.ok) throw new Error(`SQS ${action} failed (${res.status}): ${(await res.text()).slice(0, 300)}`)
  return res.json()
}

export interface DrainResult {
  received: number
  delivered: number
  ignored: number
  failed: number
}

/** Reads the queue until it is empty or `budgetMs` has passed. `deliver` gets each seller's changed
 * orders; delivered and unreadable messages are deleted, the rest return after the visibility timeout. */
export async function drainOrderQueue(queue: OrderQueue, deliver: (sellerId: string, orderIds: string[]) => Promise<boolean>, budgetMs = 20_000): Promise<DrainResult> {
  const deadline = Date.now() + budgetMs
  const out: DrainResult = { received: 0, delivered: 0, ignored: 0, failed: 0 }
  do {
    const res = await sqs(queue, 'ReceiveMessage', { MaxNumberOfMessages: 10, WaitTimeSeconds: 5, VisibilityTimeout: 120 })
    const messages: { MessageId: string; ReceiptHandle: string; Body: string }[] = res?.Messages ?? []
    if (!messages.length) break
    out.received += messages.length
    const done: typeof messages = []
    const sellers = new Map<string, { orderIds: Set<string>; messages: typeof messages }>()
    for (const m of messages) {
      const change = parseOrderChange(m.Body)
      if (!change) {
        out.ignored++
        done.push(m)
        continue
      }
      const group = sellers.get(change.sellerId) ?? { orderIds: new Set<string>(), messages: [] }
      group.orderIds.add(change.orderId)
      group.messages.push(m)
      sellers.set(change.sellerId, group)
    }
    for (const [sellerId, group] of sellers) {
      const ok = await deliver(sellerId, [...group.orderIds]).catch(e => {
        console.error('[amazon-notifications] delivery failed', e)
        return false
      })
      if (ok) {
        out.delivered += group.messages.length
        done.push(...group.messages)
      } else out.failed += group.messages.length
    }
    if (done.length) {
      await sqs(queue, 'DeleteMessageBatch', { Entries: done.map((m, i) => ({ Id: String(i), ReceiptHandle: m.ReceiptHandle })) })
    }
  } while (Date.now() < deadline)
  return out
}
