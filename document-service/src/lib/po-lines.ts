import { queryMany } from '@jeffi/tenancy'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts'
import { lineUnitJoinSql } from './selling-unit'

/** A purchase order's lines with everything its page, PDF and mails print (lib/po-paper.ts). */
export const purchaseOrderLines = (poId: string) =>
  queryMany<any>(
    `SELECT poi.id, poi.quantity, poi.unit_cost, poi.total_cost, poi.tax_rate, poi.gst_inclusive, poi.line_total_incl_gst, poi.purchase_unit,
            poi.purchase_unit_factor, poi.sku, poi.supplier_sku, poi.quantity_received, COALESCE(poi.product_name, p.name) AS product_name, pv.variant_name,
            sv.sub_variant_name, p.hsn_code, pu_base.unit AS base_unit, pu_base.factor AS base_unit_factor, pu_base.dimension AS base_unit_dimension,
            pu_sell.unit AS sell_unit, pu_sell.factor AS sell_unit_factor, pu_sell.display_label AS sell_unit_label
     FROM purchase_order_items poi
     LEFT JOIN products p ON p.id = poi.product_id
     LEFT JOIN product_variants pv ON pv.id = poi.variant_id
     LEFT JOIN product_sub_variants sv ON sv.id = poi.sub_variant_id
     ${lineUnitJoinSql('pu_base', 'poi', [])}
     -- the purchase default within the line's set in force
     LEFT JOIN LATERAL (
       SELECT pu.* FROM product_units pu
        WHERE ${unitScopeSql('pu', 'poi.product_id', 'poi.variant_id', 'poi.sub_variant_id')} AND pu.is_purchase_default = true
        ORDER BY ${unitDefaultOrderSql('pu')} LIMIT 1) pu_sell ON TRUE
     WHERE poi.po_id = $1`,
    [poId]
  )
