import { NextRequest, NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatMoney } from '@jeffi/i18n'
import { z } from 'zod'
import { queryOne } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { parseBody, zNonEmpty, zCurrency } from '@/lib/shared/validate'
import { contentLocaleForRequest, localizeOne } from '@/lib/i18n/content/overlay'
import { COUPON } from '@/lib/i18n/content/entities/commerce'
import { REWARD_GAME_CAMPAIGN_PREFIX, wonCouponDescriptions } from '@/lib/rewards/game'
import { withApiErrors } from '@storefront/lib/api-messages'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { roundStoreMoney } from '@/lib/orders/store-money'

const ApplyCouponSchema = z.union([
  z.object({ code: zNonEmpty, subtotal: zCurrency, couponId: z.string().uuid().optional() }),
  z.object({ couponId: z.string().uuid(), subtotal: zCurrency, code: zNonEmpty.optional() }),
])

async function post(request: NextRequest) {
  const t = await getTranslations('checkout')
  try {
    const authUser = await authenticateUser(request)
    if (!authUser) {
      return NextResponse.json({ error: t('errors.coupon.signIn') }, { status: 401 })
    }

    const body = await request.json()
    const parsed = parseBody(ApplyCouponSchema, body)
    if (!parsed.ok) return parsed.response
    const { code, couponId: lookupId, subtotal } = parsed.data

    const coupon = await queryOne<{
      id: string
      code: string
      description: string | null
      discount_type: string
      discount_value: number
      min_purchase_amount: number | null
      max_discount_amount: number | null
      usage_limit: number | null
      usage_limit_per_user: number | null
      times_used: number
      valid_from: string | null
      valid_until: string | null
      is_active: boolean
      generated_for_user_id: string | null
      generated_for_campaign?: string | null
    }>(
      lookupId ? `SELECT * FROM coupons WHERE id = $1` : `SELECT * FROM coupons WHERE code = $1`,
      lookupId ? [lookupId] : [code!.toUpperCase().trim()]
    )

    if (!coupon) {
      return NextResponse.json({ error: t('errors.coupon.invalid') }, { status: 404 })
    }

    const eligibleCount = await queryOne<{ cnt: string }>(
      `SELECT COUNT(*) AS cnt FROM coupon_eligible_users WHERE coupon_id = $1`,
      [coupon.id]
    )
    if (eligibleCount && parseInt(eligibleCount.cnt) > 0) {
      const isEligible = await queryOne(`SELECT 1 FROM coupon_eligible_users WHERE coupon_id = $1 AND user_id = $2`, [
        coupon.id,
        authUser.userId,
      ])
      if (!isEligible) {
        return NextResponse.json({ error: t('errors.coupon.notForAccount') }, { status: 400 })
      }
    }

    if (coupon.generated_for_user_id && coupon.generated_for_user_id !== authUser.userId) {
      return NextResponse.json({ error: t('errors.coupon.notForAccount') }, { status: 400 })
    }

    if (!coupon.is_active) {
      return NextResponse.json({ error: t('errors.coupon.inactive') }, { status: 400 })
    }

    const now = new Date()
    if (coupon.valid_from && new Date(coupon.valid_from) > now) {
      return NextResponse.json({ error: t('errors.coupon.notYet') }, { status: 400 })
    }
    if (coupon.valid_until && new Date(coupon.valid_until) < now) {
      return NextResponse.json({ error: t('errors.coupon.expired') }, { status: 400 })
    }

    if (coupon.usage_limit !== null && coupon.times_used >= coupon.usage_limit) {
      return NextResponse.json({ error: t('errors.coupon.usageLimit') }, { status: 400 })
    }

    if (coupon.usage_limit_per_user !== null) {
      const userUsage = await queryOne<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM coupon_usage WHERE coupon_id = $1 AND user_id = $2`,
        [coupon.id, authUser.userId]
      )
      if (userUsage && parseInt(userUsage.cnt) >= coupon.usage_limit_per_user) {
        return NextResponse.json({ error: t('errors.coupon.userLimit') }, { status: 400 })
      }
    }

    const orderSubtotal = typeof subtotal === 'number' ? subtotal : 0
    const { currency } = await getStoreRegion()

    if (coupon.min_purchase_amount !== null && orderSubtotal < coupon.min_purchase_amount) {
      const min = Number(coupon.min_purchase_amount)
      const amount = formatMoney(min, { currency, fractionDigits: Number.isInteger(min) ? 0 : 2, locale: await getLocale().catch(() => undefined) })
      return NextResponse.json({ error: t('errors.coupon.minPurchase', { amount }) }, { status: 400 })
    }

    let discountAmount = 0
    if (coupon.discount_type === 'percentage') {
      discountAmount = (orderSubtotal * Number(coupon.discount_value)) / 100
      if (coupon.max_discount_amount !== null) {
        discountAmount = Math.min(discountAmount, Number(coupon.max_discount_amount))
      }
    } else {
      discountAmount = Number(coupon.discount_value)
    }

    discountAmount = Math.min(discountAmount, orderSubtotal)
    // Whole yen in a JPY store: the order takes the same amount (validateCouponForUser).
    discountAmount = roundStoreMoney(discountAmount, currency)

    const locale = await contentLocaleForRequest(new URL(request.url).searchParams.get('locale'))
    // A game win's line is built from the catalog around the translated prize; other coupons through the overlay.
    const won = coupon.generated_for_campaign?.startsWith(REWARD_GAME_CAMPAIGN_PREFIX)
      ? (await wonCouponDescriptions([coupon.id], locale).catch(() => new Map<string, string>())).get(coupon.id)
      : undefined
    const shown = won ? null : await localizeOne({ id: coupon.id, description: coupon.description }, locale, COUPON)
    return NextResponse.json({
      couponId: coupon.id,
      code: coupon.code,
      description: won ?? shown?.description ?? coupon.description,
      discountType: coupon.discount_type,
      discountValue: Number(coupon.discount_value),
      discountAmount,
      maxDiscountAmount: coupon.max_discount_amount ? Number(coupon.max_discount_amount) : null,
    })
  } catch {
    return NextResponse.json({ error: t('errors.checkout.serverError') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
