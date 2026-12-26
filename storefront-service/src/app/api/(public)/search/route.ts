import { NextRequest, NextResponse } from 'next/server'
import { query, queryMany } from '@/lib/shared/db'
import { cookies } from 'next/headers'
import { authenticateUser } from '@/lib/auth/jwt'
import { buildProductSearchClause, buildProductSearchRank, buildSearchClause } from '@/lib/catalog/search'
import { VARIANT_MIN_PRICE_INCL_GST_SQL, VARIANT_MIN_PRICE_EX_GST_SQL, soldAsSql } from '@/lib/queries'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { asSold } from '@jeffi/api-contracts/src/sold-as'
import { CATEGORY, PRODUCT_CARD, contentLocaleForRequest, localizeRows } from '@/lib/i18n/content/overlay'
import { translationMatchClause } from '@/lib/i18n/content/search'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams.get('q')?.trim() || ''

    if (q.length < 2) {
      return NextResponse.json({ products: [], categories: [], brands: [] })
    }

    const sc = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', 1, { idCol: 'p.id::text' })
    const rk = buildProductSearchRank(q, 'p.name', 'p.search_vector', sc.nextIdx, 'p.sku')
    const catSc = buildSearchClause(q, ['name'], 1)
    // No ASCII word to match (a query in an Indian script): TRUE here would list any three.
    const noLatin = catSc.clause === 'TRUE'
    // Categories also match by their names in the store's other languages.
    const catTr = translationMatchClause('category', ['name'], 'id::text', q, catSc.nextIdx)
    const catWhere = catTr ? (noLatin ? catTr.clause : `(${catSc.clause} OR ${catTr.clause})`) : catSc.clause
    const catParams = catTr ? [...catSc.params, ...catTr.params] : catSc.params

    const { gstEnabled } = await getFeatureFlags()
    const MIN_PRICE_SQL = gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL

    const [products, categories, brands] = await Promise.all([
      queryMany(
        `
        SELECT
          p.id, p.name, p.slug, p.base_price, p.price_ex_gst, p.has_variants,
          json_build_object('id', c.id, 'name', c.name, 'slug', c.slug) AS categories,
          ${MIN_PRICE_SQL} AS variant_min_price,
          ${soldAsSql(gstEnabled)} AS sold_as,
          COALESCE(
            (SELECT json_agg(json_build_object('image_url', pi.image_url, 'thumbnail_url', pi.thumbnail_url, 'is_primary', pi.is_primary))
             FROM product_images pi WHERE pi.product_id = p.id),
            '[]'::json
          ) AS product_images
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        WHERE p.is_active = true
          AND (p.launch_date IS NULL OR p.launch_date <= (now() AT TIME ZONE (SELECT public.store_tz()))::date)
          AND (p.discontinue_date IS NULL OR p.discontinue_date > (now() AT TIME ZONE (SELECT public.store_tz()))::date)
          AND ${sc.clause}
        ORDER BY ${rk.rank}, p.name ASC
        LIMIT 6
      `,
        [...sc.params, ...rk.params]
      ),
      queryMany(
        `
        SELECT id, name, slug FROM categories
        WHERE is_active = true AND is_draft = false AND ${catWhere}
        ORDER BY name ASC
        LIMIT 3
      `,
        catParams
      ),
      queryMany(
        `
        SELECT b.id, b.name, b.slug, b.logo_url FROM brands b
        WHERE b.is_active = true AND b.is_draft = false AND ${noLatin ? 'FALSE' : catSc.clause}
          AND EXISTS (SELECT 1 FROM products p WHERE p.brand_id = b.id AND p.is_active = true)
        ORDER BY b.name ASC
        LIMIT 3
      `,
        catSc.params
      ),
    ])

    const locale = await contentLocaleForRequest(new URL(request.url).searchParams.get('locale'))
    const [productsArr, categoriesArr] = await Promise.all([
      localizeRows((products || []).map(asSold), locale, PRODUCT_CARD),
      localizeRows(categories || [], locale, CATEGORY),
    ])
    const brandsArr = brands || []

    void (async () => {
      try {
        const cookieStore = await cookies()
        const sessionId = cookieStore.get('session_id')?.value || null
        const authUser = await authenticateUser(request)
        const userId = authUser?.userId ?? null
        await query(`INSERT INTO search_logs (query, results_count, user_id, session_id) VALUES ($1, $2, $3, $4)`, [
          q.slice(0, 200),
          productsArr.length + categoriesArr.length + brandsArr.length,
          userId,
          sessionId,
        ])
      } catch {}
    })()

    return NextResponse.json({ products: productsArr, categories: categoriesArr, brands: brandsArr })
  } catch (err) {
    return NextResponse.json({ products: [], categories: [], brands: [] }, { status: 500 })
  }
}
