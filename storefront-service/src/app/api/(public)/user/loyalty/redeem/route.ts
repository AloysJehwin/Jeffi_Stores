import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateUser } from '@/lib/auth/jwt'
import { redeemPoints, type RedeemFailure } from '@/lib/loyalty/redeem'
import { parseBody } from '@/lib/shared/validate'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

const RedeemSchema = z.object({ points: z.number().int().min(1).max(1_000_000) })

const FAILURE_STATUS: Record<RedeemFailure, number> = {
  disabled: 404,
  not_eligible: 403,
  invalid_points: 400,
  below_minimum: 400,
  insufficient_points: 400,
}

async function post(request: NextRequest) {
  const t = await getTranslations('account')
  const authUser = await authenticateUser(request)
  if (!authUser) return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })

  const parsed = parseBody(RedeemSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response

  try {
    const result = await redeemPoints(authUser.userId, parsed.data.points)
    if (result.ok) {
      return NextResponse.json({
        code: result.code,
        value: result.value,
        points: result.points,
        balance: result.balance,
      })
    }
    const messages: Record<RedeemFailure, string> = {
      disabled: t('errors.rewards.unavailable'),
      not_eligible: t('errors.rewards.notEligible'),
      invalid_points: t('errors.rewards.wholePoints'),
      below_minimum: t('errors.rewards.belowMinimum', { points: String(result.minimum) }),
      insufficient_points: t('errors.rewards.notEnoughPoints'),
    }
    return NextResponse.json(
      { error: messages[result.reason], reason: result.reason },
      { status: FAILURE_STATUS[result.reason] }
    )
  } catch {
    return NextResponse.json({ error: t('errors.account.server') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
