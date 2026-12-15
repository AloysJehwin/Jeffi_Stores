import { queryOne } from '@/lib/shared/db'
import type { ResolvedSubject, Subject } from './recurring'

// A store's AI recurring posts feature its products: each run takes the next active product of the
// category or brand (newest first, wrapping round). The publisher links the product page.
export async function storeSubject(subject: Subject, index: number): Promise<ResolvedSubject | null> {
  const where = subject.kind === 'category' && subject.id ? 'AND category_id::text = $1' : subject.kind === 'brand' && subject.id ? 'AND brand_id::text = $1' : ''
  const args = where ? [subject.id] : []
  const n = Number((await queryOne<{ n: string }>(`SELECT count(*) AS n FROM products WHERE is_active ${where}`, args))?.n ?? 0)
  if (!n) return null
  const row = await queryOne<{ id: string; name: string; description: string | null; image_url: string | null }>(
    `SELECT id, name, COALESCE(short_description, description) AS description, image_url FROM products
      WHERE is_active ${where} ORDER BY created_at DESC, id OFFSET $${args.length + 1} LIMIT 1`,
    [...args, index % n]
  )
  if (!row) return null
  return { name: row.name, description: row.description, imageUrl: /^https?:\/\//.test(row.image_url ?? '') ? row.image_url : null, productId: row.id }
}
