import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { productSearch } from '@/lib/support/inbox/api/ops'
import { withStock } from '@/lib/whatsapp/stock-alerts'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Catalog search for the send-product picker: Support's search, each result with its stock state and active variants.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:read')
  if (admin instanceof NextResponse) return admin
  const res = await productSearch(request)
  if (!res.ok) return res
  try {
    const { products } = await res.json()
    return NextResponse.json({ products: await withStock(Array.isArray(products) ? products : []) })
  } catch (err) {
    console.error('[whatsapp] products GET', err)
    return NextResponse.json({ error: await adminApi('searchFailed') }, { status: 500 })
  }
}
