import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { queryOne } from '@jeffi/tenancy'
import { supplierCostSql, unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts'


// Returns PO-line defaults for a (product/leaf, supplier):
//   - conversion: the remembered purchase-unit conversion (product_suppliers)
//   - baseUnit: the default unit of the line's set in force (most specific level with units)
//   - price: the supplier's current catalogue price, code, MOQ and lead time for the leaf
// so the PO builder can default the Base Unit + Purchase Unit + factor and the line cost on pick.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'inventory:read')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  const sp = request.nextUrl.searchParams
  const productId = (sp.get('product_id') || '').trim()
  const variantId = (sp.get('variant_id') || '').trim() || null
  const subVariantId = (sp.get('sub_variant_id') || '').trim() || null
  const supplierId = (sp.get('supplier_id') || '').trim()

  if (!productId) return NextResponse.json({ conversion: null, baseUnit: null })

  try {
    // Default unit of the line's set in force.
    const baseRow = await queryOne<{ unit: string; display_label: string | null; dimension: string }>(
      `SELECT unit, display_label, dimension
       FROM product_units pu
       WHERE ${unitScopeSql('pu', '$1', '$2', '$3')}
       ORDER BY ${unitDefaultOrderSql('pu')}
       LIMIT 1`,
      [productId, variantId, subVariantId]
    )
    const baseUnit = baseRow
      ? { unit: baseRow.unit, label: baseRow.display_label || baseRow.unit, dimension: baseRow.dimension || 'count' }
      : null

    let conversion: { purchase_unit: string | null; purchase_unit_factor: number } | null = null
    let price: { unit_cost: number; gst_inclusive: boolean; supplier_sku: string | null; moq: number | null; lead_time_days: number | null } | null = null
    if (supplierId) {
      // A PO line carries the parent variant of a sub-variant; a supplier link is held at the leaf alone.
      const row = await queryOne<any>(
        `SELECT purchase_unit, purchase_unit_factor, ${supplierCostSql('ps')} AS unit_cost, gst_inclusive, supplier_sku, moq, lead_time_days
         FROM product_suppliers ps
         WHERE product_id = $1
           AND variant_id IS NOT DISTINCT FROM (CASE WHEN $3::uuid IS NULL THEN $2::uuid END)
           AND sub_variant_id IS NOT DISTINCT FROM $3::uuid
           AND supplier_id = $4
           AND is_active = true
         ORDER BY effective_date DESC, created_at DESC
         LIMIT 1`,
        [productId, variantId, subVariantId, supplierId]
      )
      if (row?.purchase_unit)
        conversion = { purchase_unit: row.purchase_unit, purchase_unit_factor: Number(row.purchase_unit_factor) || 1 }
      if (row && row.unit_cost != null && Number.isFinite(Number(row.unit_cost)))
        price = {
          unit_cost: Number(row.unit_cost),
          gst_inclusive: row.gst_inclusive === true,
          supplier_sku: row.supplier_sku || null,
          moq: row.moq == null ? null : Number(row.moq),
          lead_time_days: row.lead_time_days == null ? null : Number(row.lead_time_days),
        }
    }

    return NextResponse.json({ conversion, baseUnit, price })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Failed' }, { status: 500 })
  }
}
