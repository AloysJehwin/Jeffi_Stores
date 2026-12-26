import { NextRequest, NextResponse } from 'next/server'
import { queryOne } from '@/lib/shared/db'
import {
  VARIANT_MIN_PRICE_INCL_GST_SQL,
  VARIANT_MIN_PRICE_EX_GST_SQL,
  VARIANT_MIN_MRP_SQL,
  VARIANT_STOCK_TOTAL_SQL,
  PRIOR_PRICE_SQL,
  OPTION_ORDER_SQL,
  SUB_OPTION_ORDER_SQL,
} from '@/lib/queries'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { contentLocaleForRequest } from '@/lib/i18n/content/overlay'
import { productTermTexts, withProductTerms } from '@/lib/i18n/content/entities/catalog-read'
import { termTranslations } from '@/lib/i18n/content/entities/catalog-terms'
import { storeSlug } from '@/lib/i18n/content/entities/catalog-slugs'
import { unitDefaultOrderSql } from '@jeffi/api-contracts/src/selling-units'

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  // Cards link a translated slug in the visitor's language.
  const slug = await storeSlug('product', (await params).slug)
  try {
    const { gstEnabled } = await getFeatureFlags()
    const MIN_PRICE_SQL = gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL

    const product = await queryOne(
      `
      SELECT
        COALESCE(
          (SELECT json_agg(
             jsonb_build_object(
               'id', pv.id, 'variant_name', pv.variant_name, 'sku', pv.sku,
               'price', pv.price, 'mrp', pv.mrp, 'price_ex_gst', pv.price_ex_gst,
               'stock_status', pv.stock_status,
               'pricing_type', pv.pricing_type, 'unit', pv.unit, 'numeric_value', pv.numeric_value,
               'sub_variant_type', pv.sub_variant_type, 'sell_unit_id', pv.sell_unit_id, -- still read by older app builds
               'variant_type', pv.variant_type,
               'extra_delivery_days', pv.extra_delivery_days, 'extra_delivery_charge', pv.extra_delivery_charge,
               'variant_images', COALESCE(
                 (SELECT json_agg(vi ORDER BY vi.display_order)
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
        ${MIN_PRICE_SQL} AS variant_min_price,
        ${VARIANT_MIN_MRP_SQL} AS variant_min_mrp, ${PRIOR_PRICE_SQL} AS prior_price,
        ${VARIANT_STOCK_TOTAL_SQL} AS variant_stock_total,
        COALESCE(
          (SELECT json_agg(
             json_build_object(
               'id', pu.id, 'variant_id', pu.variant_id, 'sub_variant_id', pu.sub_variant_id, 'unit', pu.unit,
               'factor', pu.factor, 'is_base', pu.is_base,
               'is_purchase_default', pu.is_purchase_default, 'display_label', pu.display_label,
               'dimension', pu.dimension, 'min_qty', pu.min_qty, 'max_qty', pu.max_qty, 'qty_step', pu.qty_step
             ) ORDER BY ${unitDefaultOrderSql('pu')}
           )
           FROM product_units pu WHERE pu.product_id = p.id AND NOT COALESCE(p.is_digital, FALSE)
          ),
          '[]'::json
        ) AS product_units,
        COALESCE(p.is_digital, FALSE) AS is_digital
      FROM products p
      WHERE p.slug = $1 AND p.is_active = true AND p.is_draft = false
    `,
      [slug]
    )

    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }

    // Variant and option names in the visitor's language.
    const locale = await contentLocaleForRequest(new URL(request.url).searchParams.get('locale'))
    const variants = withProductTerms(product, await termTranslations(productTermTexts(product), locale)).product_variants
    return NextResponse.json({
      product_variants: variants ?? [],
      product_units: product.product_units ?? [],
      variant_min_price: product.variant_min_price ?? null,
      variant_min_mrp: product.variant_min_mrp ?? null,
      variant_stock_total: product.variant_stock_total ?? 0,
      is_digital: !!product.is_digital,
    })
  } catch (err) {
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}
