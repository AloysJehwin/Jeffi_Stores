const FIELDS = ['full_name', 'address_line1', 'address_line2', 'city', 'state', 'postal_code'] as const

/** The billing address of a loaded order, or null when it is the delivery address again. The order's row carries both:
 * `billing_address` from orderAddressSql, the delivery address as columns (its phone as `address_phone`). Compared by
 * what they say, because the links to the address book go when the shopper deletes an address there. */
export function separateBilling(order: Record<string, any>): Record<string, any> | null {
  const billing = order.billing_address
  if (!billing) return null
  const same = FIELDS.every(k => (billing[k] || '') === (order[k] || '')) && (billing.phone || '') === (order.address_phone || '')
  return same ? null : billing
}
