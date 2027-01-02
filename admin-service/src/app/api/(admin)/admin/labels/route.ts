import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getHost } from '@/lib/tenancy/get-host'
import { ap } from '@/lib/shared/admin-path'
import { queryMany } from '@/lib/shared/db'
import { generateLabelPDF, generateLabelSheetPDF, LABEL_SIZES, LabelProduct, LabelSize } from '@/lib/documents/label-pdf'
import { scanQuery } from '@/lib/documents/label-content'
import { adminApi } from '@/lib/i18n/api-text'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { storeDisposition } from '@/lib/documents/file-name'

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'labels:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const { product_ids, size, copies, sheet, showPrice, qrAction, codes } = await request.json()

    if (!Array.isArray(product_ids) || product_ids.length === 0) {
      return NextResponse.json({ error: await adminApi('productIdsRequired') }, { status: 400 })
    }
    // A per-item quantity arrives as repeated ids, so the item limit counts distinct ones.
    if (new Set(product_ids).size > 200 || product_ids.length > 2000) {
      return NextResponse.json({ error: 'Maximum 200 items and 2000 labels per download' }, { status: 400 })
    }
    if (!LABEL_SIZES.find(s => s.size === size)) {
      return NextResponse.json({ error: 'Invalid size' }, { status: 400 })
    }
    const copiesNum = Math.min(Math.max(parseInt(copies) || 1, 1), 100)

    const productIds: string[] = []
    const variantIds: string[] = []
    const subVariantIds: string[] = []
    for (const id of product_ids as string[]) {
      if (id.startsWith('variant:')) variantIds.push(id.slice(8))
      else if (id.startsWith('subvariant:')) subVariantIds.push(id.slice(11))
      else if (id.startsWith('product:')) productIds.push(id.slice(8))
      else productIds.push(id)
    }

    const results: LabelProduct[] = []

    if (productIds.length > 0) {
      const rows = await queryMany<LabelProduct>(
        `SELECT p.id, p.id AS product_id, NULL AS variant_id,
                p.name, NULL AS variant_name,
                p.sku, p.slug, p.mrp, p.price_ex_gst, p.base_price,
                COALESCE(p.gst_percentage, 0) AS gst_percentage,
                p.gtin, b.name AS brand_name,
                p.fragile, p.hazardous, p.flammable
         FROM products p
         LEFT JOIN brands b ON b.id = p.brand_id
         WHERE p.id = ANY($1::uuid[])`,
        [productIds]
      )
      for (const r of rows || []) {
        results.push({ ...r, id: `product:${r.id}` })
      }
    }

    if (variantIds.length > 0) {
      const rows = await queryMany<LabelProduct>(
        `SELECT 'variant:' || pv.id AS id,
                p.id AS product_id, pv.id AS variant_id,
                p.name, pv.variant_name,
                pv.sku, p.slug,
                COALESCE(pv.mrp, 0) AS mrp,
                pv.price_ex_gst,
                COALESCE(pv.price, p.base_price) AS base_price,
                COALESCE(p.gst_percentage, 0) AS gst_percentage,
                COALESCE(pv.gtin, p.gtin) AS gtin,
                b.name AS brand_name,
                p.fragile, p.hazardous, p.flammable
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         LEFT JOIN brands b ON b.id = p.brand_id
         WHERE pv.id = ANY($1::uuid[])`,
        [variantIds]
      )
      for (const r of rows || []) results.push(r)
    }

    if (subVariantIds.length > 0) {
      const rows = await queryMany<LabelProduct>(
        `SELECT 'subvariant:' || ps.id AS id,
                p.id AS product_id, pv.id AS variant_id,
                p.name,
                ps.sub_variant_name || ' (' || pv.variant_name || ')' AS variant_name,
                ps.sku, p.slug,
                COALESCE(ps.mrp, 0) AS mrp,
                ps.price_ex_gst,
                COALESCE(ps.price, 0) AS base_price,
                COALESCE(p.gst_percentage, 0) AS gst_percentage,
                COALESCE(pv.gtin, p.gtin) AS gtin,
                b.name AS brand_name,
                p.fragile, p.hazardous, p.flammable
         FROM product_sub_variants ps
         JOIN product_variants pv ON pv.id = ps.variant_id
         JOIN products p ON p.id = pv.product_id
         LEFT JOIN brands b ON b.id = p.brand_id
         WHERE ps.id = ANY($1::uuid[])`,
        [subVariantIds]
      )
      for (const r of rows || []) results.push(r)
    }

    if (results.length === 0) {
      return NextResponse.json({ error: await adminApi('noProductsFound') }, { status: 404 })
    }

    const ordered = product_ids.map(id => results.find(r => r.id === id)).filter(Boolean) as LabelProduct[]

    const host = await getHost()
    const region = await getStoreRegion()
    const orderedWithPrice = ordered.map(p => {
      const item: LabelProduct = { ...p, showPrice: showPrice === true }
      // A missing currency prints rupees with India's label words (label-layout).
      if (!region.isIndia) item.currency = region.currency
      if (codes === 'barcode' || codes === 'qr') item.codes = codes
      if (qrAction === true && p.product_id) {
        const proto = process.env.NODE_ENV === 'production' ? 'https' : 'http'
        item.qrUrl = `${proto}://${host}${ap(`/admin/dashboard?${scanQuery(p.product_id, p.variant_id)}`, host)}`
      }
      return item
    })

    const pdfBuffer = sheet
      ? await generateLabelSheetPDF(orderedWithPrice, size as LabelSize, copiesNum)
      : await generateLabelPDF(orderedWithPrice, size as LabelSize, copiesNum)

    const spec = LABEL_SIZES.find(s => s.size === size)!

    return new NextResponse(new Uint8Array(pdfBuffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': await storeDisposition('item_labels', { number: ordered.length === 1 ? ordered[0].name : spec.size }),
        'Content-Length': String(pdfBuffer.length),
      },
    })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to generate labels' }, { status: 500 })
  }
}
