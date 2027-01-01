import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { linesOf, savesOf, type PriceItem, type PriceVersions, type VersionRow } from './price-versions-shared'

const num = (v: unknown) => (v == null ? null : Number(v))
const ITEM = `COALESCE(x.sub_variant_id, x.variant_id)::text`

/**
 * The product's prices over time, or null when there is no such product. `item`: whose lines ('product', a variant's or a
 * sub-variant's id), else the first that sells. Without `suppliers`, what suppliers charge is left out.
 */
export async function getPriceVersions(productId: string, opts: { item?: string | null; suppliers: boolean }): Promise<PriceVersions | null> {
  const product = await queryOne<{ has_variants: boolean }>('SELECT has_variants FROM products WHERE id = $1', [productId])
  if (!product) return null
  const [levels, rows] = await Promise.all([
    queryMany<any>(
      `SELECT v.id AS variant_id, s.id AS sub_variant_id, v.variant_name, s.sub_variant_name, v.is_active AND s.is_active IS NOT FALSE AS active
         FROM product_variants v
         LEFT JOIN LATERAL (SELECT id, sub_variant_name, is_active, created_at FROM product_sub_variants WHERE variant_id = v.id
                            UNION ALL SELECT NULL, NULL, NULL, NULL) s ON true
        WHERE v.product_id = $1
        ORDER BY v.created_at, v.variant_name, v.id, s.id IS NOT NULL, s.created_at, s.sub_variant_name`,
      [productId]
    ),
    queryMany<any>(
      `SELECT ${ITEM} AS item, x.kind, x.scope, x.scope_name, x.currency, x.value, x.ex_tax, x.source, x.change_id::text AS change_id, x.recorded_at,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), u.email, x.actor) AS by
         FROM (SELECT p.*, row_number() OVER (PARTITION BY p.variant_id, p.sub_variant_id, p.kind, p.scope ORDER BY p.recorded_at DESC) AS back
                 FROM price_versions p WHERE p.product_id = $1 AND ($2 OR p.kind NOT LIKE 'supplier%')) x
         LEFT JOIN admins a ON a.id = x.admin_id
         LEFT JOIN users u ON u.id = a.user_id
        WHERE x.back <= 200
        ORDER BY x.recorded_at, x.id`,
      [productId, opts.suppliers]
    ),
  ])
  const lines = linesOf(
    rows.map((r): VersionRow => ({
      item: r.item ?? 'product',
      kind: r.kind,
      scope: r.scope,
      scope_name: r.scope_name,
      currency: r.currency,
      value: num(r.value),
      ex_tax: num(r.ex_tax),
      by: r.by,
      source: r.source,
      change_id: r.change_id,
      at: new Date(r.recorded_at).toISOString(),
    }))
  )
  const changes = new Map<string, number>()
  for (const l of lines) changes.set(l.item, (changes.get(l.item) ?? 0) + l.versions.length - 1)
  const items: PriceItem[] = [
    { key: 'product', variantId: null, subVariantId: null, variantName: null, subVariantName: null, active: true, changes: changes.get('product') ?? 0 },
    ...levels.map(r => {
      const key = r.sub_variant_id ?? r.variant_id
      return { key, variantId: r.variant_id, subVariantId: r.sub_variant_id, variantName: r.variant_name, subVariantName: r.sub_variant_name, active: !!r.active, changes: changes.get(key) ?? 0 }
    }),
  ]
  const sells = lines.find(l => l.kind === 'selling' && l.versions[l.versions.length - 1].value != null && items.some(i => i.key === l.item))
  const item = items.some(i => i.key === opts.item) ? opts.item! : (sells?.item ?? 'product')
  return {
    hasVariants: !!product.has_variants,
    items,
    item,
    lines: lines.filter(l => l.item === item).map(({ kind, scope, scopeName, currency, versions }) => ({ kind, scope, scopeName, currency, versions })),
    saves: savesOf(lines),
  }
}
