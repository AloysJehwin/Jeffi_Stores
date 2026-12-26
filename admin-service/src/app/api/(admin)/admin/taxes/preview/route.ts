import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { taxPreview } from '@/lib/tax/order-tax'

export const dynamic = 'force-dynamic'

// The tax of an invoice, quotation or counter sale while staff still type it. It saves nothing: the document works its
// own out from its saved lines, by the same rule (lib/tax). `null` for a store that charges no tax of its own, so for
// every Indian one. Without a state (a counter sale) the store's own counts.

// An amended order's own discounts and delivery; a document typed in has none.
const zAmount = z.number().min(0).max(1e12).optional()

const schema = z.object({
  lines: z.array(z.object({ productId: z.string().uuid().nullish(), amount: z.number().min(0).max(1e12) })).min(1).max(500),
  state: z.string().max(120).nullish(),
  discount: zAmount,
  shipping: zAmount,
})

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  const t = await getTranslations('admin.core')
  if (!admin) return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'invoices:write') && !hasScope(admin.role, admin.scopes, 'quotations:write'))
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  const { state, ...order } = parsed.data
  const own = state == null ? await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'business_state'`) : null
  return NextResponse.json({ tax: await taxPreview({ ...order, state: state ?? own?.value }) })
}
