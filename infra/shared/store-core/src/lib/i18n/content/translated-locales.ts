// The languages a catalog or policy page's own text is translated into. In any other language the page is the
// default-language page with translated menus: search engines see a duplicate, so it canonicalises to the default page
// and stays out of the sitemap (alternates.ts).
import { queryMany } from '@/lib/shared/db'
import { SERVED } from './overlay'

export type IndexedEntity = 'product' | 'category' | 'brand' | 'store_policy'

// The field that carries the page's body. A product or category without a description of its own has only its name.
const BODY: Record<IndexedEntity, { where: string; table?: string }> = {
  product: { where: `ct.field = 'description' OR (ct.field = 'name' AND COALESCE(btrim(t.description), '') = '')`, table: 'products' },
  category: { where: `ct.field = 'description' OR (ct.field = 'name' AND COALESCE(btrim(t.description), '') = '')`, table: 'categories' },
  brand: { where: `ct.field IN ('description', 'story')` },
  // Policy sections are s.<n>.heading / s.<n>.body (site-content.ts).
  store_policy: { where: `ct.field LIKE 's.%'` },
}

/** id -> the languages its page text is translated into; `ids` narrows the lookup. Empty when the read fails. */
export async function translatedLocales(entity: IndexedEntity, ids?: readonly string[]): Promise<Map<string, string[]>> {
  const { where, table } = BODY[entity]
  const join = table ? `LEFT JOIN ${table} t ON t.id::text = ct.entity_id` : ''
  const rows = await queryMany<{ entity_id: string; locale: string }>(
    `SELECT DISTINCT ct.entity_id, ct.locale FROM content_translations ct ${join}
      WHERE ct.entity = $1 AND ${SERVED} AND COALESCE(btrim(ct.text), '') <> '' AND (${where})
        ${ids ? 'AND ct.entity_id = ANY($2::text[])' : ''}`,
    ids ? [entity, [...ids]] : [entity]
  ).catch(() => [])
  const out = new Map<string, string[]>()
  for (const r of rows) out.set(r.entity_id, [...(out.get(r.entity_id) ?? []), r.locale])
  return out
}

/** The languages one page's text is translated into. */
export async function translatedLocalesOf(entity: IndexedEntity, id: string): Promise<string[]> {
  return (await translatedLocales(entity, [id])).get(id) ?? []
}
