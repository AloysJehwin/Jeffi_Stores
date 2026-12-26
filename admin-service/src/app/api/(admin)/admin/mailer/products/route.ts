import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import { EFFECTIVE_MRP_SQL, EFFECTIVE_PRICE_SQL, PRICE_VARIES_SQL } from '@/lib/queries/shared'
import { buildProductSearchClause, buildProductSearchRank } from '@/lib/catalog/search'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { currencyDigits, numberTagFor } from '@jeffi/i18n'

export const dynamic = 'force-dynamic'

// Products for an email: name, link, image and price as the email shows them, a product with options at its lowest one's.
// ?q=… the ones found, best match first; ?featured=1 the featured ones, for a picker with nothing typed yet.
export async function GET(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!['mailer:write', 'campaigns:write', 'templates:write'].some(s => hasScope(admin.role, admin.scopes, s)))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const sp = req.nextUrl.searchParams
  const q = (sp.get('q') || '').trim()
  if (q.length < 2 && sp.get('featured') !== '1') return NextResponse.json({ items: [] })
  const found = q.length < 2 ? { clause: 'p.is_featured = true', params: [], nextIdx: 1 } : buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', 1, { variantSkusOf: 'p.id' })
  const best = q.length < 2 ? { rank: '0::int', params: [] } : buildProductSearchRank(q, 'p.name', 'p.search_vector', found.nextIdx, 'p.sku')
  const rows = await queryMany<{ name: string; slug: string; price: string | null; varies: boolean; mrp: string | null; image: string | null }>(
    `SELECT p.name, p.slug, (${EFFECTIVE_PRICE_SQL})::text AS price, ${PRICE_VARIES_SQL} AS varies, (${EFFECTIVE_MRP_SQL})::text AS mrp, pi.image_url AS image
       FROM products p
       LEFT JOIN LATERAL (SELECT image_url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, display_order LIMIT 1) pi ON true
      WHERE p.is_active = true AND p.is_draft = false AND ${found.clause}
      ORDER BY ${best.rank}, p.name LIMIT 12`,
    [...found.params, ...best.params]
  )
  const base = (await storeBaseUrlAsync()).replace(/\/+$/, '')
  const region = await getStoreRegion()
  // India's prices as always (the block adds ₹). Abroad grouped and rounded as the store's currency is, and each pick
  // carries that currency for the block to sign.
  const digits = currencyDigits(region.currency)
  const fmt = (v: string | null) =>
    v == null || v === ''
      ? null
      : region.isIndia
        ? Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })
        : Number(v).toLocaleString(numberTagFor(region.currency, 'en'), { minimumFractionDigits: digits, maximumFractionDigits: digits })
  const currency = region.isIndia ? {} : { currency: region.currency }
  return NextResponse.json({
    items: rows.map(r => ({
      name: r.name,
      slug: r.slug,
      url: `${base}/products/${r.slug}`,
      image: r.image,
      amount: Number(r.price),
      price: fmt(r.price),
      ...(r.varies ? { from: true } : {}),
      mrp: fmt(r.mrp),
      ...currency,
    })),
  })
}
