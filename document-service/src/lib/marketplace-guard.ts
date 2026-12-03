// Mirrors store-core lib/marketplace/order-guard.ts (this service doesn't depend on store-core): the
// marketplace invoices and mails its own buyer, and moves stock through its own events. AJIO's invoice to
// AJIO is issued from the purchase order, not from these routes.
const NAMES: Record<string, string> = { amazon: 'Amazon', myntra: 'Myntra', ajio: 'AJIO', flipkart: 'Flipkart' }

/** The 409 message for a marketplace order, or null when it is not one. */
export function marketplaceRefusal(source: unknown): string | null {
  const name = typeof source === 'string' ? NAMES[source] : undefined
  return name ? `This is a ${name} order: use the ${name} page. Its invoices, e-invoices and customer mail aren't handled here.` : null
}
