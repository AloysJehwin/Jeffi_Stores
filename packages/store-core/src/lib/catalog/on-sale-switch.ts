import type { DraftDb } from '@/lib/admin/draft-locks'

/**
 * The products behind a category's or brand's switch (its own is_active is already written). Off takes what is on
 * sale off and marks it (off_with); on brings back what carries the mark and nothing else. A trigger drops the mark
 * when anything else switches the product, so what a merchant switched by hand stays as they left it.
 * The mark is the product's own category or its brand: sub-categories go and come with their category, and can still
 * be switched on by themselves.
 */
export async function switchOnSale(db: DraftDb, kind: 'category' | 'brand', id: string, on: boolean) {
  if (on) return bringBack(db, kind, id)
  if (kind === 'brand') {
    await db.query(
      `UPDATE products SET is_active = false, off_with = brand_id WHERE brand_id = $1 AND is_active AND NOT is_draft`,
      [id]
    )
    return
  }
  await db.query(
    `UPDATE categories SET is_active = false, off_with = parent_category_id, updated_at = NOW()
      WHERE parent_category_id = $1 AND is_active AND NOT is_draft`,
    [id]
  )
  await db.query(
    `UPDATE products SET is_active = false, off_with = category_id
      WHERE category_id IN (SELECT id FROM categories WHERE id = $1 OR parent_category_id = $1) AND is_active AND NOT is_draft`,
    [id]
  )
}

/** One whose other parent (its brand, or its category) is off stays off and waits for that one. */
async function bringBack(db: DraftDb, kind: 'category' | 'brand', id: string) {
  const marks = [id]
  if (kind === 'category') {
    const subs = await db.query<{ id: string }>(
      `UPDATE categories SET is_active = true, off_with = NULL, updated_at = NOW() WHERE off_with = $1 RETURNING id`,
      [id]
    )
    marks.push(...subs.rows.map(s => s.id))
  }
  await db.query(
    `WITH back AS (
       SELECT p.id, COALESCE(c.id, b.id) AS still_off
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id AND c.is_active IS NOT TRUE AND NOT c.is_draft
         LEFT JOIN brands b ON b.id = p.brand_id AND b.is_active IS NOT TRUE AND NOT b.is_draft
        WHERE p.off_with = ANY($1::uuid[]))
     UPDATE products p SET is_active = back.still_off IS NULL, off_with = back.still_off
       FROM back WHERE p.id = back.id`,
    [marks]
  )
}
