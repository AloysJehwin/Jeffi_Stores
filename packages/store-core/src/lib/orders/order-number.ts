/** Our order number scheme, shared by storefront checkout and marketplace imports. */
export function newOrderNumber(): string {
  return `ORD-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`
}
