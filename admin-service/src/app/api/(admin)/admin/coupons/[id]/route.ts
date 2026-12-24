import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import {
  actorOf,
  draftLockResponse,
  epochFrom,
  withDraftPublish,
  withDraftWrite,
  type DraftDb,
} from '@/lib/admin/draft-locks'
import { deleteCouponRow, discardReply } from '@/lib/admin/discard-rows'
import { adminApi } from '@/lib/i18n/api-text'
import { trackTranslations } from '@/lib/i18n/content/save'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { isWallTime, storeClockTime } from '@admin/app/(admin)/admin/coupons/_lib/store-clock'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'coupons:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const body = await request.json()
  const fields = [
    'code',
    'description',
    'discount_type',
    'discount_value',
    'min_purchase_amount',
    'max_discount_amount',
    'usage_limit',
    'usage_limit_per_user',
    'valid_from',
    'valid_until',
    'is_active',
    'is_draft',
  ]
  const updates: string[] = []
  const values: unknown[] = []
  let i = 1
  // Outside India a typed time means the store's clock.
  const region = isWallTime(body.valid_from) || isWallTime(body.valid_until) ? await getStoreRegion() : null

  for (const field of fields) {
    if (field in body) {
      updates.push(`${field} = $${i++}`)
      values.push(
        field === 'code' ? (body[field] as string).toUpperCase() : region && field.startsWith('valid_') ? storeClockTime(body[field], region) : body[field]
      )
    }
  }

  if (updates.length === 0) return NextResponse.json({ error: await adminApi('noFieldsToUpdate') }, { status: 400 })

  values.push(id)
  const sql = `UPDATE coupons SET ${updates.join(', ')} WHERE id = $${i} RETURNING *`
  // A body with is_draft is a create-draft save: a draft write, or its publish when false.
  const firstPublish = body.is_draft === false
  const translations = 'is_draft' in body && !firstPublish ? null : await trackTranslations('coupon', firstPublish ? [] : [id])
  let result: any[]
  try {
    if (!('is_draft' in body)) result = await queryMany(sql, values)
    else {
      const write = async (db: DraftDb) => (await db.query(sql, values)).rows
      const opts = { epoch: epochFrom(request) }
      result =
        firstPublish
          ? await withDraftPublish(actorOf(admin), 'coupon', id, write, opts)
          : await withDraftWrite(actorOf(admin), 'coupon', id, write, { ...opts, ensure: true })
    }
  } catch (err) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    throw err
  }
  if (!result.length) return NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })
  await translations?.([id])
  return NextResponse.json({ coupon: result[0] })
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'coupons:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  return discardReply(await deleteCouponRow(actorOf(admin), id))
}
