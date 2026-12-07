import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { handleRazorpayBankPost } from '@/lib/payments/bank-transfer/handlers'

export const dynamic = 'force-dynamic'

// Razorpay Checkout has no success callback for bank transfer; its payment.submit lands here.
export async function POST(request: NextRequest) {
  const user = await authenticateAnyUser(request)
  if (!user) {
    const t = await getTranslations('account')
    return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })
  }
  const isBusiness = user.isBusiness === true || request.headers.get('x-auth-portal') === 'business'
  return handleRazorpayBankPost(request, { userId: user.userId, isBusiness })
}
