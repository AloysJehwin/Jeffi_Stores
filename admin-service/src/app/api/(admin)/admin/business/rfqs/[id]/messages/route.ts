import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryOne, query, withTransaction } from '@/lib/shared/db'
import { clearReplyDraft } from '@/lib/admin/rfq-reply-drafts'
import { notifyRfqReply } from '@/lib/business/rfq-notify'
import { adminApi } from '@/lib/i18n/api-text'
import { readHistoryQuery } from '@/lib/shared/chat-history'
import { listRfqMessages } from '@/lib/business/rfq-messages'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await requireAdminScope(request, 'business_rfqs:read')
  if (admin instanceof NextResponse) return admin

  const rfq = await queryOne<any>(`SELECT id FROM business_rfqs WHERE id = $1`, [id])
  if (!rfq) return NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })

  // ?limit=[&before=] pages it (chat-history contract); without them, the whole thread.
  const h = readHistoryQuery(new URL(request.url).searchParams)
  if (h === 'bad') return NextResponse.json({ error: await adminApi('failed') }, { status: 400 })
  return NextResponse.json(await listRfqMessages(id, h))
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await requireAdminScope(request, 'business_rfqs:write')
  if (admin instanceof NextResponse) return admin

  try {
    const rfq = await queryOne<any>(`SELECT id, status FROM business_rfqs WHERE id = $1`, [id])
    if (!rfq) return NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })
    if (['converted', 'rejected'].includes(rfq.status)) {
      return NextResponse.json({ error: 'Cannot message on a closed quote' }, { status: 400 })
    }

    const { message, counter_items } = await request.json()
    if (!message?.trim()) return NextResponse.json({ error: 'Message is required' }, { status: 400 })

    // Validate counter_items shape if provided
    if (counter_items != null) {
      if (!Array.isArray(counter_items)) {
        return NextResponse.json({ error: 'counter_items must be an array' }, { status: 400 })
      }
      for (const ci of counter_items) {
        if (!ci.rfq_item_id || ci.offered_price == null) {
          return NextResponse.json({ error: 'Each counter item needs rfq_item_id and offered_price' }, { status: 400 })
        }
      }
    }

    const msg = await queryOne<any>(
      `INSERT INTO rfq_messages (rfq_id, sender, message, counter_items)
       VALUES ($1, 'admin', $2, $3) RETURNING id, sender, message, counter_items, created_at`,
      [id, message.trim(), counter_items ? JSON.stringify(counter_items) : null]
    )

    // Move to negotiating if not already there
    if (['pending', 'reviewed'].includes(rfq.status)) {
      await query(`UPDATE business_rfqs SET status = 'negotiating' WHERE id = $1`, [id])
    }

    // The reply is sent: the admin's draft of it is done with.
    await withTransaction(c => clearReplyDraft(c, admin, id, 'sent')).catch(err => console.error('[rfq] reply draft cleanup failed', err))
    notifyRfqReply(id, msg.id).catch(err => console.error('[rfq] customer email failed', err instanceof Error ? err.message : err))

    return NextResponse.json({ message: msg })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
