// Mirrors store-core lib/marketplace/order-guard.ts (this service doesn't depend on store-core): the
// marketplace invoices and mails its own buyer, and moves stock through its own events.
// AJIO: the order page may generate the invoice (order-invoice route, unguarded here), but it is never
// finalised from a draft, amended or emailed. GST corrects a cancel or return by credit note, not amendment.
const NAMES: Record<string, string> = { amazon: 'Amazon', myntra: 'Myntra', ajio: 'AJIO', flipkart: 'Flipkart', jiomart: 'JioMart (Reliance)' }

const AJIO = "This is an AJIO order: its invoice isn't finalised, amended or emailed from Invoices. Generate it on the order page. A cancel or return takes a credit note or AJIO's return invoice, not an amendment."

/** The 409 message for a marketplace order, or null when it is not one. */
export function marketplaceRefusal(source: unknown): string | null {
  if (source === 'ajio') return AJIO
  const name = typeof source === 'string' ? NAMES[source] : undefined
  return name ? `This is a ${name} order: use the ${name} page. Its invoices, e-invoices and customer mail aren't handled here.` : null
}

/** SQL: AJIO's invoice number sits on the order alone (every invoice of ours also has an invoices row), so we
 * hold no PDF of it. Mirrors store-core lib/marketplace/ajio-invoice.ts. */
export const ajioInvoiceSql = (o: string) =>
  `(${o}.source IS NOT DISTINCT FROM 'ajio' AND ${o}.invoice_number IS NOT NULL AND NOT EXISTS (SELECT 1 FROM invoices ai WHERE ai.order_id = ${o}.id))`
