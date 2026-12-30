import { NextRequest, NextResponse } from 'next/server'
import { authenticateBusiness } from '@/lib/auth/jwt'
import { queryMany, query, queryOne } from '@/lib/shared/db'
import { sendRfqSubmittedEmail } from '@/lib/shared/email-business'
import { rfqSeries } from '@/lib/business/rfq-number'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { entryNumber } from '@/lib/numbering/entry-number'
import { withApiErrors } from '@storefront/lib/api-messages'

async function post(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await authenticateBusiness(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.approvalStatus !== 'approved')
    return NextResponse.json({ error: 'Account pending approval' }, { status: 403 })

  const source = await queryOne<any>(
    `SELECT id, rfq_number, status, notes FROM business_rfqs WHERE id = $1 AND user_id = $2`,
    [id, user.userId]
  )
  if (!source) return NextResponse.json({ error: 'Not found', code: 'NOT_FOUND' }, { status: 404 })
  if (source.status !== 'rejected') {
    return NextResponse.json({ error: 'Only rejected RFQs can be resubmitted' }, { status: 400 })
  }

  const sourceItems = await queryMany<any>(
    `SELECT product_id, variant_id, sub_variant_id, description, quantity, unit, requested_price, notes, position
     FROM business_rfq_items WHERE rfq_id = $1 ORDER BY position`,
    [id]
  )
  if (sourceItems.length === 0) {
    return NextResponse.json({ error: 'Source RFQ has no items' }, { status: 400 })
  }

  const body = await request.json().catch(() => ({}))
  const additionalNotes: string | undefined = body?.notes?.trim() || undefined

  const baseNote = `Resubmitted from ${source.rfq_number}`
  const combinedNotes = additionalNotes
    ? `${baseNote}\n\n${additionalNotes}`
    : source.notes
      ? `${baseNote}\n\n${source.notes}`
      : baseNote

  const rfqNumber = await entryNumber('rfq', undefined, async () => {
    const prefix = rfqSeries(new Date(), await getStoreRegion())
    const maxRow = await queryOne<{ max_seq: string | null }>(
      `SELECT MAX(CAST(split_part(rfq_number, '/', 4) AS INTEGER)) AS max_seq FROM business_rfqs WHERE rfq_number LIKE $1 AND rfq_number ~ '^([^/]*/){3}[0-9]{1,9}$'`,
      [prefix + '%']
    )
    return `${prefix}${(parseInt(maxRow?.max_seq || '0') || 0) + 1}`
  })

  const newRfq = await queryOne<any>(
    `INSERT INTO business_rfqs (rfq_number, user_id, notes) VALUES ($1,$2,$3) RETURNING *`,
    [rfqNumber, user.userId, combinedNotes]
  )

  for (let idx = 0; idx < sourceItems.length; idx++) {
    const it = sourceItems[idx]
    await query(
      `INSERT INTO business_rfq_items (rfq_id, product_id, variant_id, sub_variant_id, description, quantity, unit, requested_price, notes, position)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        newRfq!.id,
        it.product_id,
        it.variant_id,
        it.sub_variant_id,
        it.description,
        it.quantity,
        it.unit,
        it.requested_price,
        it.notes,
        idx,
      ]
    )
  }

  const userProfile = await queryOne<{ first_name: string | null; last_name: string | null }>(
    'SELECT first_name, last_name FROM users WHERE id = $1',
    [user.userId]
  )
  const displayName = [userProfile?.first_name, userProfile?.last_name].filter(Boolean).join(' ') || user.email

  sendRfqSubmittedEmail(user.email, displayName, newRfq!.rfq_number, newRfq!.id).catch(() => {})

  return NextResponse.json({ rfq: newRfq }, { status: 201 })
}

export const POST = withApiErrors(post)
