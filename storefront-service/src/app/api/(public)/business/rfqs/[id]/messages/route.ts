import { NextRequest, NextResponse } from 'next/server'
import { authenticateBusiness } from '@/lib/auth/jwt'
import { queryOne, queryMany, query } from '@/lib/shared/db'
import { withApiErrors } from '@storefront/lib/api-messages'
import { readHistoryQuery } from '@/lib/shared/chat-history'
import { listRfqMessages } from '@/lib/business/rfq-messages'

async function get(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await authenticateBusiness(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const rfq = await queryOne<any>(`SELECT id FROM business_rfqs WHERE id = $1 AND user_id = $2`, [id, user.userId])
  if (!rfq) return NextResponse.json({ error: 'Not found', code: 'NOT_FOUND' }, { status: 404 })

  // ?limit=[&before=] pages it (chat-history contract); without them, the whole thread.
  const h = readHistoryQuery(new URL(request.url).searchParams)
  if (h === 'bad') return NextResponse.json({ error: 'Bad cursor' }, { status: 400 })
  return NextResponse.json(await listRfqMessages(id, h))
}

async function post(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await authenticateBusiness(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const rfq = await queryOne<any>(`SELECT id, status FROM business_rfqs WHERE id = $1 AND user_id = $2`, [
    id,
    user.userId,
  ])
  if (!rfq) return NextResponse.json({ error: 'Not found', code: 'NOT_FOUND' }, { status: 404 })
  if (['converted', 'rejected'].includes(rfq.status)) {
    return NextResponse.json({ error: 'Cannot message on a closed quote' }, { status: 400 })
  }

  const { message, counter_items } = await request.json()
  if (!message?.trim()) return NextResponse.json({ error: 'Message is required' }, { status: 400 })

  if (counter_items != null) {
    if (!Array.isArray(counter_items)) {
      return NextResponse.json({ error: 'counter_items must be an array' }, { status: 400 })
    }
    for (const ci of counter_items) {
      if (!ci.rfq_item_id || ci.offered_price == null || Number(ci.offered_price) < 0) {
        return NextResponse.json(
          { error: 'Each counter item needs rfq_item_id and a non-negative offered_price' },
          { status: 400 }
        )
      }
    }
    const ids = counter_items.map((c: any) => c.rfq_item_id)
    const rows = await queryMany<{ id: string }>(
      `SELECT id FROM business_rfq_items WHERE rfq_id = $1 AND id = ANY($2::uuid[])`,
      [id, ids]
    )
    if (rows.length !== ids.length) {
      return NextResponse.json({ error: 'One or more counter items do not belong to this RFQ' }, { status: 400 })
    }
  }

  const msg = await queryOne<any>(
    `INSERT INTO rfq_messages (rfq_id, sender, message, counter_items)
     VALUES ($1, 'customer', $2, $3) RETURNING id, sender, message, counter_items, created_at`,
    [id, message.trim(), counter_items && counter_items.length ? JSON.stringify(counter_items) : null]
  )

  // Move to negotiating if still pending/reviewed
  if (['pending', 'reviewed'].includes(rfq.status)) {
    await query(`UPDATE business_rfqs SET status = 'negotiating' WHERE id = $1`, [id])
  }

  return NextResponse.json({ message: msg })
}

export const GET = withApiErrors(get)

export const POST = withApiErrors(post)
