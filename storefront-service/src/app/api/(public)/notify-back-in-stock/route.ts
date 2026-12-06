import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/shared/db'
import { withApiErrors } from '@storefront/lib/api-messages'
import { getTranslations } from 'next-intl/server'

export const dynamic = 'force-dynamic'

async function post(req: NextRequest) {
  const body = await req.json()
  const { productId, email } = body ?? {}

  if (!productId || typeof productId !== 'string') {
    return NextResponse.json({ error: 'productId required' }, { status: 400 })
  }
  if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: (await getTranslations('portal'))('errors.forms.emailRequired') }, { status: 400 })
  }

  await query(
    `INSERT INTO back_in_stock_notify (product_id, email)
     VALUES ($1, $2)
     ON CONFLICT (product_id, email) DO NOTHING`,
    [productId, email.toLowerCase().trim()]
  )

  return NextResponse.json({ ok: true })
}

export const POST = withApiErrors(post)
