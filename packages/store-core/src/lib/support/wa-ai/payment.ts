import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { phone10 } from '@/lib/orders/by-phone'
import type { SessionRow } from '../sessions'
import type { PaymentReading } from '../inbox-types'

// A payment screenshot only SUGGESTS which open UPI payment it settles; staff confirm it (payment route).

export const OPEN_INTENT_STATUSES = ['pending', 'queued', 'active', 'processing', 'awaiting_confirmation']
// confirmUpgUtr only takes a UTR on a payment that failed or expired, so those count while they are fresh.
const RECENT_DEAD = ['failed', 'expired']

/** The customer's newest open UPI payment for exactly this amount (₹), or null. */
export async function matchPaymentIntent(session: SessionRow, amount: number | null): Promise<PaymentReading['intent']> {
  if (!amount || !(amount > 0)) return null
  const paise = Math.round(amount * 100)
  const p10 = phone10(session.contact_phone)
  const rows = await queryMany<{ id: string; amount_paise: string; status: string; order_id: string | null; order_number: string | null }>(
    `SELECT i.id::text, i.amount_paise::text, i.status, o.id::text AS order_id, o.order_number
       FROM upi_payment_intents i
       LEFT JOIN orders o ON o.id::text = i.refs->>'orderId'
      WHERE i.purpose IN ('order', 'order_draft') AND i.amount_paise = $1
        AND (i.status = ANY($2::text[]) OR (i.status = ANY($3::text[]) AND i.created_at > now() - interval '3 days'))
        AND (
          ($4::text IS NOT NULL AND (i.refs->>'userId' = $4 OR o.user_id::text = $4))
          OR ($5 <> '' AND right(regexp_replace(COALESCE(o.customer_phone, ''), '\\D', '', 'g'), 10) = $5)
        )
      ORDER BY i.created_at DESC LIMIT 1`,
    [paise, OPEN_INTENT_STATUSES, RECENT_DEAD, session.user_id, p10.length === 10 ? p10 : '']
  ).catch(() => [])
  const r = rows[0]
  return r ? { id: r.id, orderId: r.order_id, orderNumber: r.order_number, amount: Number(r.amount_paise) / 100, status: r.status } : null
}
