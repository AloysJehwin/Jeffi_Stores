import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { listAccountCoupons } from '@/lib/rewards/account-coupons'
import { contentLocaleForRequest } from '@/lib/i18n/content/overlay'

export const dynamic = 'force-dynamic'

/** The signed-in customer's personal coupons with their status; `?status=usable` for just the usable ones. */
export async function GET(request: NextRequest) {
  const auth = await authenticateAnyUser(request)
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const usableOnly = request.nextUrl.searchParams.get('status') === 'usable'
    const locale = await contentLocaleForRequest(new URL(request.url).searchParams.get('locale'))
    const coupons = await listAccountCoupons(auth.userId, { usableOnly, locale })
    return NextResponse.json({ coupons }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('[account/coupons]', err)
    const t = await getTranslations('account')
    return NextResponse.json({ error: t('errors.account.couponsFailed') }, { status: 500 })
  }
}
