import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany, queryCount } from '@/lib/shared/db'
import { buildSearchClause } from '@/lib/catalog/search'
import { z } from 'zod'
import { parseBody, zNonEmpty } from '@/lib/shared/validate'
import { trackTranslations } from '@/lib/i18n/content/save'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { isWallTime, storeClockTime } from '@admin/app/(admin)/admin/coupons/_lib/store-clock'

const createCouponSchema = z.object({
  code: zNonEmpty,
  discount_type: z.enum(['percentage', 'fixed']),
  discount_value: z.number().positive(),
  valid_from: z.string().nullish(),
  valid_until: z.string().nullish(),
})

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'coupons:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const { searchParams } = new URL(request.url)
  const search = searchParams.get('search') || ''
  const isActive = searchParams.get('is_active')
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10))
  const limit = 25
  const offset = (page - 1) * limit

  const conditions: string[] = []
  const params: unknown[] = []
  let i = 1

  if (isActive === 'true' || isActive === 'false') {
    conditions.push(`is_active = $${i++}`)
    params.push(isActive === 'true')
  }
  if (search) {
    const sc = buildSearchClause(search, ['code', 'description'], i)
    conditions.push(sc.clause)
    params.push(...sc.params)
    i = sc.nextIdx
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const [coupons, total] = await Promise.all([
    queryMany(`SELECT * FROM coupons ${where} ORDER BY created_at DESC LIMIT $${i} OFFSET $${i + 1}`, [
      ...params,
      limit,
      offset,
    ]),
    queryCount(`SELECT COUNT(*) FROM coupons ${where}`, params),
  ])

  return NextResponse.json({ coupons, total })
}

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'coupons:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const body = await request.json()

  const parsed = parseBody(createCouponSchema, body)
  if (!parsed.ok) return parsed.response

  const {
    code,
    description,
    discount_type,
    discount_value,
    min_purchase_amount,
    max_discount_amount,
    usage_limit,
    usage_limit_per_user,
    valid_from,
    valid_until,
    is_active,
  } = body

  if (!code || !discount_type || discount_value == null) {
    return NextResponse.json({ error: 'code, discount_type and discount_value are required' }, { status: 400 })
  }

  // Outside India a typed time means the store's clock.
  const region = isWallTime(valid_from) || isWallTime(valid_until) ? await getStoreRegion() : null
  const at = (v: unknown) => (region ? storeClockTime(v || null, region) : v || null)
  const translations = await trackTranslations('coupon', [])
  try {
    const result = await queryMany(
      `INSERT INTO coupons (code, description, discount_type, discount_value, min_purchase_amount, max_discount_amount, usage_limit, usage_limit_per_user, valid_from, valid_until, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        code.toUpperCase(),
        description || null,
        discount_type,
        discount_value,
        min_purchase_amount || null,
        max_discount_amount || null,
        usage_limit || null,
        usage_limit_per_user || null,
        at(valid_from),
        at(valid_until),
        is_active ?? true,
      ]
    )
    if (result[0]?.id) await translations([result[0].id as string])
    return NextResponse.json({ coupon: result[0] }, { status: 201 })
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505')
      return NextResponse.json({ error: 'Coupon code already exists' }, { status: 409 })
    throw err
  }
}
