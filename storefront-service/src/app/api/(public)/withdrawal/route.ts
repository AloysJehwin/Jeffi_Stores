import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { asLocale } from '@jeffi/i18n'
import { parseBody } from '@/lib/shared/validate'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { isEuropeanStore } from '@/lib/legals/europe'
import { recordWithdrawal } from '@/lib/orders/withdrawal'
import { withApiErrors } from '@storefront/lib/api-messages'

// The withdrawal page's declaration, for stores in Europe (§ 356a BGB): signed in or not, no reason asked. The answer
// is the same whether or not an order matches; the confirmation goes to the email given.

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

const Declaration = z.object({
  name: z.string().trim().min(1).max(200),
  order: z.string().trim().min(1).max(200),
  items: z.string().trim().max(2000).nullish(),
  email: z.string().trim().max(254).email(),
  locale: z.string().max(10).nullish(),
})

async function post(request: NextRequest) {
  const region = await getStoreRegion()
  if (!isEuropeanStore(region.country)) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
  const parsed = parseBody(Declaration, await request.json().catch(() => null), 'withdrawal')
  if (!parsed.ok) return parsed.response
  const { name, order, items, email, locale } = parsed.data
  const auth = await authenticateAnyUser(request).catch(() => null)
  const receipt = await recordWithdrawal({ name, order, items, email, locale: asLocale(locale), userId: auth?.userId ?? null }, region)
  return NextResponse.json({ ok: true, receivedAt: receipt.receivedAt, received: receipt.received }, { headers: NO_STORE })
}

export const POST = withApiErrors(post)
