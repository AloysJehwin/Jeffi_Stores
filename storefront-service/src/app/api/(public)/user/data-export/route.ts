import { NextRequest, NextResponse } from 'next/server'
import { queryMany, queryOne } from '@/lib/shared/db'
import redis from '@/lib/shared/redis'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { withApiErrors } from '@storefront/lib/api-messages'

// "Download my data": the signed-in shopper's own profile, addresses, orders and withdrawals as JSON. Every query is
// keyed on the session's user id, and only named columns leave: no internal ids, staff notes, payment gateway
// payloads, tracking or advertising ids, tokens or other people's rows.

export const dynamic = 'force-dynamic'

const WINDOW_S = 3600
const MAX_PER_WINDOW = 5

// The keys order creation writes into an address snapshot; anything else in the row stays out.
const ADDRESS_KEYS = ['full_name', 'phone', 'address_line1', 'address_line2', 'landmark', 'city', 'state', 'postal_code', 'country'] as const

/** Seconds to wait when this user is over the limit, else 0. A Redis failure lets the download through. */
async function retryAfter(userId: string): Promise<number> {
  try {
    const key = `data-export:${userId}`
    let n = Number(await redis.incr(key))
    const ttl = Number(await redis.ttl(key))
    // -2: the window ran out between the two calls, so this is the first download of a new one.
    if (ttl === -2) n = 1
    if (n === 1 || ttl < 0) await redis.set(key, String(n), 'EX', WINDOW_S)
    return n > MAX_PER_WINDOW ? (ttl > 0 ? ttl : WINDOW_S) : 0
  } catch {
    return 0
  }
}

function address(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of ADDRESS_KEYS) if (row[k] != null && row[k] !== '') out[k] = row[k]
  return Object.keys(out).length ? out : null
}

async function get(request: NextRequest) {
  const auth = await authenticateUser(request)
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } })
  const userId = auth.userId

  const wait = await retryAfter(userId)
  if (wait) {
    return NextResponse.json(
      { error: 'Too many downloads. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(wait), 'Cache-Control': 'private, no-store' } }
    )
  }

  const [profile, addresses, orders] = await Promise.all([
    queryOne<Record<string, unknown>>(
      `SELECT email, phone, first_name, last_name, date_of_birth::text AS date_of_birth, avatar_url, preferred_locale,
              notification_channel, marketing_opt_out, marketing_opt_out_at, phone_verified, auth_provider, user_type,
              policies_accepted_version, policies_accepted_at, created_at, last_login,
              COALESCE((
                SELECT json_agg(json_build_object(
                         'full_name', w.full_name, 'order_reference', w.order_reference, 'items', w.items, 'email', w.email,
                         'received_at', w.received_at
                       ) ORDER BY w.received_at DESC)
                  FROM withdrawal_requests w WHERE w.user_id = users.id OR lower(w.email) = lower(users.email)
              ), '[]'::json) AS withdrawals
         FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [userId]
    ),
    queryMany<Record<string, unknown>>(
      `SELECT address_type, is_default, full_name, phone, address_line1, address_line2, landmark, city, state, state_code,
              postal_code, country, country_code, created_at, updated_at
         FROM addresses WHERE user_id = $1
        ORDER BY is_default DESC, created_at`,
      [userId]
    ),
    queryMany<Record<string, unknown>>(
      `SELECT o.order_number, o.created_at, o.status, o.payment_status, o.payment_mode,
              COALESCE(o.currency, (SELECT public.store_currency())) AS currency,
              o.subtotal, o.discount_amount, o.business_discount_amount, o.tax_amount, o.shipping_amount, o.cod_fee_amount,
              o.addons_amount, o.total_amount, o.shipping_method, o.delivery_speed, o.courier_name,
              COALESCE(NULLIF(o.tracking_number, ''), o.awb_number) AS tracking_number, o.tracking_url, o.invoice_number, o.invoice_date, o.shipped_at, o.delivered_at, o.cancelled_at, o.notes,
              o.customer_name, o.customer_email, o.customer_phone, o.buyer_gstin AS tax_number,
              COALESCE(o.shipping_address_snapshot, to_jsonb(sa)) AS shipping_address,
              COALESCE(o.billing_address_snapshot, to_jsonb(ba)) AS billing_address,
              COALESCE((
                SELECT json_agg(json_build_object(
                         'product_name', oi.product_name, 'variant_name', oi.variant_name, 'sub_variant_name', oi.sub_variant_name,
                         'quantity', oi.quantity, 'unit_price', oi.unit_price, 'discount_amount', oi.discount_amount,
                         'tax_amount', oi.tax_amount, 'total_price', oi.total_price
                       ) ORDER BY oi.created_at, oi.id)
                  FROM order_items oi WHERE oi.order_id = o.id
              ), '[]'::json) AS items
         FROM orders o
         LEFT JOIN addresses sa ON sa.id = o.shipping_address_id AND sa.user_id = o.user_id
         LEFT JOIN addresses ba ON ba.id = o.billing_address_id AND ba.user_id = o.user_id
        WHERE o.user_id = $1 AND o.status <> 'draft'
        ORDER BY o.created_at DESC`,
      [userId]
    ),
  ])
  if (!profile) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } })
  // Declarations sent from a store in Europe's withdrawal page, read with the profile: by this account or its email.
  const { withdrawals, ...own } = profile

  const body = {
    exported_at: new Date().toISOString(),
    profile: own,
    addresses: addresses ?? [],
    orders: (orders ?? []).map(o => ({ ...o, shipping_address: address(o.shipping_address), billing_address: address(o.billing_address) })),
    withdrawals: Array.isArray(withdrawals) ? withdrawals : [],
  }
  return new NextResponse(JSON.stringify(body, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="my-data.json"',
      'Cache-Control': 'private, no-store',
    },
  })
}

export const GET = withApiErrors(get)
