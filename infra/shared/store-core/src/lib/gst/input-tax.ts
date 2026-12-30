// Input tax (ITC) of the goods that arrived, one rule for the ITC ledger and its export, Finance's "GST payable" and the
// assistant. A row per line of a goods receipt, on the receipt's day, worth what the supplier's bill says
// (document-service, admin/po/receive.ts): the pieces' share of the order line's total, or the cost typed at the receipt
// where that is another. Pieces an order calls received that no receipt holds count as the order says, on the day of the
// order's bill, else of the order. Goods sent back to a supplier are recorded nowhere, so nothing comes off.

/** State code, PAN, entity number, a letter or digit, check character. */
const GSTIN = `'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z][0-9A-Z]{2}$'`

// Rounded so that the lines of one receipt add up to its bill. Untaxed lines come first and so carry no tax.
const paise = (x: string) => `ROUND(SUM(${x}) OVER w, 2) - ROUND(SUM(${x}) OVER w - ${x}, 2)`

/**
 * What arrived in the store's days [from, to], SQL date expressions: po_id, po_item_id, grn_id (null without a receipt),
 * received_date, quantity (pieces), unit_cost, tax_rate, taxable, tax, claimable (the supplier has a well-formed GSTIN).
 */
export const itcLines = (from: string, to: string) => `
    SELECT r.po_id, r.po_item_id, r.grn_id, r.received_date, r.quantity, r.unit_cost, r.tax_rate, r.net AS taxable, r.gross - r.net AS tax,
           COALESCE(UPPER(TRIM(s.gstin)) ~ ${GSTIN}, false) AS claimable
      FROM (
        SELECT l.*, ${paise('l.cost / (1 + l.tax_rate / 100)')} AS net, ${paise('l.cost')} AS gross
          FROM (
            SELECT poi.po_id, gi.po_item_id, g.id AS grn_id, gi.id AS line_id, g.received_date, gi.quantity_received AS quantity, gi.unit_cost,
                   COALESCE(poi.tax_rate, 0) AS tax_rate,
                   CASE WHEN gi.unit_cost = poi.unit_cost AND poi.quantity > 0 THEN poi.total_cost * gi.quantity_received / poi.quantity
                        ELSE gi.quantity_received * gi.unit_cost * (1 + COALESCE(poi.tax_rate, 0) / 100) END AS cost
              FROM grns g JOIN grn_items gi ON gi.grn_id = g.id JOIN purchase_order_items poi ON poi.id = gi.po_item_id
             WHERE g.received_date BETWEEN ${from}::date AND ${to}::date
            UNION ALL
            SELECT o.po_id, o.id, NULL, o.id, o.day, o.pieces, o.unit_cost, o.tax_rate, o.total_cost * o.pieces / o.quantity
              FROM (
                SELECT poi.id, poi.po_id, poi.quantity, poi.unit_cost, COALESCE(poi.tax_rate, 0) AS tax_rate, poi.total_cost,
                       COALESCE((SELECT MIN(e.expense_date) FROM expenses e WHERE e.po_id = po.id AND e.grn_id IS NULL), po.order_date) AS day,
                       CASE WHEN po.status = 'received' AND SUM(COALESCE(poi.quantity_received, 0)) OVER (PARTITION BY po.id) = 0 THEN poi.quantity
                            ELSE COALESCE(poi.quantity_received, 0) END - COALESCE(got.pieces, 0) AS pieces
                  FROM purchase_orders po JOIN purchase_order_items poi ON poi.po_id = po.id
                  LEFT JOIN (SELECT gi.po_item_id, SUM(gi.quantity_received) AS pieces FROM grn_items gi GROUP BY 1) got ON got.po_item_id = poi.id
                 WHERE po.status IN ('received', 'partial')
              ) o
             WHERE o.pieces > 0 AND o.quantity > 0 AND o.day BETWEEN ${from}::date AND ${to}::date
          ) l
        WINDOW w AS (PARTITION BY l.po_id, l.grn_id ORDER BY l.tax_rate, l.line_id ROWS UNBOUNDED PRECEDING)
      ) r
      JOIN purchase_orders po ON po.id = r.po_id JOIN suppliers s ON s.id = po.supplier_id`

/** The input tax of what arrived in [from, to] that can be claimed (one value). */
export const itcClaimable = (from: string, to: string) => `(SELECT COALESCE(SUM(i.tax), 0) FROM (${itcLines(from, to)}) i WHERE i.claimable)`
