// Mirrors store-core lib/marketplace/order-guard.ts (this service doesn't depend on store-core): the
// marketplace invoices and mails its own buyer, and moves stock through its own events.
// AJIO: the order page may generate the invoice (order-invoice route, unguarded here), but it is never
// finalised from a draft, amended or emailed. GST corrects a cancel or return by credit note, not amendment.
const NAMES: Record<string, string> = { amazon: 'Amazon', myntra: 'Myntra', ajio: 'AJIO', flipkart: 'Flipkart', jiomart: 'JioMart (Reliance)', ebay: 'eBay' }

// AJIO and JioMart: the invoice is generated on the order page, never finalised from a draft, amended or emailed here.
const ownInvoice = (name: string) =>
  `This is ${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name} order: its invoice isn't finalised, amended or emailed from Invoices. Generate it on the order page. A cancel or return takes a credit note or ${name}'s return invoice, not an amendment.`

/** The 409 message for a marketplace order, or null when it is not one. */
export function marketplaceRefusal(source: unknown): string | null {
  if (issuesInvoiceNumbers(source)) return ownInvoice(THEIR_INVOICE[source as string].name)
  const name = typeof source === 'string' ? NAMES[source] : undefined
  return name ? `This is a ${name} order: use the ${name} page. Its invoices, e-invoices and customer mail aren't handled here.` : null
}

/** Marketplaces that may issue the order's invoice number themselves, and where the seller downloads it. Mirrors
 * the description's issuesInvoiceNumbers (store-core lib/marketplace/channels.ts). */
export const THEIR_INVOICE: Record<string, { name: string; portal: string }> = {
  ajio: { name: 'AJIO', portal: 'AJIO Seller Central' },
  jiomart: { name: 'JioMart', portal: 'the JioMart seller portal' },
}

export const issuesInvoiceNumbers = (source: unknown): boolean => typeof source === 'string' && Object.hasOwn(THEIR_INVOICE, source)

/** Their number on an order: there is no PDF of it here, and none of ours is made under it. */
export const theirInvoiceHeld = (source: string, number: string) => {
  const c = THEIR_INVOICE[source] ?? { name: 'the marketplace', portal: 'its seller portal' }
  return `Invoice ${number} is ${c.name}'s, so there is no PDF of it here. Download it from ${c.portal}.`
}

/** SQL: the marketplace's own invoice number sits on the order alone (every invoice of ours also has an invoices
 * row), so we hold no PDF of it. Mirrors store-core lib/marketplace/ajio-invoice.ts. */
export const theirInvoiceSql = (o: string) =>
  `(${o}.source IN (${Object.keys(THEIR_INVOICE).map(c => `'${c}'`).join(', ')}) AND ${o}.invoice_number IS NOT NULL AND NOT EXISTS (SELECT 1 FROM invoices ai WHERE ai.order_id = ${o}.id))`
