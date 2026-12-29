// Records edited on their parent's page (a product's FAQs and photos, a category's FAQs): its Translations tab lists
// them and its save looks at them.
import { queryMany } from '@/lib/shared/db'
import type { ContentEntityName } from './registry'

export type RelatedRecord = { entity: ContentEntityName; id: string; label: string }

const CHILDREN: Partial<Record<ContentEntityName, { entity: ContentEntityName; sql: string }[]>> = {
  product: [
    { entity: 'product_faq', sql: 'SELECT id::text AS id, question AS label FROM product_faqs WHERE product_id = $1::uuid ORDER BY sort_order, created_at' },
    {
      entity: 'product_media',
      sql: `SELECT id::text AS id, COALESCE(NULLIF(alt, ''), caption) AS label FROM product_media
             WHERE root_product_id = $1::uuid AND status = 'ready' AND (COALESCE(alt, '') <> '' OR COALESCE(caption, '') <> '')
             ORDER BY sort_order, created_at`,
    },
  ],
  category: [
    { entity: 'category_faq', sql: 'SELECT id::text AS id, question AS label FROM category_faqs WHERE category_id = $1::uuid ORDER BY sort_order, created_at' },
  ],
}

export const childEntities = (entity: ContentEntityName): ContentEntityName[] => (CHILDREN[entity] ?? []).map(c => c.entity)

export async function relatedRecords(entity: ContentEntityName, id: string): Promise<RelatedRecord[]> {
  const found = await Promise.all(
    (CHILDREN[entity] ?? []).map(async child => {
      const rows = await queryMany<{ id: string; label: string | null }>(child.sql, [id]).catch(() => [])
      return rows.map(r => ({ entity: child.entity, id: r.id, label: (r.label ?? '').slice(0, 80) }))
    })
  )
  return found.flat()
}
