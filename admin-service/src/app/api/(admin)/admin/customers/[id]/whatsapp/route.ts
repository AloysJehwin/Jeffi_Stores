import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany } from '@/lib/shared/db'
import { logActivity } from '@/lib/shared/activity'
import { WA_TEMPLATE_REGISTRY, sendTemplateByKey, sendFreeTextWhatsApp } from '@/lib/shared/whatsapp'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { getHost } from '@/lib/tenancy/get-host'
import { formsHostForHost } from '@/lib/tenancy/forms-host'
import { agentAttachments } from '@/lib/support/admin'
import { sendDriveFileWhatsApp } from '@/lib/support/whatsapp'
import { adminApi } from '@/lib/i18n/api-text'
import { readHistoryQuery, toHistoryPage } from '@/lib/shared/chat-history'
import { regionFormatters } from '@/lib/i18n/store-formatters'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

function last10(phone: string | null | undefined): string {
  return String(phone || '')
    .replace(/\D/g, '')
    .slice(-10)
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'crm:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const user = await queryOne<{ phone: string | null; email: string | null }>(
    'SELECT email, phone FROM users WHERE id = $1',
    [id]
  )
  const phone = user?.phone ?? null
  const email = user?.email ?? null
  const digits = last10(phone)

  // The newest page of the thread (chat-history contract; ?before= is the page above, and answers the thread alone).
  const h = readHistoryQuery(req.nextUrl.searchParams)
  if (h === 'bad') return NextResponse.json({ error: await adminApi('failed') }, { status: 400 })
  const page = { before: h?.before ?? null, limit: h?.limit ?? 200 }
  let thread: any[] = []
  let more = { hasMore: false, nextCursor: null as string | null }
  if (digits) {
    const at = `COALESCE(m.sent_at, 'epoch'::timestamptz)`
    const rows = await queryMany(
      `SELECT m.id, m.direction, m.to_number, m.from_number, m.body, m.kind, m.status, m.delivery_status, m.error, m.provider_sid, m.sent_at
       FROM message_logs m
       WHERE m.channel = 'whatsapp'
         AND (regexp_replace(m.to_number, '\\D', '', 'g') LIKE '%' || $1
              OR regexp_replace(m.from_number, '\\D', '', 'g') LIKE '%' || $1)
         AND NOT EXISTS (SELECT 1 FROM support_messages sm JOIN support_sessions ss ON ss.id = sm.session_id
                          WHERE sm.provider_sid = m.provider_sid AND ss.channel = 'whatsapp' AND ss.wa_provider = 'meta')
         ${page.before ? `AND (${at}, m.id) < (SELECT COALESCE(c.sent_at, 'epoch'::timestamptz), c.id FROM message_logs c WHERE c.id = $2)` : ''}
       ORDER BY ${at} DESC, m.id DESC
       LIMIT ${page.limit + 1}`,
      page.before ? [digits, page.before] : [digits]
    )
    const p = toHistoryPage(rows, page.limit, r => r.id)
    thread = p.messages
    more = { hasMore: p.hasMore, nextCursor: p.nextCursor }
  }
  if (page.before) return NextResponse.json({ thread, ...more })

  // --- Best-effort prefill data (each query isolated so one failure doesn't break the response) ---

  let cartItemsSummary = ''
  let cartCount = 0
  try {
    const cartRows = await queryMany<{ name: string; quantity: number }>(
      `SELECT p.name, ci.quantity::float AS quantity
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.user_id = $1 AND ci.saved_for_later = FALSE`,
      [id]
    )
    cartCount = cartRows.length
    if (cartRows.length > 0) {
      const parts = cartRows.slice(0, 3).map(r => `${r.name} x${r.quantity}`)
      const extra = cartRows.length - 3
      cartItemsSummary = extra > 0 ? `${parts.join(', ')} and ${extra} more` : parts.join(', ')
    }
  } catch {}

  let latestOrder: { order_number: string; total_amount: string | number; id: string } | null = null
  try {
    latestOrder = await queryOne<{ order_number: string; total_amount: string | number; id: string }>(
      `SELECT order_number, total_amount, id FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [id]
    )
  } catch {}

  let latestOrderProduct = ''
  if (latestOrder) {
    try {
      const item = await queryOne<{ product_name: string }>(
        `SELECT product_name FROM order_items WHERE order_id = $1 LIMIT 1`,
        [latestOrder.id]
      )
      latestOrderProduct = item?.product_name ?? ''
    } catch {}
  }

  let notifyProduct = ''
  if (email) {
    try {
      const notify = await queryOne<{ name: string }>(
        `SELECT p.name
         FROM back_in_stock_notify n
         JOIN products p ON p.id = n.product_id
         WHERE n.email = $1 AND n.notified = false
         ORDER BY n.created_at DESC LIMIT 1`,
        [email]
      )
      notifyProduct = notify?.name ?? ''
    } catch {}
  }

  let feedbackUrl = ''
  try {
    let form = await queryOne<{ slug: string }>(
      `SELECT slug FROM review_forms WHERE is_active = true AND template_type = 'product_feedback' ORDER BY created_at DESC LIMIT 1`
    )
    if (!form) {
      form = await queryOne<{ slug: string }>(
        `SELECT slug FROM review_forms WHERE is_active = true ORDER BY created_at DESC LIMIT 1`
      )
    }
    if (form?.slug) feedbackUrl = `https://${formsHostForHost(await getHost())}/${form.slug}`
  } catch {}

  const cartUrl = `${await storeBaseUrlAsync()}/cart`

  let amountFormatted = ''
  if (latestOrder) {
    try {
      // Whole units of the store's currency, as the message template shows the amount.
      amountFormatted = regionFormatters('en', await getStoreRegion()).money(Number(latestOrder.total_amount), { fractionDigits: 0 })
    } catch {}
  }

  const prefill = {
    cartItemsSummary,
    cartCount,
    latestOrder,
    latestOrderProduct,
    notifyProduct,
    feedbackUrl,
    cartUrl,
    amountFormatted,
  }

  const availability = {
    abandoned_cart: cartCount > 0,
    back_in_stock: !!notifyProduct,
    reorder_reminder: !!latestOrderProduct,
    return_initiated: !!latestOrder,
    refund_processed: !!latestOrder,
    feedback_request: !!latestOrder,
    promo_offer: true,
    new_arrivals: true,
    festive_greeting: true,
    support_reply: true,
    support_ticket_created: true,
    support_resolved: true,
  }

  return NextResponse.json({ phone, thread, ...more, templates: WA_TEMPLATE_REGISTRY, prefill, availability })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'crm:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const { templateKey, variables, text, attachmentIds } = await req.json()
  const fileIds: string[] = Array.isArray(attachmentIds) ? attachmentIds.filter((x: unknown) => typeof x === 'string').slice(0, 10) : []

  const user = await queryOne<{ phone: string | null }>('SELECT phone FROM users WHERE id = $1', [id])
  const phone = user?.phone ?? null
  if (!phone) return NextResponse.json({ error: 'Customer has no phone number' }, { status: 400 })

  let ok = false
  if (templateKey) {
    ok = await sendTemplateByKey(phone, String(templateKey), variables || {})
  } else if ((text && String(text).trim()) || fileIds.length) {
    // Drive files the admin can open, as media after the text (all inside the 24h window).
    if (fileIds.length && !(await agentAttachments({ adminId: admin.adminId, role: admin.role, scopes: admin.scopes ?? [] }, fileIds).catch(() => null))) {
      return NextResponse.json({ error: await adminApi('attachmentNotFound') }, { status: 400 })
    }
    ok = text && String(text).trim() ? await sendFreeTextWhatsApp({ phone, body: String(text).trim() }) : true
    for (const fid of fileIds) if (ok) ok = !!(await sendDriveFileWhatsApp(phone, fid, 'crm_whatsapp')).sid
  } else {
    return NextResponse.json({ error: 'templateKey or text is required' }, { status: 400 })
  }

  if (ok) {
    logActivity({
      userId: id,
      actorId: admin.adminId,
      kind: 'whatsapp_sent',
      summary: 'WhatsApp message sent',
      metadata: { templateKey: templateKey ?? null },
    }).catch(() => {})
    return NextResponse.json({ success: true })
  }

  return NextResponse.json({
    success: false,
    error: 'Send failed (may require an approved template or 24h window)',
  })
}
