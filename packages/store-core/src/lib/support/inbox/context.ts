import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { phone10 } from '@/lib/orders/by-phone'
import { documentUrl } from '@/lib/shared/customer-links'
import { isRazorpayEnabled } from '@/lib/payments/razorpay'
import { resolveRazorpayCreds } from '@/lib/integrations/resolve'
import { merchantUpiVpa, resolveUpiProvider, upiAvailable } from '@/lib/payments/upi/creds'
import type { OpsContext, OpsOrder, OpsPayment, OpsQuotation } from '../inbox-types'
import type { SessionRow } from '../sessions'
import { chatPhone, chatProvider, windowOf } from './common'

type Customer = NonNullable<OpsContext['customer']>

const PLACEHOLDER = /@customers\.invalid$/i
const DIGITS = (col: string) => `right(regexp_replace(COALESCE(${col}, ''), '\\D', '', 'g'), 10)`

async function customerRow(userId: string, matchedBy: 'account' | 'phone'): Promise<{ customer: Customer; matchedBy: 'account' | 'phone' } | null> {
  const u = await queryOne<any>(
    `SELECT u.id, u.first_name, u.last_name, u.email, u.phone, u.created_at, bp.gst_number, bp.approval_status
       FROM users u LEFT JOIN business_profiles bp ON bp.user_id = u.id WHERE u.id = $1`,
    [userId]
  )
  if (!u) return null
  return {
    matchedBy,
    customer: {
      id: u.id,
      name: [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || u.phone || u.email,
      phone: u.phone ?? null,
      email: u.email && !PLACEHOLDER.test(u.email) ? u.email : null,
      business: u.approval_status === 'approved',
      gstin: u.gst_number ?? null,
      since: u.created_at ? new Date(u.created_at).toISOString() : null,
    },
  }
}

/** The account a phone belongs to (last 10 digits), the one with the most orders when several share it. */
export async function findUserByPhone(p10: string): Promise<string | null> {
  if (p10.length < 10) return null
  const r = await queryOne<{ id: string }>(
    `SELECT u.id FROM users u
      WHERE ${DIGITS('u.phone')} = $1 AND u.user_type = 'customer' AND u.deleted_at IS NULL AND u.merged_to_user_id IS NULL AND u.is_active IS NOT FALSE
      ORDER BY (SELECT count(*) FROM orders o WHERE o.user_id = u.id) DESC, u.created_at LIMIT 1`,
    [p10]
  )
  return r?.id ?? null
}

async function loadOrders(userId: string | null, p10: string): Promise<OpsOrder[]> {
  if (!userId && p10.length < 10) return []
  const rows = await queryMany<any>(
    `SELECT o.id::text, o.order_number, o.status, o.payment_status, o.total_amount::float AS total, o.created_at, o.invoice_number,
            COALESCE((SELECT sum(p.amount) FROM payments p WHERE p.order_id = o.id AND p.status = 'completed'), 0)::float AS paid,
            (SELECT string_agg(oi.product_name, ', ' ORDER BY oi.created_at, oi.id) FROM order_items oi WHERE oi.order_id = o.id) AS items
       FROM orders o
      WHERE o.draft_of_id IS NULL
        AND (($1::uuid IS NOT NULL AND o.user_id = $1::uuid) OR ($2 <> '' AND (${DIGITS('o.customer_phone')} = $2 OR o.user_id IN (SELECT id FROM users WHERE ${DIGITS('phone')} = $2))))
      ORDER BY o.created_at DESC LIMIT 10`,
    [userId, p10.length >= 10 ? p10 : '']
  )
  return rows.map(r => {
    const settled = ['paid', 'refunded', 'cod_collected'].includes(r.payment_status) || ['cancelled', 'returned', 'cancel_rejected'].includes(r.status)
    return {
      id: r.id,
      number: r.order_number,
      status: r.status,
      paymentStatus: r.payment_status ?? null,
      total: r.total,
      due: settled ? 0 : Math.max(0, Math.round((r.total - r.paid) * 100) / 100),
      placedAt: new Date(r.created_at).toISOString(),
      items: r.items ? String(r.items).slice(0, 160) : null,
      invoiceNumber: r.invoice_number ?? null,
    }
  })
}

async function loadQuotations(userId: string | null, p10: string): Promise<OpsQuotation[]> {
  if (!userId && p10.length < 10) return []
  const rows = await queryMany<any>(
    `SELECT q.id::text, q.quote_number, q.status, q.total_amount::float AS total, q.quote_date, q.customer_response, q.converted_order_id::text, q.view_token::text
       FROM quotations q
      WHERE ($2 <> '' AND (${DIGITS('q.consignee_phone')} = $2 OR ${DIGITS('q.buyer_phone')} = $2))
         OR ($1::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM business_rfqs b WHERE b.converted_quotation_id = q.id AND b.user_id = $1::uuid))
      ORDER BY q.created_at DESC LIMIT 10`,
    [userId, p10.length >= 10 ? p10 : '']
  )
  return Promise.all(
    rows.map(async r => ({
      id: r.id,
      number: r.quote_number,
      status: r.status,
      total: r.total,
      date: new Date(r.quote_date).toISOString(),
      customerResponse: r.customer_response ?? null,
      convertedOrderId: r.converted_order_id ?? null,
      viewUrl: r.view_token && r.status !== 'draft' ? await documentUrl('quotation', r.view_token).catch(() => null) : null,
    }))
  )
}

async function loadPayments(orderIds: string[]): Promise<OpsPayment[]> {
  if (!orderIds.length) return []
  const rows = await queryMany<any>(
    `SELECT p.id::text, p.order_id::text, o.order_number, p.amount::float AS amount, COALESCE(p.gateway_method, p.payment_method) AS method,
            p.status, COALESCE(p.captured_at, p.created_at) AS at, p.transaction_id
       FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE p.order_id = ANY($1::uuid[]) ORDER BY COALESCE(p.captured_at, p.created_at) DESC LIMIT 10`,
    [orderIds]
  )
  return rows.map(r => ({
    id: r.id,
    orderId: r.order_id ?? null,
    orderNumber: r.order_number ?? null,
    amount: r.amount,
    method: r.method ?? null,
    status: r.status,
    at: new Date(r.at).toISOString(),
    reference: r.transaction_id ?? null,
  }))
}

/** What the store can send from the chat: a Razorpay link, a UPI QR on its own UPI ID, document templates (Meta). */
export async function inboxCapabilities(provider: OpsContext['provider']): Promise<OpsContext['capabilities']> {
  const tenantId = (await resolveTenantId().catch(() => null)) ?? undefined
  const [paymentLink, upiQr] = await Promise.all([
    (async () => {
      if (!(await isRazorpayEnabled().catch(() => false))) return false
      const c = await resolveRazorpayCreds(tenantId).catch(() => null)
      return !!(c?.key_id && c?.key_secret)
    })(),
    (async () => {
      if (!(await upiAvailable().catch(() => false))) return false
      return (await resolveUpiProvider(tenantId ?? null).catch(() => null))?.provider === 'upg' && !!(await merchantUpiVpa(tenantId ?? null).catch(() => null))
    })(),
  ])
  return { paymentLink, upiQr, documentTemplates: provider === 'meta' }
}

/** Everything the operations panel beside a chat shows, assembled from the DB. */
export async function buildOpsContext(s: SessionRow): Promise<OpsContext> {
  const phone = await chatPhone(s)
  const p10 = phone10(phone)
  let found = s.user_id ? await customerRow(s.user_id, 'account') : null
  if (!found) {
    const id = await findUserByPhone(p10)
    if (id) found = await customerRow(id, 'phone')
  }
  const userId = found?.customer.id ?? null
  const [orders, quotations] = await Promise.all([loadOrders(userId, p10), loadQuotations(userId, p10)])
  const payments = await loadPayments(orders.map(o => o.id))
  const provider = await chatProvider(s)
  const owing = orders.filter(o => o.due > 0)
  return {
    customer: found?.customer ?? null,
    matchedBy: found?.matchedBy ?? null,
    orders,
    quotations,
    payments,
    dues: { total: Math.round(owing.reduce((n, o) => n + o.due, 0) * 100) / 100, orders: owing.length },
    window: windowOf(s),
    provider,
    capabilities: await inboxCapabilities(provider),
    summary: s.ai_summary ? { text: s.ai_summary, at: s.ai_summary_at ? new Date(s.ai_summary_at).toISOString() : new Date(s.created_at).toISOString() } : null,
  }
}
