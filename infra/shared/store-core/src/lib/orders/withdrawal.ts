import { createHash } from 'node:crypto'
import { queryMany, queryOne } from '@/lib/shared/db'
import redis from '@/lib/shared/redis'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { logActivity } from '@/lib/shared/activity'
import { productLabel, type GrainNames } from '@/lib/catalog/product-label'
import { regionFormatters } from '@/lib/i18n/store-formatters'
import type { StoreRegion } from '@/lib/region/store-region'
import { sendWithdrawalConfirmation, sendWithdrawalStaffMail, type WithdrawalStaffMail } from '@/lib/email/withdrawal'

// A declaration from a store in Europe's withdrawal page (§ 356a BGB). Every one is kept and confirmed, also when it
// matches no order or comes after the 14 days, and the visitor is never told whether an order matched. Staff get a
// bell notification, a task and an email; nothing is refunded automatically.

export interface WithdrawalInput {
  name: string
  /** Whatever identifies the contract: usually the order number. */
  order: string
  /** Empty: the whole order. */
  items?: string | null
  email: string
  locale: string
  /** The signed-in shopper, if any. */
  userId?: string | null
}

export interface WithdrawalReceipt {
  id: string
  receivedAt: string
  /** Date and time received in the store's time zone, as the page and the email show it. */
  received: string
}

type Match = { id: string; order_number: string; user_id: string | null }

const RECEIVED: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }

// The form takes any address: at most this many confirmations a day to one, so it can't be used to flood someone.
const MAIL_WINDOW_S = 24 * 3600
const MAIL_MAX = 5

/** "#1042 " → "1042": the order number as shoppers copy it. */
export function orderNumberOf(text: string): string {
  return text.trim().replace(/^#\s*/, '')
}

// Linked only when the number and the email both fit the order.
async function matchOrder(reference: string, email: string): Promise<Match | null> {
  const number = orderNumberOf(reference)
  if (!number) return null
  return queryOne<Match>(
    `SELECT o.id::text AS id, o.order_number, o.user_id::text AS user_id
       FROM orders o LEFT JOIN users u ON u.id = o.user_id
      WHERE lower(o.order_number) = lower($1)
        AND (lower(o.customer_email) = lower($2) OR lower(u.email) = lower($2))
      LIMIT 1`,
    [number, email]
  ).catch(() => null)
}

async function mayMail(email: string): Promise<boolean> {
  try {
    const key = `withdrawal-mail:${createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 32)}`
    let n = Number(await redis.incr(key))
    const ttl = Number(await redis.ttl(key))
    // -2: the window ran out between the two calls.
    if (ttl === -2) n = 1
    if (n === 1 || ttl < 0) await redis.set(key, String(n), 'EX', MAIL_WINDOW_S)
    return n <= MAIL_MAX
  } catch {
    return true
  }
}

// A mail that fails never fails the declaration.
async function mailStaff(mail: WithdrawalStaffMail): Promise<void> {
  try {
    await sendWithdrawalStaffMail(mail)
  } catch (err) {
    console.error('[withdrawal] staff mail', err)
  }
}

async function alertStaff(
  id: string,
  d: WithdrawalInput,
  items: string | null,
  order: Match | null,
  userId: string | null,
  received: string,
  receivedIn: (locale: string) => string
) {
  const what = items ? `Items: ${items}` : 'The whole order'
  const ref = order ? `order #${order.order_number}` : `"${d.order}" (no order matched)`
  const description = [
    `From: ${d.name} <${d.email}>`,
    `Order: ${d.order}${order ? '' : ' (no order matched the number and email)'}`,
    what,
    `Received: ${received}`,
    'Check the order and the 14 days before refunding: nothing is refunded automatically.',
  ].join('\n')
  await Promise.all([
    createAdminNotification({
      type: 'withdrawal_received',
      category: 'returns',
      title: `Withdrawal — ${ref}`,
      message: `${d.name} <${d.email}> — ${what}`,
      // One that matched no order opens the admin's list of withdrawals.
      link: order ? `/admin/orders/${order.id}` : '/admin/returns?tab=withdrawals',
      entityType: 'withdrawal',
      entityId: id,
      severity: 'warning',
      scope: 'returns:read',
    }).catch(() => {}),
    createAutoTask({
      userId,
      sourceKind: 'review_withdrawal',
      sourceRefId: id,
      orderId: order?.id ?? null,
      title: `Withdrawal from ${ref}`,
      description,
      priority: 'high',
      dueInDays: 1,
    }).catch(() => null),
    // The order's activity: only an order with an account has one.
    order?.user_id
      ? logActivity({
          userId: order.user_id,
          kind: 'withdrawal_received',
          referenceId: order.id,
          referenceType: 'orders',
          summary: `Withdrawal received for order #${order.order_number}: ${what}`,
          metadata: { withdrawalId: id, orderNumber: order.order_number },
        }).catch(() => {})
      : null,
    mailStaff({ id, name: d.name, email: d.email, order: d.order, items, received: receivedIn, match: order ? { id: order.id, number: order.order_number } : null }),
  ])
}

/**
 * A refund asked on the order page with the withdrawal reason, in the 14 days: declared as on the withdrawal page, so kept
 * and confirmed to the shopper, once (not while one already waits on the order). The return request told the staff.
 * `items` stays empty when every line goes back in full: the whole order.
 */
export async function recordReturnWithdrawal(
  returnRequestId: string,
  locale: string,
  region: Pick<StoreRegion, 'currency' | 'timeZone'>
): Promise<WithdrawalReceipt | null> {
  const back = await queryMany<GrainNames & { quantity: number }>(
    `SELECT ri.quantity::float8 AS quantity, ri.product_name, ri.variant_name
       FROM return_requests rr JOIN return_request_items ri ON ri.return_request_id = rr.id
      WHERE rr.id = $1
        AND EXISTS (SELECT 1 FROM order_items oi
                     WHERE oi.order_id = rr.order_id
                       AND COALESCE((SELECT SUM(x.quantity) FROM return_request_items x
                                      WHERE x.return_request_id = rr.id AND x.order_item_id = oi.id), 0) < oi.quantity - 0.0001)
      ORDER BY ri.created_at`,
    [returnRequestId]
  )
  const row = await queryOne<{ id: string; received_at: string | Date; full_name: string; order_reference: string; items: string | null; email: string; user_id: string | null }>(
    `WITH r AS (
       SELECT o.id AS order_id, o.user_id, o.order_number,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), NULLIF(TRIM(o.customer_name), ''), COALESCE(u.email, o.customer_email)) AS full_name,
              COALESCE(u.email, o.customer_email) AS email
         FROM return_requests rr
         JOIN orders o ON o.id = rr.order_id
         LEFT JOIN users u ON u.id = o.user_id
        WHERE rr.id = $1
          AND NOT EXISTS (SELECT 1 FROM withdrawal_requests w WHERE w.order_id = o.id AND w.handled_at IS NULL))
     INSERT INTO withdrawal_requests (order_id, user_id, full_name, order_reference, items, email, locale)
     SELECT order_id, user_id, full_name, order_number, $3, email, $2 FROM r WHERE email IS NOT NULL
     RETURNING id::text AS id, received_at, full_name, order_reference, items, email, user_id::text AS user_id`,
    [returnRequestId, locale, back.map(i => `${i.quantity} × ${productLabel(i, ' - ')}`).join(', ') || null]
  )
  if (!row) return null
  const at = new Date(row.received_at)
  const received = regionFormatters(locale, region).date(at, RECEIVED)
  if (await mayMail(row.email)) {
    await sendWithdrawalConfirmation({
      id: row.id,
      to: row.email,
      locale,
      name: row.full_name,
      order: row.order_reference,
      items: row.items,
      received,
      userId: row.user_id,
    }).catch(err => console.error('[withdrawal] confirmation', err))
  }
  return { id: row.id, receivedAt: at.toISOString(), received }
}

export async function recordWithdrawal(d: WithdrawalInput, region: Pick<StoreRegion, 'currency' | 'timeZone'>): Promise<WithdrawalReceipt> {
  const items = d.items?.trim() || null
  const order = await matchOrder(d.order, d.email)
  const userId = d.userId || order?.user_id || null
  const row = await queryOne<{ id: string; received_at: string | Date }>(
    `INSERT INTO withdrawal_requests (order_id, user_id, full_name, order_reference, items, email, locale)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id::text AS id, received_at`,
    [order?.id ?? null, userId, d.name, d.order, items, d.email, d.locale]
  )
  if (!row) throw new Error('withdrawal not recorded')
  const at = new Date(row.received_at)
  const receivedIn = (locale: string) => regionFormatters(locale, region).date(at, RECEIVED)
  const received = receivedIn(d.locale)
  if (await mayMail(d.email)) {
    await sendWithdrawalConfirmation({ id: row.id, to: d.email, locale: d.locale, name: d.name, order: d.order, items, received, userId }).catch(err =>
      console.error('[withdrawal] confirmation', err)
    )
  }
  await alertStaff(row.id, d, items, order, userId, received, receivedIn)
  return { id: row.id, receivedAt: at.toISOString(), received }
}
