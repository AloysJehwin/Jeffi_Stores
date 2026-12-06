import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateUser } from '@/lib/auth/jwt'
import { getCookieDomain } from '@/lib/auth/cookie-domain'
import { checkAccountDeletion, deleteCustomerAccount, type DeletionBlocker } from '@/lib/account/delete-account'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The deletion library answers in English (admin uses it too), so the route words it for the customer.
async function wordedBlockers(blockers: DeletionBlocker[]) {
  const t = await getTranslations('account')
  return blockers.map(blocker => {
    const { kind, count } = blocker
    const message =
      kind === 'open_orders'
        ? t('errors.account.blockers.openOrders', { count })
        : kind === 'open_returns'
          ? t('errors.account.blockers.openReturns', { count })
          : t('errors.account.blockers.activeSubscription')
    return { ...blocker, message }
  })
}

async function deletionErrorText(error: string) {
  const t = await getTranslations('account')
  const fixed: Record<string, () => string> = {
    'Account not found': () => t('errors.account.notFound'),
    'Business accounts are closed through support. Email support@jeffistores.in.': () => t('errors.account.businessAccount'),
  }
  return fixed[error]?.() ?? error
}

// What would block deleting the signed-in customer's account, and how many orders are kept for tax.
export async function GET(request: NextRequest) {
  const t = await getTranslations('account')
  const auth = await authenticateUser(request)
  if (!auth) return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })
  const check = await checkAccountDeletion(auth.userId)
  return NextResponse.json({ ...check, blockers: await wordedBlockers(check.blockers) })
}

// Deletes the signed-in customer's account. The body must carry confirm: "DELETE".
export async function POST(request: NextRequest) {
  const t = await getTranslations('account')
  const auth = await authenticateUser(request)
  if (!auth) return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  if (body?.confirm !== 'DELETE') {
    return NextResponse.json({ error: t('errors.account.confirmDelete') }, { status: 400 })
  }
  try {
    const via = request.headers.get('x-jeffi-client') === 'mobile' ? 'app' : 'web'
    const reason = typeof body.reason === 'string' ? body.reason : null
    const result = await deleteCustomerAccount(auth.userId, { via, reason })
    if (!result.ok) {
      if ('blockers' in result) {
        const blockers = await wordedBlockers(result.blockers)
        return NextResponse.json({ error: blockers[0].message, blockers }, { status: 409 })
      }
      return NextResponse.json({ error: await deletionErrorText(result.error) }, { status: result.status })
    }

    const res = NextResponse.json({ deleted: true })
    const flags = `Path=/; Max-Age=0; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`
    const domain = getCookieDomain(request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
    for (const name of ['user_sid', 'session_id']) {
      res.headers.append('Set-Cookie', `${name}=; ${flags}`)
      if (domain) res.headers.append('Set-Cookie', `${name}=; Domain=${domain}; ${flags}`)
    }
    return res
  } catch (err) {
    console.error('[account-delete]', err)
    return NextResponse.json({ error: t('errors.account.deleteFailed') }, { status: 500 })
  }
}

