// Overlay preset for the order lines the app reads. No entities of its own: products are the registry's.
import type { LocalizeSpec } from '../overlay'

/**
 * Order lines: product_name is the name when bought; the product's current translation is shown in its place, and a
 * product with none keeps the stored name.
 */
export const ORDER_ITEM: LocalizeSpec[] = [{ entity: 'product', id: 'product_id', columns: { name: 'product_name' }, fields: ['name'] }]
