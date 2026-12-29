import type { DraftDb } from '@/lib/admin/draft-locks'

/**
 * The products behind a category's or brand's switch (its own is_active is already written). Off takes what is on
 * sale off and marks it (off_with); on brings back what carries the mark and nothing else. A trigger drops the mark
 * when anything else switches the product, so what a merchant switched by hand stays as they left it.
 * The mark is the product's own category or its brand: sub-categories go and come with their category, and can still
 * be switched on by themselves.
 */
export async function switchOnSale(db: DraftDb, kind: 'category' | 'brand', id: string, on: boolean) {
  await switchProducts(db, kind, id, on, await switchSubCategories(db, kind, id, on), null)
}

/** A category's sub-categories go and come with it. Returns the marks its products carry: its own, and coming back,
 *  those of the sub-categories it brought with it. */
export async function switchSubCategories(db: DraftDb, kind: 'category' | 'brand', id: string, on: boolean): Promise<string[]> {
  if (kind === 'brand') return [id]
  if (on) {
    const subs = await db.query<{ id: string }>(
      `UPDATE categories SET is_active = true, off_with = NULL, updated_at = NOW() WHERE off_with = $1 RETURNING id`,
      [id]
    )
    return [id, ...subs.rows.map(s => s.id)]
  }
  await db.query(
    `UPDATE categories SET is_active = false, off_with = parent_category_id, updated_at = NOW()
      WHERE parent_category_id = $1 AND is_active AND NOT is_draft`,
    [id]
  )
  return [id]
}

type SwitchedProduct = { id: string; name: string; is_active: boolean; off_with: string | null }

/**
 * Up to `limit` of the products behind the switch (null: all of them), each returned as it was. Off takes what is on
 * sale off and marks it; on brings back what carries one of the marks, and one whose other parent (its brand, or its
 * category) is off stays off and waits for that one. Each slice takes only what it changes, so the next goes on.
 */
export async function switchProducts(db: DraftDb, kind: 'category' | 'brand', id: string, on: boolean, marks: string[], limit: number | null) {
  const scope = kind === 'brand' ? 'brand_id = $1' : 'category_id IN (SELECT id FROM categories WHERE id = $1 OR parent_category_id = $1)'
  const sql = on ? BRING_BACK : OFF(scope, kind === 'brand' ? 'brand_id' : 'category_id')
  return (await db.query<SwitchedProduct>(sql, [on ? marks : id, limit])).rows
}

const OFF = (scope: string, mark: string) => `WITH s AS (
    SELECT id, name, is_active, off_with FROM products WHERE ${scope} AND is_active AND NOT is_draft ORDER BY id LIMIT $2 FOR UPDATE)
  UPDATE products p SET is_active = false, off_with = p.${mark} FROM s WHERE p.id = s.id
  RETURNING s.id, s.name, s.is_active, s.off_with`

const BRING_BACK = `WITH s AS (
    SELECT p.id, p.name, p.is_active, p.off_with, COALESCE(c.id, b.id) AS still_off
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id AND c.is_active IS NOT TRUE AND NOT c.is_draft
      LEFT JOIN brands b ON b.id = p.brand_id AND b.is_active IS NOT TRUE AND NOT b.is_draft
     WHERE p.off_with = ANY($1::uuid[])
       AND (p.off_with IS DISTINCT FROM COALESCE(c.id, b.id) OR p.is_active IS DISTINCT FROM (COALESCE(c.id, b.id) IS NULL))
     ORDER BY p.id LIMIT $2 FOR UPDATE OF p)
  UPDATE products p SET is_active = s.still_off IS NULL, off_with = s.still_off FROM s WHERE p.id = s.id
  RETURNING s.id, s.name, s.is_active, s.off_with`
