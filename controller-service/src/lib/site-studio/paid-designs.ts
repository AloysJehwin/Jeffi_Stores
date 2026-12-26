// The site designs paid for in Your site, one row per payment received: the one record the staff console counts them
// from (revenue, profitability, the activity list, Razorpay's fees). Each entry of site_studio_sessions.design_payments
// is marked paid once (markDesignPaid), at the payment's time. The tax invoice (platform_invoices kind site_design) is
// issued from these later, once the store exists, and here only names the store: counting it too would count the
// payment twice, or move it to the day the invoice was issued. A design a coupon made free is no payment.
// Columns: at, payment_id, owner_id, amount (what was paid, GST included, as plan charges are counted), tenant_id (the
// store, null until it exists).
export const PAID_DESIGNS_SQL = `
SELECT (p.e->>'paidAt')::timestamptz AS at, p.e->>'payment' AS payment_id, s.owner_id, (p.e->>'inr')::numeric AS amount,
       COALESCE(s.tenant_id, (SELECT i.tenant_id FROM platform_invoices i WHERE i.kind = 'site_design' AND i.external_ref = p.e->>'payment')) AS tenant_id
  FROM site_studio_sessions s CROSS JOIN LATERAL jsonb_array_elements(s.design_payments) AS p(e)
 WHERE s.product = 'store' AND p.e->>'payment' IS NOT NULL AND p.e->>'paidAt' IS NOT NULL AND (p.e->>'inr')::numeric > 0`
