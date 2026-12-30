import { buildWhere, type FilterQuery } from '@jeffi/list-filters'
import { queryMany, queryOne } from './shared'
import { CATEGORIES_ENTITY } from '@/lib/filters/entities/categories'

/** Live categories the filters match, plus the parents of matching subcategories (matched = false) so the tree renders. */
export async function queryCategoryTree(q: FilterQuery) {
  const w = buildWhere(CATEGORIES_ENTITY, q)
  return queryMany(
    `WITH m AS (SELECT c.id FROM categories c ${w.where})
     SELECT c.*, c.id IN (SELECT id FROM m) AS matched
     FROM categories c
     WHERE c.id IN (SELECT id FROM m)
        OR c.id IN (SELECT x.parent_category_id FROM categories x WHERE x.id IN (SELECT id FROM m))
     ORDER BY c.display_order ASC`,
    w.params
  )
}

/** Active products per category, and what goes off sale with each: its sub-categories' products too. */
export async function categoryProductCounts() {
  const rows = await queryMany<{ category_id: string; parent_category_id: string | null; count: string; on_sale: number }>(
    `SELECT p.category_id, c.parent_category_id, COUNT(*) as count, (COUNT(*) FILTER (WHERE NOT p.is_draft))::int AS on_sale
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.is_active = true GROUP BY p.category_id, c.parent_category_id`
  )
  const productCounts: Record<string, number> = {}
  const onSale: Record<string, number> = {}
  for (const r of rows) {
    productCounts[r.category_id] = parseInt(r.count, 10)
    for (const c of [r.category_id, r.parent_category_id]) if (c) onSale[c] = (onSale[c] ?? 0) + r.on_sale
  }
  return { productCounts, onSale }
}

/** The list's KPIs over every matching category. */
export async function getCategoriesSummary(q: FilterQuery) {
  const w = buildWhere(CATEGORIES_ENTITY, q)
  const r = await queryOne<{ total: number; main: number }>(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE c.parent_category_id IS NULL)::int AS main
     FROM categories c ${w.where}`,
    w.params
  )
  return { total: r?.total ?? 0, main: r?.main ?? 0 }
}
