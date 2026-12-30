import { NextRequest, NextResponse } from 'next/server'
import { queryMany, queryOne } from '@/lib/shared/db'
import { categoryProductCounts } from '@/lib/catalog/storefront-counts'
import { CATEGORY, contentLocaleForRequest, localizeOne, localizeRows } from '@/lib/i18n/content/overlay'
import { withLinkSlugs } from '@/lib/i18n/content/entities/catalog-read'
import { decodeSlugParam, sourceSlugFor } from '@/lib/i18n/content/entities/catalog-slugs'
import { withApiErrors } from '@storefront/lib/api-messages'
import { getTranslations } from 'next-intl/server'

export async function OPTIONS() {
  return new NextResponse(null, { status: 204 })
}

// ?slug=: one category's page profile (infra/docs/BRAND_CATEGORY_PLAN.md §3.2) with its published FAQs, for the app.
const CATEGORY_DETAIL_COLUMNS = [
  'id', 'name', 'slug', 'parent_category_id', 'image_url', 'display_order', 'description', 'icon_name',
  'hero_image_desktop', 'hero_image_mobile', 'short_name', 'tagline', 'show_in_nav', 'is_featured',
  'banner_link_url', 'default_sort', 'listing_layout', 'seo_content', 'non_returnable_reason', 'cod_allowed',
].join(', ')

async function get(request: NextRequest) {
  const params = new URL(request.url).searchParams
  const slug = params.get('slug')
  const locale = await contentLocaleForRequest(params.get('locale'))
  if (slug) {
    const read = (s: string) =>
      queryOne<{ id: string }>(`SELECT ${CATEGORY_DETAIL_COLUMNS} FROM categories WHERE slug = $1 AND is_active = true LIMIT 1`, [s])
    // A link may carry a translated slug.
    let category = await read(slug)
    if (!category) {
      const source = await sourceSlugFor('category', decodeSlugParam(slug))
      if (source) category = await read(source)
    }
    if (!category) return NextResponse.json({ error: (await getTranslations('common'))('apiErrors.categoryNotFound') }, { status: 404 })
    const faqs = await queryMany(
      `SELECT id, question, answer FROM category_faqs
        WHERE category_id = $1 AND published = true ORDER BY sort_order ASC, created_at ASC`,
      [category.id]
    )
    return NextResponse.json({ category: { ...(await localizeOne(category, locale, CATEGORY)), faqs } })
  }

  // ?counts=1: the /categories page's extras (description, icon, tagline, menu flags, own active product count) for the app.
  const withCounts = params.get('counts') === '1'
  const [categories, counts] = await Promise.all([
    queryMany<{ id: string }>(
      `SELECT id, name, slug, parent_category_id, image_url, display_order${
        withCounts ? ', description, icon_name, short_name, tagline, show_in_nav, is_featured' : ''
      }
       FROM categories WHERE is_active = true ORDER BY display_order ASC, name ASC`,
      []
    ),
    withCounts ? categoryProductCounts() : null,
  ])

  // `slug` stays the store's (the app filters by it); `link_slug` is the page link in the request language.
  const local = await withLinkSlugs('category', await localizeRows(categories || [], locale, CATEGORY), locale)
  return NextResponse.json({
    categories: counts ? local.map(c => ({ ...c, product_count: counts[c.id] || 0 })) : local,
  })
}

export const GET = withApiErrors(get)
