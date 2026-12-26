import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { contentLocaleForRequest } from '@/lib/i18n/content/overlay'
import { localizeProductPage } from '@/lib/i18n/content/entities/catalog-read'
import { queryOne } from '@/lib/shared/db'
import {
  VARIANT_MIN_PRICE_INCL_GST_SQL,
  VARIANT_MIN_PRICE_EX_GST_SQL,
  VARIANT_STOCK_TOTAL_SQL,
  soldAsSql,
  OPTION_ORDER_SQL,
  SUB_OPTION_ORDER_SQL,
} from '@/lib/queries'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { publicProduct } from '@/lib/catalog/public-product'
import { BRAND_DEFAULTS_SQL, withBrandDefaults } from '@/lib/catalog/catalog-defaults'
import { storeSlug } from '@/lib/i18n/content/entities/catalog-slugs'
import { getProductPriorPrices } from '@/lib/catalog/prior-price'
import { unitDefaultOrderSql } from '@jeffi/api-contracts/src/selling-units'

export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  // Listings link a translated slug in the reader's language.
  const slug = await storeSlug('product', (await params).slug)
  try {
    const { gstEnabled } = await getFeatureFlags()
    const MIN_PRICE_SQL = gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL
    const product = await queryOne(
      `SELECT p.*,
      ${BRAND_DEFAULTS_SQL},
        json_build_object('id', c.id, 'name', c.name, 'slug', c.slug,
          'return_allowed',          COALESCE(c.return_allowed,          pc.return_allowed),
          'return_window_days',      COALESCE(c.return_window_days,      pc.return_window_days),
          'replacement_allowed',     COALESCE(c.replacement_allowed,     pc.replacement_allowed),
          'replacement_window_days', COALESCE(c.replacement_window_days, pc.replacement_window_days)
        ) AS categories,
        json_build_object('id', b.id, 'name', b.name, 'slug', b.slug,
          'return_allowed', b.return_allowed, 'return_window_days', b.return_window_days,
          'replacement_allowed', b.replacement_allowed, 'replacement_window_days', b.replacement_window_days
        ) AS brands,
        COALESCE(
          (SELECT json_agg(pi ORDER BY pi.display_order)
           FROM product_images pi WHERE pi.product_id = p.id),
          '[]'::json
        ) AS product_images,
        COALESCE(
          (SELECT json_agg(
             json_build_object(
               'id', pv.id, 'sku', pv.sku, 'variant_name', pv.variant_name,
               'price', pv.price, 'mrp', pv.mrp, 'price_ex_gst', pv.price_ex_gst,
               'mrp_ex_gst', pv.mrp_ex_gst,
               'stock_status', pv.stock_status, 'pricing_type', pv.pricing_type,
               'unit', pv.unit, 'numeric_value', pv.numeric_value,
               'attributes', pv.attributes, 'is_active', pv.is_active,
               'extra_delivery_days', pv.extra_delivery_days, 'extra_delivery_charge', pv.extra_delivery_charge,
               'variant_images', COALESCE(
                 (SELECT json_agg(vi ORDER BY vi.display_order ASC)
                  FROM variant_images vi WHERE vi.variant_id = pv.id),
                 '[]'::json
               ),
               'sub_variants', COALESCE(
                 (SELECT json_agg(sv ORDER BY ${SUB_OPTION_ORDER_SQL})
                  FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true),
                 '[]'::json
               )
             ) ORDER BY ${OPTION_ORDER_SQL}
           )
           FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true),
          '[]'::json
        ) AS product_variants,
        ${VARIANT_STOCK_TOTAL_SQL} AS variant_stock_total,
        ${MIN_PRICE_SQL} AS variant_min_price,
        ${soldAsSql(gstEnabled)} AS sold_as,
        COALESCE(
          (SELECT json_agg(
             json_build_object(
               'id', pu.id,
               'variant_id', pu.variant_id,
               'sub_variant_id', pu.sub_variant_id,
               'unit', pu.unit,
               'factor', pu.factor,
               'is_base', pu.is_base,
               'is_purchase_default', pu.is_purchase_default,
               'display_label', pu.display_label,
               'dimension', pu.dimension,
               'min_qty', pu.min_qty,
               'max_qty', pu.max_qty,
               'qty_step', pu.qty_step
             ) ORDER BY ${unitDefaultOrderSql('pu')}
           )
           FROM product_units pu WHERE pu.product_id = p.id
          ),
          '[]'::json
        ) AS product_units,
        COALESCE(
          (SELECT json_agg(
             json_build_object(
               'id', pur.id,
               'product_unit_id', pur.product_unit_id,
               'rule_type', pur.rule_type,
               'config', pur.config,
               'priority', pur.priority
             ) ORDER BY pur.priority
           )
           FROM product_unit_rules pur
           JOIN product_units pu2 ON pur.product_unit_id = pu2.id
           WHERE pu2.product_id = p.id AND pur.is_active = TRUE
          ),
          '[]'::json
        ) AS product_unit_rules
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN categories pc ON pc.id = c.parent_category_id
       LEFT JOIN brands b ON p.brand_id = b.id
       WHERE p.slug = $1 AND p.is_active = true AND p.is_draft = false`,
      [slug]
    )

    if (!product) {
      return NextResponse.json({ error: (await getTranslations('common'))('apiErrors.productNotFound') }, { status: 404 })
    }

    // Every media kind (variant / sub-variant scopes too); the app resolves inheritance itself.
    const { loadProductFaqs, loadProductMedia } = await import('@/lib/catalog/product-media')
    const [media, faqs, locale, prior_prices] = await Promise.all([
      loadProductMedia(product.id),
      loadProductFaqs(product.id, { publishedOnly: true }),
      contentLocaleForRequest(),
      getProductPriorPrices(product.id),
    ])
    // In the reader's language (x-jeffi-locale; the app's Accept-Language arrives as that), as on the web page: text,
    // category, FAQs, media captions and attribute terms (spec names and values via term_labels).
    const row = { ...product, media, faqs, prior_prices }
    const local = (await localizeProductPage(row, locale)) ?? row
    // Admin-only columns never leave the store.
    return NextResponse.json({ product: publicProduct(withBrandDefaults(local)) })
  } catch (err) {
    return NextResponse.json({ error: (await getTranslations('common'))('apiErrors.failed') }, { status: 500 })
  }
}
