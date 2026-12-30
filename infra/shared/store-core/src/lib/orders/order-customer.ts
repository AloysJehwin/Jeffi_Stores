interface OrderBuyer {
  customer_name?: string | null
  customer_email?: string | null
  /** The account, by json_build_object over a LEFT JOIN: without one an object of nulls. */
  users?: { email?: string | null; first_name?: string | null; last_name?: string | null } | null
}

/** Who the mails about an order go to: its account, else the name and address on the order. */
export function orderCustomer(o: OrderBuyer): { email: string | null; name: string } {
  const name = `${o.users?.first_name || ''} ${o.users?.last_name || ''}`.trim()
  return { email: o.users?.email || o.customer_email || null, name: name || o.customer_name?.trim() || 'Customer' }
}
